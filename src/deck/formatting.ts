import type { Deck, FormatEdits, TextFormat } from './types'
import { setListMarkers } from './inlineText'

export type FormatProperty = keyof TextFormat

const cssProperties: Record<FormatProperty, string> = {
  fontSize: 'font-size',
  color: 'color',
  fontWeight: 'font-weight',
  textAlign: 'text-align',
  fontFamily: 'font-family',
  fontStyle: 'font-style',
  textDecoration: 'text-decoration',
  lineHeight: 'line-height',
  padding: 'padding',
  autofit: '--slide-autofit',
  listStyle: '--slide-list-style',
}

export function validFormatValue(property: FormatProperty, value: string): boolean {
  switch (property) {
    case 'fontSize': return /^(?:[1-9]\d?|[12]\d\d|300)px$/.test(value)
    case 'color': return /^#[0-9a-fA-F]{6}$/.test(value)
    case 'fontWeight': return value === 'normal' || value === 'bold'
    case 'textAlign': return value === 'left' || value === 'center' || value === 'right' || value === 'justify'
    case 'fontFamily': return ['Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Tahoma', 'Courier New', 'sans-serif', 'serif', 'monospace'].includes(value)
    case 'fontStyle': return value === 'normal' || value === 'italic'
    case 'textDecoration': return value === 'none' || value === 'underline'
    case 'lineHeight': return /^(?:1(?:\.\d{1,2})?|2(?:\.0{1,2})?)$/.test(value)
    case 'padding': return /^(?:0|[1-9]\d?)px$/.test(value)
    case 'autofit': return ['none', 'shrink', 'resize'].includes(value)
    case 'listStyle': return ['none', 'bullet', 'number'].includes(value)
  }
}

export function validFormatEdits(deck: Deck, value: unknown): value is FormatEdits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const ids = new Set(deck.slides.flatMap((slide) => slide.editables.map((item) => item.id)))
  return Object.entries(value).every(([id, format]) =>
    ids.has(id) && !!format && typeof format === 'object' && !Array.isArray(format) &&
    Object.entries(format).every(([property, setting]) =>
      Object.hasOwn(cssProperties, property) && typeof setting === 'string' && validFormatValue(property as FormatProperty, setting)))
}

export function setFormat(deck: Deck, edits: FormatEdits, id: string, property: FormatProperty, value: string | null): FormatEdits {
  if (!deck.slides.some((slide) => slide.editables.some((item) => item.id === id))) return edits
  if (value !== null && !validFormatValue(property, value)) return edits
  const next: FormatEdits = Object.assign(Object.create(null), edits)
  const item = { ...next[id] }
  if (value === null) delete item[property]
  else Object.assign(item, { [property]: value })
  if (Object.keys(item).length) next[id] = item
  else delete next[id]
  return next
}

export function applyFormats(doc: Document, formats: FormatEdits): void {
  for (const target of doc.querySelectorAll<HTMLElement>('[data-editable]')) {
    const id = target.getAttribute('data-editable') ?? ''
    const format = formats[id]
    if (!format) continue
    for (const property of Object.keys(cssProperties) as FormatProperty[]) {
      const value = format[property]
      if (!value || !validFormatValue(property, value)) continue
      if (property === 'autofit') {
        target.setAttribute('data-text-autofit', value)
        if (value === 'none') {
          const baseSize = target.getAttribute('data-text-base-font-size')
          const baseHeight = target.getAttribute('data-text-base-height')
          if (format.fontSize || baseSize) target.style.setProperty('font-size', format.fontSize ?? `${baseSize}px`, 'important')
          if (baseHeight && target.hasAttribute('data-layout-height')) {
            target.setAttribute('data-layout-height', baseHeight)
            target.style.setProperty('height', `${baseHeight}px`, 'important')
          }
          target.removeAttribute('data-text-base-font-size')
          target.removeAttribute('data-text-base-height')
        }
      }
      else if (property === 'listStyle') {
        target.setAttribute('data-text-list', value)
        setListMarkers(target, value as 'none' | 'bullet' | 'number')
        target.style.setProperty('white-space', 'pre-wrap')
      }
      else {
        target.style.setProperty(cssProperties[property], value, 'important')
        if (property === 'fontSize' && target.hasAttribute('data-text-base-font-size')) target.setAttribute('data-text-base-font-size', String(parseFloat(value)))
      }
    }
  }
}

export function applyTextFitting(doc: Document): void {
  for (const target of doc.querySelectorAll<HTMLElement>('[data-editable][data-text-autofit]')) {
    const mode = target.getAttribute('data-text-autofit')
    if (mode !== 'shrink' && mode !== 'resize') continue
    const width = Number(target.getAttribute('data-layout-width'))
    const currentHeight = Number(target.getAttribute('data-layout-height'))
    const y = Number(target.getAttribute('data-layout-y'))
    if (!(width > 0 && currentHeight > 0 && y >= 0)) continue
    const originalSize = Number(target.getAttribute('data-text-base-font-size')) || parseFloat(target.style.fontSize) || 36
    const originalHeight = Number(target.getAttribute('data-text-base-height')) || currentHeight
    if (!target.hasAttribute('data-text-base-font-size')) target.setAttribute('data-text-base-font-size', String(originalSize))
    if (!target.hasAttribute('data-text-base-height')) target.setAttribute('data-text-base-height', String(originalHeight))
    const padding = parseFloat(target.style.padding) || 0
    const lineHeight = Number(target.style.lineHeight) || 1.2
    const text = target.textContent ?? ''
    const estimatedHeight = (size: number) => {
      const capacity = Math.max(1, width - padding * 2)
      let lines = 0
      for (const paragraph of text.split('\n')) {
        let units = 0
        for (const character of paragraph) units += /[\u3000-\u9fff\uff00-\uffef]/u.test(character) ? 1 : 0.58
        lines += Math.max(1, Math.ceil(units * size / capacity))
      }
      return Math.ceil(lines * size * lineHeight + padding * 2)
    }
    if (mode === 'shrink') {
      let size = originalSize
      while (size > 6 && estimatedHeight(size) > currentHeight) size--
      target.style.setProperty('font-size', `${size}px`, 'important')
    } else {
      const height = Math.min(720 - y, Math.max(originalHeight, estimatedHeight(originalSize)))
      target.setAttribute('data-layout-height', String(height))
      target.style.setProperty('height', `${height}px`, 'important')
      target.style.setProperty('font-size', `${originalSize}px`, 'important')
    }
  }
}

export function sourceFormat(deck: Deck, id: string): TextFormat {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  const target = Array.from(doc.querySelectorAll<HTMLElement>('[data-editable]')).find((element) => element.getAttribute('data-editable') === id)
  if (!target) return {}
  const format: TextFormat = {}
  for (const property of Object.keys(cssProperties) as FormatProperty[]) {
    let value = property === 'autofit' ? target.getAttribute('data-text-autofit') ?? '' : property === 'listStyle' ? target.getAttribute('data-text-list') ?? '' : property === 'fontSize' && target.hasAttribute('data-text-base-font-size') ? `${target.getAttribute('data-text-base-font-size')}px` : target.style.getPropertyValue(cssProperties[property]).trim()
    if (property === 'color') {
      const rgb = /^rgb\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/.exec(value)
      if (rgb) value = `#${rgb.slice(1).map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`
    }
    if (validFormatValue(property, value)) Object.assign(format, { [property]: value })
  }
  return format
}
