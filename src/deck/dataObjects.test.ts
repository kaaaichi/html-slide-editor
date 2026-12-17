import { describe, expect, it } from 'vitest'
import { insertDataObject, updateDataObject } from './dataObjects'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { createHistory, recordChange, redo, undo } from './history'
import { readRecovery, writeRecovery } from './recovery'
import { duplicatePage } from './pages'

const source = '<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer></div></section></main></body></html>'
function deck() { const result = parseDeck(source); if (!result.ok) throw new Error(result.errors.join(' / ')); return result.deck }
const box = { x: 200, y: 160, width: 700, height: 350 }

describe('self contained table and chart', () => {
  it('inserts, edits, exports, reopens, duplicates, and rejects unsafe table cells', () => {
    const original = deck()
    const inserted = insertDataObject(original, 'one', box, { kind: 'table', cells: [['A', 'B'], ['1', '2']] })
    const changed = updateDataObject(inserted.deck, inserted.id, { kind: 'table', cells: [['見出し', 'B'], ['<script>alert(1)</script>', '2']] })
    const html = serializeDeck(changed, {})
    const reopened = parseDeck(html)
    expect(reopened.ok).toBe(true)
    if (!reopened.ok) return
    expect(reopened.deck.slides[0].elements[0].dataObject).toEqual({ kind: 'table', cells: [['見出し', 'B'], ['<script>alert(1)</script>', '2']] })
    expect(html).toContain('&lt;script&gt;')
    const duplicate = duplicatePage(reopened.deck, 'one')
    expect(duplicate.slides[1].elements[0].id).not.toBe(inserted.id)
    expect(duplicate.slides[1].elements[0].dataObject).toEqual(reopened.deck.slides[0].elements[0].dataObject)
    expect(() => updateDataObject(changed, inserted.id, { kind: 'table', cells: [['x'], ['a', 'b']] })).toThrow()
    const injected = html.replace('</td>', '<img src="data:image/png;base64,abc"></td>')
    expect(parseDeck(injected).ok).toBe(false)
  })

  it('keeps chart data through history, recovery, and reloading; rejects non-finite data', () => {
    const original = deck()
    const inserted = insertDataObject(original, 'one', box, { kind: 'chart', title: 'Sales', points: [{ label: 'A', value: 10 }, { label: 'B', value: 20 }] })
    const edited = updateDataObject(inserted.deck, inserted.id, { kind: 'chart', title: '売上', points: [{ label: '東京', value: 0.29 }, { label: '大阪', value: 50 }] })
    const initial = { source: original.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: [] }
    const history = recordChange(createHistory(initial), { ...initial, source: edited.source }, 'グラフを編集', (a, b) => a.source === b.source)
    expect(undo(history).present.source).toBe(original.source)
    expect(redo(undo(history)).present.source).toBe(edited.source)
    const storage = new Map<string, string>()
    const local = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value) }, removeItem: (key: string) => { storage.delete(key) } }
    writeRecovery(local, { fileName: 'chart.html', source: edited.source, edits: {}, savedAt: 1 })
    const recovered = parseDeck(readRecovery(local)!.source)
    expect(recovered.ok).toBe(true)
    if (recovered.ok) expect(recovered.deck.slides[0].elements[0].dataObject).toEqual({ kind: 'chart', title: '売上', points: [{ label: '東京', value: 0.29 }, { label: '大阪', value: 50 }] })
    expect(() => updateDataObject(edited, inserted.id, { kind: 'chart', title: 'bad', points: [{ label: 'x', value: Infinity }] })).toThrow()
    expect(parseDeck(edited.source.replace('data-chart-value="0.29"', 'data-chart-value="-25"')).ok).toBe(false)
  })
})
