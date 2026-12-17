import { parseDeck } from './parseDeck'
import type { Deck } from './types'
import { writeComments } from './comments'

function documentFor(deck: Deck): { doc: Document; root: Element } {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  const root = doc.querySelector('main[data-slide-deck]')
  if (!root) throw new Error('スライド資料が見つかりません')
  return { doc, root }
}

function slideElement(root: Element, id: string): Element {
  const element = Array.from(root.children).find((item) => item.getAttribute('data-slide') === id)
  if (!element) throw new Error('対象ページが見つかりません')
  return element
}

function finish(doc: Document): Deck {
  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : '<!DOCTYPE html>'
  const result = parseDeck(`${doctype}\n${doc.documentElement.outerHTML}`)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

function uniqueId(id: string, used: Set<string>): string {
  let number = 1
  let candidate: string
  do {
    candidate = `${id}-copy${number === 1 ? '' : `-${number}`}`
    number++
  } while (used.has(candidate))
  used.add(candidate)
  return candidate
}

type IdMappings = Record<'data-slide' | 'data-editable' | 'data-editable-image' | 'data-element-id', Map<string, string>>

function cssEscape(value: string, quote: string): string {
  return value.replace(/[\u0000-\u001f\\'\"]/g, (char) => {
    if (char === '\\' || char === quote) return `\\${char}`
    if (char === '"' || char === "'") return char
    return `\\${char.codePointAt(0)?.toString(16)} `
  })
}

function cssUnescape(value: string): string {
  return value.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([^\r\n\f]))/g, (_match, hex: string | undefined, char: string | undefined) => {
    if (!hex) return char ?? ''
    const codepoint = Number.parseInt(hex, 16)
    return String.fromCodePoint(codepoint === 0 || codepoint > 0x10ffff ? 0xfffd : codepoint)
  })
}

function replaceAttributeSelector(selector: string, mappings: IdMappings): string {
  let output = ''
  for (let i = 0; i < selector.length;) {
    if (selector.startsWith('/*', i)) {
      const end = selector.indexOf('*/', i + 2)
      const next = end < 0 ? selector.length : end + 2
      output += selector.slice(i, next)
      i = next
      continue
    }
    if (selector[i] === '"' || selector[i] === "'") {
      const quote = selector[i]
      let next = i + 1
      while (next < selector.length) {
        if (selector[next] === '\\') next += 2
        else if (selector[next++] === quote) break
      }
      output += selector.slice(i, next)
      i = next
      continue
    }
    if (selector[i] !== '[') {
      output += selector[i++]
      continue
    }
    let next = i + 1
    let quote = ''
    while (next < selector.length) {
      const char = selector[next]
      if (char === '\\') { next += 2; continue }
      if (quote) { if (char === quote) quote = ''; next++; continue }
      if (char === '"' || char === "'") { quote = char; next++; continue }
      if (char === ']') { next++; break }
      next++
    }
    const original = selector.slice(i, next)
    const match = /^(\[\s*(data-slide|data-editable|data-editable-image|data-element-id)\s*=\s*)(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s\]]+))(\s*\])$/s.exec(original)
    if (match) {
      const oldId = cssUnescape(match[3] ?? match[4] ?? match[5])
      const newId = mappings[match[2] as keyof IdMappings].get(oldId)
      if (newId !== undefined) {
        const delimiter = match[3] !== undefined ? '"' : match[4] !== undefined ? "'" : '"'
        output += `${match[1]}${delimiter}${cssEscape(newId, delimiter)}${delimiter}${match[6]}`
        i = next
        continue
      }
    }
    output += original
    i = next
  }
  return output
}

