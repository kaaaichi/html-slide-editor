import { validFormatValue } from './formatting'
import type { TextFormat } from './types'

export type InlineProperty = 'fontFamily' | 'fontSize' | 'color' | 'fontWeight' | 'fontStyle' | 'textDecoration'
type InlineFormat = Partial<Pick<TextFormat, InlineProperty>>
type Character = { text: string; format: InlineFormat }
const cssNames: Record<InlineProperty, string> = {
  fontFamily: 'font-family', fontSize: 'font-size', color: 'color', fontWeight: 'font-weight',
  fontStyle: 'font-style', textDecoration: 'text-decoration',
}

export function validInlineChildren(target: Element): boolean {
  return Array.from(target.childNodes).every((node) => node.nodeType === Node.TEXT_NODE ||
    node.nodeType === Node.ELEMENT_NODE && node instanceof HTMLElement && node.tagName === 'SPAN' &&
    node.childElementCount === 0 && node.attributes.length === 1 && node.hasAttribute('style') &&
    !!readInlineFormat(node) && node.style.length === Object.keys(readInlineFormat(node) ?? {}).length)
}

function readInlineFormat(span: HTMLElement): InlineFormat | null {
  const format: InlineFormat = {}
  if (!span.style.length) return null
  for (const name of Array.from(span.style)) {
    const property = (Object.keys(cssNames) as InlineProperty[]).find((key) => cssNames[key] === name)
    let value = span.style.getPropertyValue(name).trim()
    if (property === 'color') {
      const rgb = /^rgb\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/.exec(value)
      if (rgb && rgb.slice(1).every((part) => Number(part) <= 255)) value = `#${rgb.slice(1).map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`
    }
    if (!property || !validFormatValue(property, value)) return null
    Object.assign(format, { [property]: value })
  }
  return format
}

function characters(target: Element): Character[] {
  const result: Character[] = []
  for (const child of Array.from(target.childNodes)) {
    const format = child instanceof HTMLElement ? readInlineFormat(child) ?? {} : {}
    for (const text of (child.textContent ?? '').split('')) result.push({ text, format: { ...format } })
  }
  return result
}

function writeCharacters(target: Element, chars: Character[]): void {
  target.replaceChildren()
  let start = 0
  while (start < chars.length) {
    const format = chars[start].format
    const signature = JSON.stringify(format)
    let end = start + 1
    while (end < chars.length && JSON.stringify(chars[end].format) === signature) end++
    const value = chars.slice(start, end).map((item) => item.text).join('')
    if (Object.keys(format).length) {
      const span = target.ownerDocument.createElement('span')
      for (const key of Object.keys(format) as InlineProperty[]) span.style.setProperty(cssNames[key], format[key]!)
      span.textContent = value
      target.append(span)
    } else target.append(target.ownerDocument.createTextNode(value))
    start = end
  }
}

export function applyInlineFormat(target: Element, start: number, end: number, property: InlineProperty, value: string | null): boolean {
  if (value !== null && !validFormatValue(property, value)) return false
  const chars = characters(target)
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > chars.length || start >= end) return false
  for (let index = start; index < end; index++) {
    if (value === null) delete chars[index].format[property]
    else Object.assign(chars[index].format, { [property]: value })
  }
  writeCharacters(target, chars)
  return true
}

// Preserve styles outside the single changed text range when direct typing changes a rich text box.
export function replaceInlineText(target: Element, nextText: string): void {
  const before = characters(target)
  const oldText = before.map((item) => item.text).join('')
  if (oldText === nextText) return
  const after = nextText.split('')
  let prefix = 0
  while (prefix < before.length && prefix < after.length && before[prefix].text === after[prefix]) prefix++
  let suffix = 0
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix].text === after[after.length - 1 - suffix]) suffix++
  const insertionFormat = before[prefix - 1]?.format ?? before[prefix]?.format ?? {}
  const inserted = after.slice(prefix, after.length - suffix).map((text) => ({ text, format: { ...insertionFormat } }))
  writeCharacters(target, [...before.slice(0, prefix), ...inserted, ...before.slice(before.length - suffix)])
}

export function setListMarkers(target: Element, kind: 'none' | 'bullet' | 'number'): void {
  const chars = characters(target)
  const lines: Character[][] = [[]]
  for (const char of chars) {
    if (char.text === '\n') lines.push([])
    else lines[lines.length - 1].push(char)
  }
  const result: Character[] = []
  lines.forEach((line, index) => {
    const text = line.map((char) => char.text).join('')
    const prefix = /^(?:• |\d+\. )/.exec(text)?.[0].length ?? 0
    const content = line.slice(prefix)
    const marker = kind === 'bullet' ? '• ' : kind === 'number' ? `${index + 1}. ` : ''
    if (index) result.push({ text: '\n', format: {} })
    result.push(...marker.split('').map((char) => ({ text: char, format: {} })), ...content)
  })
  writeCharacters(target, result)
}

export function editInlineSource(source: string, id: string, start: number, end: number, property: InlineProperty, value: string | null): string | null {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const target = Array.from(doc.querySelectorAll('[data-editable]')).find((item) => item.getAttribute('data-editable') === id)
  if (!target || !applyInlineFormat(target, start, end, property, value)) return null
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}

export function inlineRangeValue(source: string, id: string, start: number, end: number, property: InlineProperty): string | null {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const target = Array.from(doc.querySelectorAll('[data-editable]')).find((item) => item.getAttribute('data-editable') === id)
  if (!target) return null
  const selected = characters(target).slice(start, end)
  if (!selected.length) return null
  const first = selected[0].format[property]
  return first && selected.every((char) => char.format[property] === first) ? first : null
}

export function replaceInlineSourceText(source: string, id: string, value: string): string | null {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const target = Array.from(doc.querySelectorAll('[data-editable]')).find((item) => item.getAttribute('data-editable') === id)
  if (!target || !target.children.length) return null
  replaceInlineText(target, value)
  const list = target.getAttribute('data-text-list')
  if (list === 'bullet' || list === 'number') setListMarkers(target, list)
  if (value.includes('\n')) (target as HTMLElement).style.setProperty('white-space', 'pre-wrap')
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}
