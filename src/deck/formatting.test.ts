import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { isDirty, serializeDeck, setEdit } from './editorModel'
import { setFormat, sourceFormat, validFormatEdits } from './formatting'
import { renderSlideDocument } from './renderDeck'
import { createHistory, recordChange, redo, undo } from './history'
import type { EditorChanges } from './types'

const source = `<!doctype html><html><head><style>h1{font-size:44px;color:red;text-align:left}</style></head><body><main data-slide-deck><section data-slide="s"><h1 data-editable="title" style="margin: 2px; color: blue">Original</h1></section></main></body></html>`
const parsed = parseDeck(source)
if (!parsed.ok) throw new Error(parsed.errors.join(', '))
const deck = parsed.deck

describe('text formatting', () => {
  it('overrides only selected CSS declarations, then survives export and reload', () => {
    let formats = setFormat(deck, {}, 'title', 'fontSize', '52px')
    formats = setFormat(deck, formats, 'title', 'color', '#123abc')
    formats = setFormat(deck, formats, 'title', 'fontWeight', 'bold')
    formats = setFormat(deck, formats, 'title', 'textAlign', 'center')
    expect(isDirty({}, formats)).toBe(true)
    const html = serializeDeck(deck, {}, formats)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const target = doc.querySelector<HTMLElement>('[data-editable="title"]')!
    expect(doc.querySelector('style')?.textContent).toContain('font-size:44px;color:red;text-align:left')
    expect(target.style.margin).toBe('2px')
    expect(target.style.fontSize).toBe('52px')
    expect(target.style.color).toBe('rgb(18, 58, 188)')
    expect(target.style.fontWeight).toBe('bold')
    expect(target.style.textAlign).toBe('center')
    expect(target.style.getPropertyPriority('color')).toBe('important')
    const reloaded = parseDeck(html)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(sourceFormat(reloaded.deck, 'title')).toEqual({ fontSize: '52px', color: '#123abc', fontWeight: 'bold', textAlign: 'center' })
    expect(renderSlideDocument(deck, {}, 's', formats)).toContain('font-size: 52px !important')
  })

  it('rejects unsafe or out-of-range settings and allows reverting a pending override', () => {
    expect(validFormatEdits(deck, { title: { color: 'red; background:url(https://evil.test)' } })).toBe(false)
    expect(validFormatEdits(deck, { unknown: { color: '#ffffff' } })).toBe(false)
    expect(validFormatEdits(deck, { title: { fontSize: '301px' } })).toBe(false)
    expect(setFormat(deck, {}, 'title', 'color', 'red; background:url(x)')).toEqual({})
    const changed = setFormat(deck, {}, 'title', 'color', '#ffffff')
    expect(setFormat(deck, changed, 'title', 'color', null)).toEqual({})
    expect(sourceFormat(deck, 'title').color).toBeUndefined() // Named colors still render from original CSS.
  })

  it('keeps text and formatting in one ordered undo history', () => {
    const initial: EditorChanges = { source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: [] }
    const equal = (a: EditorChanges, b: EditorChanges) => JSON.stringify(a) === JSON.stringify(b)
    let history = createHistory(initial)
    history = recordChange(history, { ...history.present, texts: setEdit(deck, history.present.texts, 'title', 'Updated') }, '文字を編集', equal)
    history = recordChange(history, { ...history.present, formats: setFormat(deck, history.present.formats, 'title', 'fontWeight', 'bold') }, '書式を変更', equal)
    expect(serializeDeck(deck, history.present.texts, history.present.formats)).toContain('>Updated</h1>')
    expect(undo(history).present).toEqual({ source, texts: { title: 'Updated' }, formats: {}, images: {}, links: {}, geometry: {}, comments: [] })
    expect(redo(undo(history)).present.formats.title.fontWeight).toBe('bold')
  })
})
