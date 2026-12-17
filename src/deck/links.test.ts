import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { getLink, safeLink, setLink } from './links'
import { serializeDeck } from './editorModel'
import { duplicatePage } from './pages'
import { createHistory, recordChange, undo, redo } from './history'
import { readRecovery, writeRecovery } from './recovery'

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg=='
const source = `<!doctype html><html><body><main data-slide-deck><section data-slide="one" id="slide-one"><h1 data-editable="title">Hello</h1><img data-editable-image="photo" src="${image}"><div data-element-id="shape">Shape</div></section></main></body></html>`
function deck(html = source) {
  const result = parseDeck(html)
  if (!result.ok) throw new Error(result.errors.join(', '))
  return result.deck
}

describe('links', () => {
  it.each(['javascript:alert(1)', 'http://example.com', 'https://user:pass@example.com', 'https://example.com\n.test', '#', '#bad\nname'])('rejects unsafe link %s', (value) => {
    expect(safeLink(value)).toBe(false)
    expect(parseDeck(source.replace('Hello</h1>', `Hello</h1><a href="${value}">bad</a>`)).ok).toBe(false)
  })

  it('exports and reloads links on text, image and other ID elements while editing text', () => {
    const original = deck()
    let links = setLink(original, {}, 'text', 'title', 'https://example.com/?a=1&b=2')
    links = setLink(original, links, 'image', 'photo', '#slide-one')
    links = setLink(original, links, 'element', 'shape', 'https://example.org')
    const html = serializeDeck(original, { title: 'Updated <safe>' }, {}, {}, [], links)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const title = doc.querySelector('[data-editable="title"]')!
    expect(title.textContent).toBe('Updated <safe>')
    expect(title.children.length).toBe(0)
    expect(title.parentElement?.getAttribute('href')).toBe('https://example.com/?a=1&b=2')
    expect(title.parentElement?.getAttribute('rel')).toContain('noopener')
    expect(doc.querySelector('[data-editable-image="photo"]')?.parentElement?.getAttribute('href')).toBe('#slide-one')
    expect(doc.querySelector('[data-element-id="shape"]')?.parentElement?.getAttribute('href')).toBe('https://example.org')
    expect(getLink(deck(html), {}, 'text', 'title')).toBe('https://example.com/?a=1&b=2')
    expect(getLink(deck(html), {}, 'image', 'photo')).toBe('#slide-one')
    expect(getLink(deck(html), {}, 'element', 'shape')).toBe('https://example.org')
    expect(doc.querySelectorAll('a[href]')).toHaveLength(3)
  })

  it('changes and removes an imported anchor link', () => {
    const original = deck(source.replace('<h1 data-editable="title">Hello</h1>', '<a href="https://old.example"><h1 data-editable="title">Hello</h1></a>'))
    const changed = setLink(original, {}, 'text', 'title', '#slide-one')
    expect(getLink(original, changed, 'text', 'title')).toBe('#slide-one')
    const html = serializeDeck(original, {}, {}, {}, [], changed)
    expect(deck(html).slides[0].editables[0].text).toBe('Hello')
    const removed = setLink(original, {}, 'text', 'title', null)
    expect(new DOMParser().parseFromString(serializeDeck(original, {}, {}, {}, [], removed), 'text/html').querySelector('a[href]')).toBeNull()
  })

  it('keeps link edits in shared undo/redo history and validated recovery', () => {
    const original = deck()
    const initial = { source, texts: {}, formats: {}, images: {}, comments: [], links: {} }
    const changed = { ...initial, links: setLink(original, {}, 'text', 'title', '#slide-one') }
    const history = recordChange(createHistory(initial), changed, 'link', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(history).present.links).toEqual({})
    expect(redo(undo(history)).present.links).toEqual(changed.links)
    let raw: string | null = null
    const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value }, removeItem: () => { raw = null } }
    writeRecovery(storage, { fileName: 'deck.html', source, edits: {}, links: changed.links, savedAt: 1 })
    expect(readRecovery(storage)?.links).toEqual(changed.links)
    writeRecovery(storage, { fileName: 'deck.html', source, edits: {}, links: { 'text:title': 'javascript:alert(1)' }, savedAt: 2 })
    expect(readRecovery(storage)).toBeNull()
  })

  it('duplicates local links with their target fragment IDs', () => {
    const original = deck(serializeDeck(deck(), {}, {}, {}, [], { 'text:title': '#slide-one' }))
    const copy = duplicatePage(original, 'one')
    const doc = new DOMParser().parseFromString(copy.source, 'text/html')
    const section = doc.querySelector('[data-slide="one-copy"]')!
    expect(section.id).toBe('slide-one-copy')
    expect(section.querySelector('a')?.getAttribute('href')).toBe('#slide-one-copy')
    expect(copy.slides[1].editables[0].id).toBe('title-copy')
  })

  it('preserves comments beside links and copies them to the new element IDs', () => {
    const original = deck()
    const linked = deck(serializeDeck(original, {}, {}, {}, [{ slideId: 'one', kind: 'text', targetId: 'title', text: 'Revise heading' }], { 'text:title': 'https://example.com' }))
    expect(linked.comments).toHaveLength(1)
    const copied = duplicatePage(linked, 'one')
    expect(copied.comments).toContainEqual({ slideId: 'one-copy', kind: 'text', targetId: 'title-copy', text: 'Revise heading' })
    expect(getLink(copied, {}, 'text', 'title-copy')).toBe('https://example.com')
  })
})
