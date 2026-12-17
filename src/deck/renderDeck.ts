import { serializeDeck } from './editorModel'
import type { Deck, Edits, FormatEdits, GeometryEdits, ImageEdits, LinkEdits } from './types'

export function renderSlideDocument(deck: Deck, edits: Edits, slideId: string, formats: FormatEdits = {}, images: ImageEdits = {}, links: LinkEdits = {}, geometry: GeometryEdits = {}): string {
  const doc = new DOMParser().parseFromString(serializeDeck(deck, edits, formats, images, deck.comments, links, geometry), 'text/html')
  const csp = doc.createElement('meta')
  csp.setAttribute('http-equiv', 'Content-Security-Policy')
  csp.setAttribute('content', "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; form-action 'none'")
  doc.head.prepend(csp)
  const previewStyle = doc.createElement('style')
  previewStyle.textContent = `html,body{width:1280px!important;height:720px!important;margin:0!important;overflow:hidden!important}
    [data-slide-deck]{display:block!important;width:1280px!important;height:720px!important;margin:0!important;padding:0!important;gap:0!important}
    [data-slide]{margin:0!important;box-shadow:none!important}
    [data-editable]{cursor:text}
    [data-editable]:hover{outline:2px solid #70a1f1!important;outline-offset:3px!important}
    [data-editable]:focus{outline:3px solid #2d69db!important;outline-offset:4px!important;caret-color:#1858c5!important}
    [data-editor-layout-slot]:empty{outline:1px dashed #a8b7c7!important}
    [data-editor-layout-slot]:empty::before{content:attr(data-editor-layout-hint);color:#697886;pointer-events:none}
    .slide-editor-selected{outline:3px dashed #2d69db!important;outline-offset:4px!important}
    [data-element-id]:focus-visible,[data-editable-image]:focus-visible{outline:3px solid #2d69db!important;outline-offset:4px!important}`
  doc.head.append(previewStyle)
  for (const slide of doc.querySelectorAll('[data-slide]')) {
    if (slide.getAttribute('data-slide') !== slideId) (slide as HTMLElement).style.setProperty('display', 'none', 'important')
  }
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}
