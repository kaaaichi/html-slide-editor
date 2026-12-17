import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { getGeometry, setGeometry } from './geometry'
import { duplicatePage } from './pages'
import { createHistory, recordChange, undo } from './history'

const source = `<!doctype html><html><head><title>Geometry</title></head><body><main data-slide-deck>
<section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer>
<h1 data-editable="title" data-layout-x="20" data-layout-y="30" data-layout-width="400" data-layout-height="80">Title</h1>
<a href="https://example.com"><div data-element-id="shape" data-layout-x="50" data-layout-y="150" data-layout-width="100" data-layout-height="60" style="background:red"></div></a>
</div></section></main></body></html>`

function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('editable geometry layer', () => {
  it('exports edited coordinates as standalone HTML and reads them back', () => {
    const original = deck()
    const edits = setGeometry(original, {}, 'text:title', { x: 120, y: 90, width: 500, height: 100 })
    const html = serializeDeck(original, {}, {}, {}, [], {}, edits)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
    expect(title.getAttribute('data-layout-x')).toBe('120')
    expect(title.style.getPropertyValue('left')).toBe('120px')
    expect(title.style.getPropertyPriority('left')).toBe('important')
    expect(doc.querySelector<HTMLElement>('[data-editable-layer]')!.style.position).toBe('absolute')
    const reloaded = parseDeck(html)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(getGeometry(reloaded.deck, {}, 'text:title')).toEqual({ x: 120, y: 90, width: 500, height: 100 })
  })

  it('rejects incomplete or out of bounds geometry and keeps legacy CSS targets unsupported', () => {
    expect(parseDeck(source.replace(' data-layout-height="80"', '')).ok).toBe(false)
    expect(parseDeck(source.replace('data-layout-x="20"', 'data-layout-x="1200"')).ok).toBe(false)
    expect(parseDeck(source.replace('data-layout-width="400"', 'data-layout-width="calc(100% - 1px)"')).ok).toBe(false)
    const legacy = source.replace('<div data-editable-layer>', '').replace('</div></section>', '</section>').replace(/ data-layout-(?:x|y|width|height)="[^"]*"/g, '')
    const result = parseDeck(legacy)
    expect(result.ok).toBe(true)
    if (result.ok) expect(getGeometry(result.deck, {}, 'text:title')).toBeNull()
  })

  it('duplicates IDs and coordinates without changing links or comments', () => {
    const original = deck()
    const duplicated = duplicatePage(original, 'one')
    expect(duplicated.slides[1].layouts['text:title-copy']).toEqual({ x: 20, y: 30, width: 400, height: 80 })
    expect(duplicated.slides[1].layouts['element:shape-copy']).toEqual({ x: 50, y: 150, width: 100, height: 60 })
    expect(duplicated.source).toContain('href="https://example.com"')
  })

  it('records a geometry change in the same undo history', () => {
    const original = deck()
    const initial = { source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: [] }
    const edited = { ...initial, geometry: setGeometry(original, {}, 'text:title', { x: 40, y: 30, width: 400, height: 80 }) }
    const history = recordChange(createHistory(initial), edited, '位置・大きさを変更', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(history).present.geometry).toEqual({})
  })

  it('serializes coordinates by name even when object keys arrive out of order', () => {
    const original = deck()
    const geometry = { height: 100, width: 500, y: 90, x: 120 }
    const html = serializeDeck(original, {}, {}, {}, [], {}, { 'text:title': geometry })
    const title = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-editable="title"]')!
    expect(['x', 'y', 'width', 'height'].map((name) => title.getAttribute(`data-layout-${name}`))).toEqual(['120', '90', '500', '100'])
  })
})
