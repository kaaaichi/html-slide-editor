import { parseDeck } from './parseDeck'
import type { Deck } from './types'

export function setSlidePresentation(deck: Deck, slideId: string, field: 'notes' | 'transition', value: string): Deck {
  if (field === 'notes' && (value.length > 5000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))) throw new Error('発表者ノートは5000文字以内のテキストにしてください。')
  if (field === 'transition' && value !== '' && value !== 'fade') throw new Error('切り替え効果が無効です。')
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  const slide = Array.from(doc.querySelectorAll('main[data-slide-deck] > section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
  if (!slide) throw new Error('スライドが見つかりません。')
  const attribute = field === 'notes' ? 'data-slide-notes' : 'data-slide-transition'
  if (value) slide.setAttribute(attribute, value)
  else slide.removeAttribute(attribute)
  const result = parseDeck(`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}
