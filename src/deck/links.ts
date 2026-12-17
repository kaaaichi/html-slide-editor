import type { Deck, LinkEdits } from './types'

export type LinkKind = 'text' | 'image' | 'element'

export function safeLink(value: string): boolean {
  if (value.startsWith('#')) return value.length > 1 && !/[\u0000-\u001f\u007f]/.test(value)
  if (!/^https:\/\//i.test(value) || /[\u0000-\u0020\u007f]/.test(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password
  } catch { return false }
}

export function linkKey(kind: LinkKind, id: string): string { return `${kind}:${id}` }

function target(doc: Document, kind: LinkKind, id: string): Element | undefined {
  const attr = { text: 'data-editable', image: 'data-editable-image', element: 'data-element-id' }[kind]
  return Array.from(doc.querySelectorAll(`[${attr}]`)).find((item) => item.getAttribute(attr) === id)
}

function anchorFor(element: Element): HTMLAnchorElement | null {
  if (element.tagName === 'A') return element as HTMLAnchorElement
  const parent = element.parentElement
  return parent?.tagName === 'A' && parent.children.length === 1 &&
    Array.from(parent.childNodes).every((node) => node === element || node.nodeType === Node.TEXT_NODE && !(node.textContent ?? '').trim())
    ? parent as HTMLAnchorElement : null
}

export function originalLink(deck: Deck, kind: LinkKind, id: string): string | null {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  const element = target(doc, kind, id)
  return element ? anchorFor(element)?.getAttribute('href') ?? null : null
}

export function getLink(deck: Deck, edits: LinkEdits, kind: LinkKind, id: string): string | null {
  const key = linkKey(kind, id)
  return Object.hasOwn(edits, key) ? edits[key] : originalLink(deck, kind, id)
}

export function setLink(deck: Deck, edits: LinkEdits, kind: LinkKind, id: string, value: string | null): LinkEdits {
  if (value !== null && !safeLink(value)) throw new Error('HTTPS URL または # で始まるページ内リンクを入力してください。')
  const exists = deck.slides.some((slide) => ({ text: slide.editables, image: slide.images, element: slide.elements })[kind].some((item) => item.id === id))
  if (!exists) throw new Error('リンク対象が見つかりません。')
  const next = { ...edits }
  const key = linkKey(kind, id)
  if (value === originalLink(deck, kind, id)) delete next[key]
  else next[key] = value
  return next
}

export function validLinkEdits(deck: Deck, value: unknown): value is LinkEdits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([key, href]) => {
    const separator = key.indexOf(':')
    const kind = key.slice(0, separator) as LinkKind
    const id = key.slice(separator + 1)
    return separator > 0 && ['text', 'image', 'element'].includes(kind) && id.length > 0 &&
      deck.slides.some((slide) => ({ text: slide.editables, image: slide.images, element: slide.elements })[kind].some((item) => item.id === id)) &&
      (href === null || typeof href === 'string' && safeLink(href))
  })
}

export function applyLinks(doc: Document, edits: LinkEdits): void {
  for (const [key, href] of Object.entries(edits)) {
    const separator = key.indexOf(':')
    const element = target(doc, key.slice(0, separator) as LinkKind, key.slice(separator + 1))
    if (!element) throw new Error('リンク対象が見つかりません。')
    let anchor = anchorFor(element)
    if (href === null) {
      if (anchor && anchor !== element && anchor.getAttribute('data-slide-editor-link') === 'true') anchor.replaceWith(element)
      else anchor?.removeAttribute('href')
      continue
    }
    if (!safeLink(href)) throw new Error('安全でないリンク先です。')
    if (!anchor) {
      if (element.closest('a')) throw new Error('別のリンク内にある要素にはリンクを設定できません。')
      anchor = doc.createElement('a')
      anchor.setAttribute('data-slide-editor-link', 'true')
      anchor.setAttribute('style', 'display:contents;color:inherit;text-decoration:inherit')
      element.replaceWith(anchor)
      anchor.append(element)
    }
    anchor.setAttribute('href', href)
    if (href.startsWith('#')) { anchor.removeAttribute('target'); anchor.removeAttribute('rel') }
    else { anchor.setAttribute('target', '_blank'); anchor.setAttribute('rel', 'noopener noreferrer') }
  }
  for (const anchor of doc.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? ''
    if (!safeLink(href)) throw new Error('安全でないリンク先です。')
    if (!href.startsWith('#')) {
      anchor.setAttribute('target', '_blank')
      const rel = new Set((anchor.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean))
      rel.add('noopener')
      rel.add('noreferrer')
      anchor.setAttribute('rel', [...rel].join(' '))
    }
  }
}
