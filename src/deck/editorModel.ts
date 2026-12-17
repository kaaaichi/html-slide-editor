import type { Deck, Edits, FormatEdits, GeometryEdits, ImageEdits, LinkEdits, SlideComment } from './types'
import { applyFormats, applyTextFitting } from './formatting'
import { applyImages } from './images'
import { validComments, writeComments } from './comments'
import { applyLinks, validLinkEdits } from './links'
import { applyGeometry, validGeometryEdits } from './geometry'
import { applyAppearance } from './appearance'
import { replaceInlineText, setListMarkers } from './inlineText'

export function originalText(deck: Deck, id: string): string | undefined {
  for (const slide of deck.slides) {
    const target = slide.editables.find((item) => item.id === id)
    if (target) return target.text
  }
  return undefined
}

export function getText(deck: Deck, edits: Edits, id: string): string {
  return Object.hasOwn(edits, id) ? edits[id] : originalText(deck, id) ?? ''
}

export function setEdit(deck: Deck, edits: Edits, id: string, value: string): Edits {
  const original = originalText(deck, id)
  if (original === undefined) return edits
  const next: Edits = Object.assign(Object.create(null), edits)
  if (value === original) delete next[id]
  else next[id] = value
  return next
}

export function isDirty(edits: Edits, formats: FormatEdits = {}, images: ImageEdits = {}, links: LinkEdits = {}, geometry: GeometryEdits = {}): boolean {
  return Object.keys(edits).length > 0 || Object.keys(formats).length > 0 || Object.keys(images).length > 0 || Object.keys(links).length > 0 || Object.keys(geometry).length > 0
}

export function serializeDeck(deck: Deck, edits: Edits, formats: FormatEdits = {}, images: ImageEdits = {}, comments: SlideComment[] = deck.comments, links: LinkEdits = {}, geometry: GeometryEdits = {}): string {
  if (!validComments(deck, comments)) throw new Error('コメントの対象が無効です。')
  if (!validLinkEdits(deck, links)) throw new Error('リンクの対象またはリンク先が無効です。')
  if (!validGeometryEdits(deck, geometry)) throw new Error('座標の対象または値が無効です。')
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  for (const target of doc.querySelectorAll('[data-editable]')) {
    const id = target.getAttribute('data-editable') ?? ''
    if (Object.hasOwn(edits, id)) {
      if (target.children.length) replaceInlineText(target, edits[id])
      else target.textContent = edits[id]
      if (edits[id].includes('\n')) (target as HTMLElement).style.setProperty('white-space', 'pre-wrap')
    }
    const list = target.getAttribute('data-text-list')
    if (list === 'bullet' || list === 'number') setListMarkers(target, list)
  }
  applyFormats(doc, formats)
  applyImages(doc, images)
  applyLinks(doc, links)
  applyGeometry(doc, geometry)
  applyAppearance(doc)
  applyTextFitting(doc)
  writeComments(doc, comments)
  const doctype = doc.doctype
  const doctypeText = doctype ? `<!DOCTYPE ${doctype.name}>` : '<!DOCTYPE html>'
  return `${doctypeText}\n${doc.documentElement.outerHTML}`
}

export function outputFileName(inputFileName: string): string {
  const base = inputFileName.replace(/\.html?$/i, '').replace(/-edited$/i, '') || 'slides'
  return `${base}-edited.html`
}
