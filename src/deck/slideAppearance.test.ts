import { describe, expect, it } from 'vitest'
import { setSlideBackground, setSlideBackgroundImage } from './appearance'
import { serializeDeck } from './editorModel'
import { createHistory, recordChange, redo, undo } from './history'
import { parseDeck } from './parseDeck'
import { readRecovery, writeRecovery } from './recovery'
import { canApplySlideLayout, setSlideLayout } from './slideLayout'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII='
const source = '<!doctype html><html><head><style>.authored{color:purple}</style></head><body><main data-slide-deck><section data-slide="blank" style="width:1280px;height:720px;background:#eeeeee"><div data-editable-layer></div></section><section data-slide="authored" class="authored" style="width:1280px;height:720px"><h1 data-editable="original">Original</h1></section></main></body></html>'
function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('X4 background and layout', () => {
  it('stores a checked image background in HTML and restores the authored style when removed', () => {
    const original = deck()
    const changed = setSlideBackgroundImage(original, 'blank', png)
    const html = serializeDeck(changed, {})
    const reopened = parseDeck(html)
    expect(reopened.ok).toBe(true)
    if (!reopened.ok) return
    expect(reopened.deck.slides[0].backgroundImage).toBe(png)
    expect(new DOMParser().parseFromString(html, 'text/html').querySelector<HTMLElement>('[data-slide="blank"]')?.style.backgroundImage).toContain(png)
    expect(reopened.deck.source).toContain('.authored{color:purple}')
    const removed = setSlideBackgroundImage(reopened.deck, 'blank', null)
    const slide = new DOMParser().parseFromString(removed.source, 'text/html').querySelector<HTMLElement>('[data-slide="blank"]')!
    expect(slide.getAttribute('style')).toBe('width:1280px;height:720px;background:#eeeeee')
    expect(slide.hasAttribute('data-slide-background-image')).toBe(false)
    const colored = setSlideBackground(reopened.deck, 'blank', '#123456')
    const restoredColor = setSlideBackgroundImage(colored, 'blank', null)
    expect(restoredColor.slides[0].background).toBe('#123456')
    expect(new DOMParser().parseFromString(restoredColor.source, 'text/html').querySelector<HTMLElement>('[data-slide="blank"]')?.style.backgroundColor).toBe('rgb(18, 52, 86)')
  })

  it('rejects external, spoofed and oversized background images', () => {
    const original = deck()
    expect(() => setSlideBackgroundImage(original, 'blank', 'https://example.com/tracker.png')).toThrow()
    expect(parseDeck(source.replace('data-slide="blank"', 'data-slide="blank" data-slide-background-image="https://example.com/a.png"')).ok).toBe(false)
    expect(parseDeck(source.replace('data-slide="blank"', 'data-slide="blank" data-slide-background-image="data:image/png;base64,AAAA"')).ok).toBe(false)
    expect(parseDeck(source.replace('data-slide="blank"', `data-slide="blank" data-slide-background-image="${png}" data-editor-background-original-style="background:url(https://example.com/a.png)"`)).ok).toBe(false)
    expect(() => setSlideBackgroundImage(original, 'blank', `data:image/png;base64,${'A'.repeat(7_000_000)}`)).toThrow()
  })

  it('applies basic layouts only to editor-owned slots and retains them through history and recovery', () => {
    const original = deck()
    expect(canApplySlideLayout(original, 'blank')).toBe(true)
    expect(canApplySlideLayout(original, 'authored')).toBe(false)
    expect(() => setSlideLayout(original, 'authored', 'title')).toThrow()
    const laidOut = setSlideLayout(original, 'blank', 'title-body')
    expect(laidOut.slides[0].layout).toBe('title-body')
    expect(laidOut.slides[0].editables).toHaveLength(2)
    const titleId = laidOut.slides[0].editables[0].id
    const html = serializeDeck(laidOut, { [titleId]: 'Saved title' })
    const reopened = parseDeck(html)
    expect(reopened.ok).toBe(true)
    if (!reopened.ok) return
    expect(reopened.deck.slides[0].editables[0].text).toBe('Saved title')
    expect(reopened.deck.source).toContain('.authored{color:purple}')
    const history = recordChange(createHistory(original.source), reopened.deck.source, 'レイアウトを変更', (a, b) => a === b)
    expect(undo(history).present).toBe(original.source)
    expect(redo(undo(history)).present).toBe(reopened.deck.source)
    const data = new Map<string, string>()
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) }, removeItem: (key: string) => { data.delete(key) } }
    writeRecovery(storage, { fileName: 'slides.html', source: reopened.deck.source, edits: {}, savedAt: 1 })
    expect(readRecovery(storage)?.source).toBe(reopened.deck.source)
    expect(() => setSlideLayout(reopened.deck, 'blank', 'blank')).toThrow('文字を含む枠')
  })
})
