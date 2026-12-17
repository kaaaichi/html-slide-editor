import { parseDeck } from './parseDeck'
import type { Deck, Geometry } from './types'
import { validGeometry } from './geometry'

export type ChartPoint = { label: string; value: number }
export type DataObject = { kind: 'table'; cells: string[][] } | { kind: 'chart'; title: string; points: ChartPoint[] }

const coordinates = ['data-layout-x', 'data-layout-y', 'data-layout-width', 'data-layout-height'] as const

function validText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
}

export function validDataObject(value: DataObject): boolean {
  if (value.kind === 'table') return value.cells.length >= 1 && value.cells.length <= 20 &&
    value.cells.every((row) => row.length === value.cells[0].length && row.length >= 1 && row.length <= 20 && row.every(validText))
  return validText(value.title) && value.points.length >= 1 && value.points.length <= 20 &&
    value.points.every((point) => validText(point.label) && Number.isFinite(point.value) && point.value >= 0 && point.value <= 1_000_000 && /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(String(point.value)))
}

export function readDataObject(target: Element): DataObject | null {
  const kind = target.getAttribute('data-editor-data-object')
  if (kind !== 'table' && kind !== 'chart') return null
  if (target.tagName !== 'DIV' || !target.hasAttribute('data-element-id') || !target.parentElement?.hasAttribute('data-editable-layer')) return null
  if (kind === 'table') {
    const table = target.firstElementChild
    if (target.children.length !== 1 || table?.tagName !== 'TABLE' || table.children.length !== 1 || table.firstElementChild?.tagName !== 'TBODY') return null
    const rows = Array.from(table.firstElementChild.children)
    if (rows.some((row) => row.tagName !== 'TR')) return null
    const cells = rows.map((row, index) => Array.from(row.children).map((cell) => {
      if (cell.tagName !== (index === 0 ? 'TH' : 'TD') || cell.children.length) return null
      return cell.textContent ?? ''
    }))
    if (cells.some((row) => row.includes(null))) return null
    const value: DataObject = { kind, cells: cells as string[][] }
    return validDataObject(value) ? value : null
  }
  if (target.children.length !== 2 || target.children[0].tagName !== 'H3' || target.children[0].children.length || target.children[1].tagName !== 'DIV' || target.children[1].getAttribute('data-chart-rows') === null) return null
  const rows = Array.from(target.children[1].children)
  const points = rows.map((row) => {
    if (row.tagName !== 'DIV' || row.children.length !== 3 || row.children[0].tagName !== 'SPAN' || row.children[1].tagName !== 'SPAN' || row.children[2].tagName !== 'SPAN' || Array.from(row.children).some((child) => child.children.length)) return null
    const raw = row.getAttribute('data-chart-value')
    if (raw === null || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(raw) || row.children[2].textContent !== raw) return null
    return { label: row.children[0].textContent ?? '', value: Number(raw) }
  })
  if (points.includes(null)) return null
  const value: DataObject = { kind, title: target.children[0].textContent ?? '', points: points as ChartPoint[] }
  return validDataObject(value) ? value : null
}

function draw(doc: Document, target: Element, value: DataObject): void {
  target.replaceChildren()
  target.setAttribute('data-editor-data-object', value.kind)
  if (value.kind === 'table') {
    const table = doc.createElement('table')
    table.style.cssText = 'width:100%;height:100%;border-collapse:collapse;table-layout:fixed;font:20px Arial,sans-serif;background:white;color:#263238'
    const body = doc.createElement('tbody')
    for (const [index, row] of value.cells.entries()) {
      const tr = doc.createElement('tr')
      for (const text of row) {
        const cell = doc.createElement(index === 0 ? 'th' : 'td')
        if (index === 0) cell.setAttribute('scope', 'col')
        cell.textContent = text
        ;(cell as HTMLElement).style.cssText = `border:1px solid #9aa0a6;padding:6px;overflow:hidden;text-align:left;${index === 0 ? 'background:#e8f0fe;font-weight:600' : ''}`
        tr.append(cell)
      }
      body.append(tr)
    }
    table.append(body)
    target.append(table)
    return
  }
  const title = doc.createElement('h3')
  title.textContent = value.title
  title.style.cssText = 'margin:0 0 12px;font:600 22px Arial,sans-serif;color:#263238'
  const rows = doc.createElement('div')
  rows.setAttribute('data-chart-rows', '')
  rows.style.cssText = 'display:grid;gap:6px;font:16px Arial,sans-serif;color:#263238'
  const max = Math.max(1, ...value.points.map((point) => point.value))
  for (const point of value.points) {
    const row = doc.createElement('div')
    row.setAttribute('data-chart-value', String(point.value))
    row.style.cssText = 'display:grid;grid-template-columns:25% 1fr 15%;gap:8px;align-items:center;min-height:25px'
    const label = doc.createElement('span')
    label.textContent = point.label
    const bar = doc.createElement('span')
    bar.style.cssText = 'display:block;height:18px;background:#4285f4;width:' + Math.round(point.value / max * 100) + '%'
    const amount = doc.createElement('span')
    amount.textContent = String(point.value)
    row.append(label, bar, amount)
    rows.append(row)
  }
  target.append(title, rows)
}

function edit(deck: Deck, change: (doc: Document) => void): Deck {
  const doc = new DOMParser().parseFromString(deck.source, 'text/html')
  change(doc)
  const result = parseDeck(`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

export function insertDataObject(deck: Deck, slideId: string, geometry: Geometry, value: DataObject): { deck: Deck; id: string } {
  if (!validGeometry(geometry) || !validDataObject(value)) throw new Error('表・グラフの内容または配置が無効です。')
  const used = new Set(deck.slides.flatMap((slide) => [slide.id, ...slide.editables.map((item) => item.id), ...slide.images.map((item) => item.id), ...slide.elements.map((item) => item.id)]))
  let n = 1
  while (used.has(`data-object-${n}`)) n++
  const id = `data-object-${n}`
  const next = edit(deck, (doc) => {
    const slide = Array.from(doc.querySelectorAll('section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
    if (!slide) throw new Error('スライドが見つかりません。')
    let layer = Array.from(slide.children).find((item) => item.hasAttribute('data-editable-layer'))
    if (!layer) { layer = doc.createElement('div'); layer.setAttribute('data-editable-layer', ''); slide.append(layer) }
    const target = doc.createElement('div')
    target.setAttribute('data-element-id', id)
    for (const [index, attribute] of coordinates.entries()) target.setAttribute(attribute, String([geometry.x, geometry.y, geometry.width, geometry.height][index]))
    draw(doc, target, value)
    layer.append(target)
  })
  return { deck: next, id }
}

export function updateDataObject(deck: Deck, id: string, value: DataObject): Deck {
  if (!validDataObject(value)) throw new Error('表・グラフの内容が無効です。')
  return edit(deck, (doc) => {
    const target = Array.from(doc.querySelectorAll('[data-element-id]')).find((item) => item.getAttribute('data-element-id') === id)
    if (!target || !readDataObject(target) || target.getAttribute('data-editor-data-object') !== value.kind) throw new Error('表・グラフが見つかりません。')
    draw(doc, target, value)
  })
}
