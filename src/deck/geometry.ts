import type { Deck, Geometry, GeometryEdits } from './types'

export const geometryAttributes = ['data-layout-x', 'data-layout-y', 'data-layout-width', 'data-layout-height'] as const
const numberPattern = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/

export function geometryKey(element: Element): string | null {
  for (const [attribute, kind] of [['data-editable', 'text'], ['data-editable-image', 'image'], ['data-element-id', 'element']] as const) {
    const id = element.getAttribute(attribute)
    if (id) return `${kind}:${id}`
  }
  return null
}

export function readGeometry(element: Element): Geometry | null {
  const values = geometryAttributes.map((name) => element.getAttribute(name))
  if (values.some((value) => value === null || !numberPattern.test(value))) return null
  const [x, y, width, height] = values.map(Number)
  const geometry = { x, y, width, height }
  return validGeometry(geometry) ? geometry : null
}

export function validGeometry(value: unknown): value is Geometry {
  if (!value || typeof value !== 'object') return false
  const rect = value as Geometry
  return [rect.x, rect.y, rect.width, rect.height].every((number) =>
    typeof number === 'number' && Number.isFinite(number) && number >= 0 && Math.abs(Math.round(number * 100) - number * 100) < 1e-7) &&
    rect.width >= 1 && rect.height >= 1 && rect.x + rect.width <= 1280 && rect.y + rect.height <= 720
}

export function originalGeometry(deck: Deck, key: string): Geometry | null {
  return deck.slides.map((slide) => slide.layouts[key]).find(Boolean) ?? null
}

export function getGeometry(deck: Deck, edits: GeometryEdits, key: string): Geometry | null {
  return edits[key] ?? originalGeometry(deck, key)
}

export function setGeometry(deck: Deck, edits: GeometryEdits, key: string, geometry: Geometry): GeometryEdits {
  if (!originalGeometry(deck, key) || !validGeometry(geometry)) throw new Error('編集可能なレイヤーの範囲内で位置と大きさを指定してください。')
  const next = { ...edits }
  if (JSON.stringify(geometry) === JSON.stringify(originalGeometry(deck, key))) delete next[key]
  else next[key] = geometry
  return next
}

export function validGeometryEdits(deck: Deck, value: unknown): value is GeometryEdits {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, geometry]) => !!originalGeometry(deck, key) && validGeometry(geometry))
}

function applyGeometryStyle(element: HTMLElement, geometry: Geometry): void {
  const pairs: [string, string][] = [
    ['position', 'absolute'], ['left', `${geometry.x}px`], ['top', `${geometry.y}px`],
    ['width', `${geometry.width}px`], ['height', `${geometry.height}px`],
    ['right', 'auto'], ['bottom', 'auto'], ['margin', '0'], ['transform', 'none'], ['box-sizing', 'border-box'],
  ]
  for (const [property, value] of pairs) element.style.setProperty(property, value, 'important')
}

export function applyGeometry(doc: Document, edits: GeometryEdits): void {
  for (const layer of doc.querySelectorAll<HTMLElement>('[data-editable-layer]')) {
    const slide = layer.closest<HTMLElement>('[data-slide]')
    if (!slide) continue
    slide.style.setProperty('position', 'relative', 'important')
    for (const [property, value] of [['position', 'absolute'], ['left', '0'], ['top', '0'], ['width', '1280px'], ['height', '720px']] as const) {
      layer.style.setProperty(property, value, 'important')
    }
    for (const target of layer.querySelectorAll<HTMLElement>('[data-layout-x]')) {
      const key = geometryKey(target)
      if (!key) continue
      const geometry = edits[key] ?? readGeometry(target)
      if (!geometry) throw new Error('要素の座標が無効です。')
      if (edits[key] && target.hasAttribute('data-text-base-height')) target.setAttribute('data-text-base-height', String(geometry.height))
      for (const [attribute, value] of geometryAttributes.map((attribute, index) => [attribute, [geometry.x, geometry.y, geometry.width, geometry.height][index]] as const)) {
        target.setAttribute(attribute, String(value))
      }
      applyGeometryStyle(target, geometry)
    }
  }
}
