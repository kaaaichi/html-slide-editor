import { expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { insertImage, insertTextBox, setImageAlt } from './insertContent'
import { serializeDeck, setEdit } from './editorModel'
import { setGeometry } from './geometry'
import { duplicatePage } from './pages'
import { createHistory, recordChange, redo, undo } from './history'
import { readRecovery, writeRecovery } from './recovery'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg=='
const source = '<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer></div></section></main></body></html>'
function deck(html = source) {
  const result = parseDeck(html)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

it('inserts text and a local image with unique IDs, then exports and reopens edits and geometry', () => {
  const text = insertTextBox(deck(), 'one', { x: 20, y: 30, width: 300, height: 100 })
  const image = insertImage(text.deck, 'one', { x: 400, y: 80, width: 320, height: 240 }, png)
  const withAlt = setImageAlt(image.deck, image.id, '青い点')
  const edited = setEdit(withAlt, {}, text.id, 'こんにちは <script>')
  const geometry = setGeometry(withAlt, {}, `image:${image.id}`, { x: 500, y: 90, width: 200, height: 150 })
  const reopened = deck(serializeDeck(withAlt, edited, {}, {}, withAlt.comments, {}, geometry))
  expect(reopened.slides[0].editables).toContainEqual({ id: text.id, text: 'こんにちは <script>', tagName: 'DIV' })
  expect(reopened.slides[0].images).toContainEqual({ id: image.id, src: png, alt: '青い点' })
  expect(reopened.slides[0].layouts[`image:${image.id}`]).toEqual({ x: 500, y: 90, width: 200, height: 150 })
  const copy = duplicatePage(reopened, 'one')
  expect(copy.slides[1].editables[0].id).not.toBe(text.id)
  expect(copy.slides[1].images[0].id).not.toBe(image.id)
})

it('keeps insertion in history and recovery and rejects unsafe images and geometry', () => {
  const original = deck()
  const inserted = insertTextBox(original, 'one', { x: 10, y: 10, width: 100, height: 40 })
  const initial = { source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: [] }
  const history = recordChange(createHistory(initial), { ...initial, source: inserted.deck.source }, '挿入', (a, b) => a.source === b.source)
  expect(undo(history).present.source).toBe(source)
  expect(redo(undo(history)).present.source).toBe(inserted.deck.source)
  const storage = new Map<string, string>()
  const local = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value) }, removeItem: (key: string) => { storage.delete(key) } } as Storage
  writeRecovery(local, { fileName: 'deck.html', source: inserted.deck.source, edits: {}, savedAt: 1 })
  expect(readRecovery(local)?.source).toBe(inserted.deck.source)
  expect(() => insertImage(original, 'one', { x: 0, y: 0, width: 100, height: 100 }, 'https://example.com/a.png')).toThrow()
  expect(() => insertTextBox(original, 'one', { x: 1200, y: 0, width: 200, height: 100 })).toThrow()
})