function splitSelectors(prelude: string): string[] {
  const parts: string[] = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let i = 0; i < prelude.length; i++) {
    const char = prelude[i]
    if (prelude.startsWith('/*', i)) {
      const end = prelude.indexOf('*/', i + 2)
      i = end < 0 ? prelude.length : end + 1
      continue
    }
    if (char === '\\') { i++; continue }
    if (quote) { if (char === quote) quote = ''; continue }
    if (char === '"' || char === "'") { quote = char; continue }
    if (char === '[' || char === '(') depth++
    else if (char === ']' || char === ')') depth--
    else if (char === ',' && depth === 0) { parts.push(prelude.slice(start, i)); start = i + 1 }
  }
  parts.push(prelude.slice(start))
  return parts
}

function augmentSelectors(prelude: string, mappings: IdMappings): string {
  return splitSelectors(prelude).map((selector) => {
    const copy = replaceAttributeSelector(selector, mappings)
    return copy === selector ? selector : `${selector}, ${copy.trim()}`
  }).join(',')
}

function findCssToken(css: string, start: number, token: string): number {
  let quote = ''
  for (let i = start; i < css.length; i++) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2)
      i = end < 0 ? css.length : end + 1
      continue
    }
    const char = css[i]
    if (char === '\\') { i++; continue }
    if (quote) { if (char === quote) quote = ''; continue }
    if (char === '"' || char === "'") { quote = char; continue }
    if (char === token) return i
  }
  return -1
}

function matchingBrace(css: string, open: number): number {
  let depth = 1
  let cursor = open + 1
  while (depth > 0) {
    const nextOpen = findCssToken(css, cursor, '{')
    const nextClose = findCssToken(css, cursor, '}')
    if (nextClose < 0) return css.length
    if (nextOpen >= 0 && nextOpen < nextClose) { depth++; cursor = nextOpen + 1 }
    else { depth--; cursor = nextClose + 1 }
  }
  return cursor - 1
}

function lastStatementEnd(prelude: string): number {
  let last = -1
  let depth = 0
  let quote = ''
  for (let i = 0; i < prelude.length; i++) {
    if (prelude.startsWith('/*', i)) {
      const end = prelude.indexOf('*/', i + 2)
      i = end < 0 ? prelude.length : end + 1
      continue
    }
    const char = prelude[i]
    if (char === '\\') { i++; continue }
    if (quote) { if (char === quote) quote = ''; continue }
    if (char === '"' || char === "'") { quote = char; continue }
    if (char === '(' || char === '[') depth++
    else if (char === ')' || char === ']') depth--
    else if (char === ';' && depth === 0) last = i
  }
  return last
}

