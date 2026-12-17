import { parseDeck } from './parseDeck'
import { validGeometry } from './geometry'
import { validImageCrop, validImageDataUri, type ImageCrop } from './images'
import type { Deck, Geometry } from './types'

function edit(deck: Deck, change: (doc: Document) => void): Deck {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  change(doc)
  const result = parseDeck(`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

function uniqueId(deck: Deck, prefix: string): string {
  const used = new Set(deck.slides.flatMap((slide) => [slide.id, ...slide.editables.map((item) => item.id), ...slide.images.map((item) => item.id), ...slide.elements.map((item) => item.id)]))
  let number = 1
  while (used.has(`${prefix}-${number}`)) number++
  return `${prefix}-${number}`
}

function insert(deck: Deck, slideId: string, geometry: Geometry, tag: 'div' | 'img', id: string, src?: string): Deck {
  if (!validGeometry(geometry)) throw new Error('スライド内に配置してください。')
  return edit(deck, (doc) => {
    const slide = Array.from(doc.querySelectorAll('section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
    if (!slide) throw new Error('スライドが見つかりません。')
    let layer = Array.from(slide.children).find((item) => item.hasAttribute('data-editable-layer'))
    if (!layer) {
      layer = doc.createElement('div')
      layer.setAttribute('data-editable-layer', '')
      slide.append(layer)
    }
    const target = doc.createElement(tag)
    target.setAttribute(tag === 'img' ? 'data-editable-image' : 'data-editable', id)
    for (const [attribute, value] of Object.entries({ 'data-layout-x': geometry.x, 'data-layout-y': geometry.y, 'data-layout-width': geometry.width, 'data-layout-height': geometry.height })) target.setAttribute(attribute, String(value))
    if (tag === 'img') {
      target.setAttribute('src', src ?? '')
      target.setAttribute('alt', '')
      target.setAttribute('style', 'object-fit: contain')
    } else {
      target.setAttribute('style', 'font-size: 36px; color: #263238; white-space: pre-wrap; overflow-wrap: anywhere')
    }
    layer.append(target)
  })
}

export function insertTextBox(deck: Deck, slideId: string, geometry: Geometry): { deck: Deck; id: string } {
  const id = uniqueId(deck, 'text')
  return { id, deck: insert(deck, slideId, geometry, 'div', id) }
}

export function insertImage(deck: Deck, slideId: string, geometry: Geometry, src: string): { deck: Deck; id: string } {
  if (!validImageDataUri(src)) throw new Error('画像は有効な5 MiB以下のPNG・JPEG・GIF・WebP・AVIFを選んでください。')
  const id = uniqueId(deck, 'image')
  return { id, deck: insert(deck, slideId, geometry, 'img', id, src) }
}

export function setImageAlt(deck: Deck, id: string, alt: string): Deck {
  return edit(deck, (doc) => {
    const target = Array.from(doc.querySelectorAll('img[data-editable-image]')).find((item) => item.getAttribute('data-editable-image') === id)
    if (!target) throw new Error('画像が見つかりません。')
    target.setAttribute('alt', alt)
  })
}

export function imageCropSource(deck: Deck, id: string): string | null {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  return Array.from(doc.querySelectorAll('img[data-editable-image]')).find((item) => item.getAttribute('data-editable-image') === id)?.getAttribute('data-image-crop-original') ?? null
}

export function setImageCrop(deck: Deck, id: string, original: string, cropped: string, crop: ImageCrop): Deck {
  if (!validImageDataUri(original) || !validImageDataUri(cropped) || !validImageCrop(crop)) throw new Error('切り抜き画像が無効です。')
  return edit(deck, (doc) => {
    const target = Array.from(doc.querySelectorAll('img[data-editable-image]')).find((item) => item.getAttribute('data-editable-image') === id)
    if (!target) throw new Error('画像が見つかりません。')
    target.setAttribute('data-image-crop-original', original)
    target.setAttribute('data-image-crop', [crop.left, crop.top, crop.right, crop.bottom].join(','))
    if (!target.hasAttribute('data-image-crop-style')) target.setAttribute('data-image-crop-style', target.getAttribute('style') ?? '')
    ;(target as HTMLElement).style.setProperty('object-fit', 'contain', 'important')
    target.setAttribute('src', cropped)
  })
}

export function resetImageCrop(deck: Deck, id: string, replacement?: string): Deck {
  return edit(deck, (doc) => {
    const target = Array.from(doc.querySelectorAll('img[data-editable-image]')).find((item) => item.getAttribute('data-editable-image') === id)
    if (!target) throw new Error('画像が見つかりません。')
    const original = target.getAttribute('data-image-crop-original')
    if (replacement && !validImageDataUri(replacement)) throw new Error('画像が無効です。')
    if (replacement || original) target.setAttribute('src', replacement ?? original!)
    const originalStyle = target.getAttribute('data-image-crop-style')
    if (originalStyle !== null) {
      if (originalStyle) target.setAttribute('style', originalStyle)
      else target.removeAttribute('style')
    }
    target.removeAttribute('data-image-crop-original')
    target.removeAttribute('data-image-crop')
    target.removeAttribute('data-image-crop-style')
  })
}
