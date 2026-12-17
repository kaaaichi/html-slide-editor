import { parseDeck } from './parseDeck'
import type { Deck, ShapeAppearance } from './types'
import { validImageDataUri } from './images'

const colorPattern = /^#[0-9a-fA-F]{6}$/
const kinds = new Set(['rectangle', 'ellipse', 'line'])

export function validColor(value: string): boolean { return colorPattern.test(value) }

export function readShape(element: Element): ShapeAppearance | null {
  const kind = element.getAttribute('data-shape')
  const fill = element.getAttribute('data-shape-fill')
  const stroke = element.getAttribute('data-shape-stroke')
  const rawWidth = element.getAttribute('data-shape-stroke-width')
  if (!kind || !kinds.has(kind) || !fill || !validColor(fill) || !stroke || !validColor(stroke) ||
    !rawWidth || !/^(?:0|[1-9]\d?)$/.test(rawWidth)) return null
  const strokeWidth = Number(rawWidth)
  if (strokeWidth > 40 || (kind === 'line' && strokeWidth < 1)) return null
  return { kind: kind as ShapeAppearance['kind'], fill, stroke, strokeWidth }
}

function writeShape(element: Element, shape: ShapeAppearance): void {
  element.setAttribute('data-shape', shape.kind)
  element.setAttribute('data-shape-fill', shape.fill)
  element.setAttribute('data-shape-stroke', shape.stroke)
  element.setAttribute('data-shape-stroke-width', String(shape.strokeWidth))
}

function validShape(shape: ShapeAppearance): boolean {
  return kinds.has(shape.kind) && validColor(shape.fill) && validColor(shape.stroke) &&
    Number.isInteger(shape.strokeWidth) && shape.strokeWidth >= (shape.kind === 'line' ? 1 : 0) && shape.strokeWidth <= 40
}

export function applyAppearance(doc: Document): void {
  for (const slide of doc.querySelectorAll<HTMLElement>('[data-slide-background]')) {
    const color = slide.getAttribute('data-slide-background') ?? ''
    if (!validColor(color)) throw new Error('背景色が無効です。')
    slide.style.setProperty('background-color', color, 'important')
  }
  for (const slide of doc.querySelectorAll<HTMLElement>('[data-slide-background-image]')) {
    const src = slide.getAttribute('data-slide-background-image') ?? ''
    if (!validImageDataUri(src)) throw new Error('背景画像が無効です。')
    slide.style.setProperty('background-image', `url("${src}")`, 'important')
    slide.style.setProperty('background-position', 'center', 'important')
    slide.style.setProperty('background-size', 'cover', 'important')
    slide.style.setProperty('background-repeat', 'no-repeat', 'important')
  }
  for (const element of doc.querySelectorAll<HTMLElement>('[data-shape]')) {
    const shape = readShape(element)
    if (!shape) throw new Error('図形の設定が無効です。')
    element.style.setProperty('box-sizing', 'border-box', 'important')
    if (shape.kind === 'line') {
      element.style.setProperty('background-color', shape.stroke, 'important')
      element.style.setProperty('border', '0', 'important')
      element.style.setProperty('border-radius', '0', 'important')
      element.style.setProperty('clip-path', `polygon(0 0, 100% calc(100% - ${shape.strokeWidth}px), 100% 100%, 0 ${shape.strokeWidth}px)`, 'important')
    } else {
      element.style.setProperty('background-color', shape.fill, 'important')
      element.style.setProperty('border', `${shape.strokeWidth}px solid ${shape.stroke}`, 'important')
      element.style.setProperty('border-radius', shape.kind === 'ellipse' ? '50%' : '0', 'important')
      element.style.setProperty('clip-path', 'none', 'important')
    }
  }
}

function editDocument(deck: Deck, change: (doc: Document) => void): Deck {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  change(doc)
  applyAppearance(doc)
  const result = parseDeck(`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

export function setSlideBackground(deck: Deck, slideId: string, color: string): Deck {
  if (!validColor(color)) throw new Error('背景色は6桁の16進数で指定してください。')
  return editDocument(deck, (doc) => {
    const slide = Array.from(doc.querySelectorAll<HTMLElement>('[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
    if (!slide) throw new Error('スライドが見つかりません。')
    slide.setAttribute('data-slide-background', color)
    const original = slide.getAttribute('data-editor-background-original-style')
    if (original !== null) {
      const style = doc.createElement('div')
      style.setAttribute('style', original)
      style.style.setProperty('background-color', color, 'important')
      slide.setAttribute('data-editor-background-original-style', style.getAttribute('style') ?? '')
    }
  })
}

export function setSlideBackgroundImage(deck: Deck, slideId: string, src: string | null): Deck {
  if (src !== null && !validImageDataUri(src)) throw new Error('背景画像は有効な5 MiB以下のPNG・JPEG・GIF・WebP・AVIFにしてください。')
  return editDocument(deck, (doc) => {
    const slide = Array.from(doc.querySelectorAll<HTMLElement>('section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
    if (!slide) throw new Error('スライドが見つかりません。')
    if (src) {
      if (!slide.hasAttribute('data-slide-background-image')) slide.setAttribute('data-editor-background-original-style', slide.getAttribute('style') ?? '')
      slide.setAttribute('data-slide-background-image', src)
    }
    else {
      slide.removeAttribute('data-slide-background-image')
      const original = slide.getAttribute('data-editor-background-original-style')
      if (original !== null) {
        if (original) slide.setAttribute('style', original)
        else slide.removeAttribute('style')
        slide.removeAttribute('data-editor-background-original-style')
      }
    }
  })
}

export function setShape(deck: Deck, id: string, shape: ShapeAppearance): Deck {
  if (!validShape(shape)) throw new Error('図形の設定が無効です。')
  return editDocument(deck, (doc) => {
    const target = Array.from(doc.querySelectorAll('[data-element-id]')).find((item) => item.getAttribute('data-element-id') === id)
    if (!target?.hasAttribute('data-shape')) throw new Error('対象の図形が見つかりません。')
    writeShape(target, shape)
  })
}

export function addShape(deck: Deck, slideId: string, kind: ShapeAppearance['kind']): { deck: Deck; id: string } {
  if (!kinds.has(kind)) throw new Error('図形の種類が無効です。')
  const used = new Set(deck.slides.flatMap((slide) => slide.elements.map((item) => item.id)))
  let number = 1
  while (used.has(`shape-${number}`)) number++
  const id = `shape-${number}`
  const next = editDocument(deck, (doc) => {
    const slide = Array.from(doc.querySelectorAll('[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
    if (!slide) throw new Error('スライドが見つかりません。')
    let layer = Array.from(slide.children).find((item) => item.hasAttribute('data-editable-layer'))
    if (!layer) {
      layer = doc.createElement('div')
      layer.setAttribute('data-editable-layer', '')
      slide.append(layer)
    }
    const target = doc.createElement('div')
    target.setAttribute('data-element-id', id)
    const geometry = kind === 'line' ? [440, 340, 400, 8] : [520, 250, 240, 160]
    for (const [index, attribute] of ['data-layout-x', 'data-layout-y', 'data-layout-width', 'data-layout-height'].entries()) target.setAttribute(attribute, String(geometry[index]))
    writeShape(target, { kind, fill: '#d2e3fc', stroke: '#245fd2', strokeWidth: kind === 'line' ? 4 : 2 })
    layer.append(target)
  })
  return { deck: next, id }
}