function augmentStylesheet(css: string, mappings: IdMappings): string {
  let output = ''
  let cursor = 0
  while (cursor < css.length) {
    const open = findCssToken(css, cursor, '{')
    if (open < 0) return output + css.slice(cursor)
    const close = matchingBrace(css, open)
    if (close === css.length) return output + css.slice(cursor)
    const prelude = css.slice(cursor, open)
    const prefixEnd = lastStatementEnd(prelude) + 1
    const prefix = prelude.slice(0, prefixEnd)
    const rule = prelude.slice(prefixEnd)
    const body = css.slice(open + 1, close)
    const trimmed = rule.replace(/\/\*[\s\S]*?\*\//g, '').trim()
    if (/^@(?:media|supports|container|layer|scope)\b/i.test(trimmed)) {
      output += `${prelude}{${augmentStylesheet(body, mappings)}}`
    } else if (trimmed.startsWith('@')) {
      output += `${prelude}{${body}}`
    } else {
      output += `${prefix}${augmentSelectors(rule, mappings)}{${body}}`
    }
    cursor = close + 1
  }
  return output
}

export function movePage(deck: Deck, id: string, destination: number): Deck {
  const { doc, root } = documentFor(deck)
  const slides = Array.from(root.children)
  const from = slides.findIndex((item) => item.getAttribute('data-slide') === id)
  if (from < 0 || destination < 0 || destination >= slides.length) throw new Error('ページの移動先が無効です')
  if (from === destination) return deck
  const element = slides[from]
  const remaining = slides.filter((item) => item !== element)
  root.insertBefore(element, remaining[destination] ?? null)
  return finish(doc)
}

export function addPage(deck: Deck, afterId: string): Deck {
  const { doc, root } = documentFor(deck)
  const previous = slideElement(root, afterId)
  const used = new Set(deck.slides.map((slide) => slide.id))
  let number = 1
  while (used.has(`slide-${number}`)) number++
  const slide = doc.createElement('section')
  slide.setAttribute('data-slide', `slide-${number}`)
  // Keep the blank canvas independent of presentation-specific slide classes.
  slide.style.setProperty('position', 'relative', 'important')
  slide.style.setProperty('width', '1280px', 'important')
  slide.style.setProperty('height', '720px', 'important')
  slide.style.setProperty('overflow', 'hidden', 'important')
  slide.style.setProperty('background', '#ffffff', 'important')
  const layer = doc.createElement('div')
  layer.setAttribute('data-editable-layer', '')
  slide.append(layer)
  previous.after(slide)
  return finish(doc)
}

export function duplicatePage(deck: Deck, id: string): Deck {
  const { doc, root } = documentFor(deck)
  const original = slideElement(root, id)
  const clone = original.cloneNode(true) as Element
  const mappings: IdMappings = { 'data-slide': new Map(), 'data-editable': new Map(), 'data-editable-image': new Map(), 'data-element-id': new Map() }
  const ids = [
    ['data-slide', new Set(deck.slides.map((slide) => slide.id))],
    ['data-editable', new Set(deck.slides.flatMap((slide) => slide.editables.map((item) => item.id)))],
    ['data-editable-image', new Set(deck.slides.flatMap((slide) => slide.images.map((item) => item.id)))],
    ['data-element-id', new Set(deck.slides.flatMap((slide) => slide.elements.map((item) => item.id)))],
  ] as const
  for (const [attribute, used] of ids) {
    for (const element of [clone, ...Array.from(clone.querySelectorAll(`[${attribute}]`))]) {
      const oldId = element.getAttribute(attribute)
      if (oldId !== null) {
        const nextId = uniqueId(oldId, used)
        element.setAttribute(attribute, nextId)
        mappings[attribute].set(oldId, nextId)
      }
    }
  }
  const htmlIds = new Set(Array.from(doc.querySelectorAll('[id]')).map((item) => item.id))
  const fragmentIds = new Map<string, string>()
  for (const element of [clone, ...Array.from(clone.querySelectorAll('[id]'))]) {
    if (!element.id) continue
    const previous = element.id
    const replacement = uniqueId(previous, htmlIds)
    element.id = replacement
    fragmentIds.set(previous, replacement)
  }
  for (const link of clone.querySelectorAll('a[href^="#"]')) {
    const fragment = link.getAttribute('href')!.slice(1)
    const replacement = fragmentIds.get(fragment)
    if (replacement) link.setAttribute('href', `#${replacement}`)
  }
  original.after(clone)
  writeComments(doc, [...deck.comments, ...deck.comments.filter((item) => item.slideId === id).map((item) => ({
    ...item,
    slideId: mappings['data-slide'].get(item.slideId) ?? item.slideId,
    targetId: item.targetId === undefined ? undefined : mappings[{ text: 'data-editable', image: 'data-editable-image', element: 'data-element-id', slide: 'data-slide' }[item.kind] as keyof IdMappings].get(item.targetId) ?? item.targetId,
  }))])
  for (const style of doc.querySelectorAll('style')) style.textContent = augmentStylesheet(style.textContent ?? '', mappings)
  return finish(doc)
}

export function removePage(deck: Deck, id: string): Deck {
  if (deck.slides.length <= 1) throw new Error('最後の1ページは削除できません')
  const { doc, root } = documentFor(deck)
  slideElement(root, id).remove()
  writeComments(doc, deck.comments.filter((item) => item.slideId !== id))
  return finish(doc)
}
