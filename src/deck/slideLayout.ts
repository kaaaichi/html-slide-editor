import { parseDeck } from './parseDeck'
import type { Deck, Geometry, Slide } from './types'

export type SlideLayout = NonNullable<Slide['layout']>
type Slot = 'title' | 'body' | 'left' | 'right'
const presets: Record<SlideLayout, Partial<Record<Slot, Geometry>>> = {
  blank: {},
  title: { title: { x: 100, y: 280, width: 1080, height: 150 } },
  'title-body': { title: { x: 80, y: 70, width: 1120, height: 110 }, body: { x: 80, y: 220, width: 1120, height: 410 } },
  'two-columns': { title: { x: 80, y: 60, width: 1120, height: 100 }, left: { x: 80, y: 205, width: 530, height: 425 }, right: { x: 670, y: 205, width: 530, height: 425 } },
}

export function canApplySlideLayout(deck: Deck, slideId: string): boolean {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  const slide = Array.from(doc.querySelectorAll('section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
  if (!slide) return false
  const layer = Array.from(slide.children).find((item) => item.hasAttribute('data-editable-layer'))
  return Array.from(slide.children).every((item) => item === layer) &&
    (!layer || Array.from(layer.children).every((item) => item.hasAttribute('data-editor-layout-slot'))) &&
    !slide.querySelector('[data-editable-image], [data-element-id]')
}

export function setSlideLayout(deck: Deck, slideId: string, layout: SlideLayout): Deck {
  if (!Object.hasOwn(presets, layout)) throw new Error('レイアウトが無効です。')
  if (!canApplySlideLayout(deck, slideId)) throw new Error('レイアウトは空白スライドと、このエディターのレイアウトで作成したスライドに適用できます。')
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  const slide = Array.from(doc.querySelectorAll('section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)!
  let layer = Array.from(slide.children).find((item) => item.hasAttribute('data-editable-layer'))
  if (!layer) { layer = doc.createElement('div'); layer.setAttribute('data-editable-layer', ''); slide.append(layer) }
  const slots = new Map(Array.from(layer.children).map((item) => [item.getAttribute('data-editor-layout-slot'), item]))
  for (const [slot, element] of slots) {
    if (!Object.hasOwn(presets[layout], slot ?? '')) {
      if (element.textContent?.trim()) throw new Error('文字を含む枠を削除するレイアウトには変更できません。先に文字を移動してください。')
      element.remove()
    }
  }
  const usedIds = new Set(deck.slides.flatMap((item) => item.editables.map((text) => text.id)))
  for (const [slot, geometry] of Object.entries(presets[layout]) as [Slot, Geometry][]) {
    let target = slots.get(slot)
    if (!target) {
      target = doc.createElement('div')
      let number = 1
      while (usedIds.has(`layout-${slot}-${number}`)) number++
      const id = `layout-${slot}-${number}`
      usedIds.add(id)
      target.setAttribute('data-editable', id)
      target.setAttribute('data-editor-layout-slot', slot)
      target.setAttribute('data-editor-layout-hint', slot === 'title' ? 'タイトルを入力' : '本文を入力')
      target.setAttribute('style', `font-size: ${slot === 'title' ? 52 : 30}px; color: #263238; white-space: pre-wrap; overflow-wrap: anywhere`)
      layer.append(target)
    }
    target.setAttribute('aria-label', slot === 'title' ? 'タイトル' : slot === 'left' ? '左の本文' : slot === 'right' ? '右の本文' : '本文')
    for (const [name, value] of Object.entries(geometry)) target.setAttribute(`data-layout-${name}`, String(value))
  }
  slide.setAttribute('data-editor-layout', layout)
  const parsed = parseDeck(`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  if (!parsed.ok) throw new Error(parsed.errors.join(' / '))
  return parsed.deck
}
