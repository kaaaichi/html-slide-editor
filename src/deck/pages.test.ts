import { describe, expect, it } from 'vitest'
import { createHistory, recordChange, redo, undo } from './history'
import { parseDeck } from './parseDeck'
import { addPage, duplicatePage, movePage, removePage } from './pages'
import { serializeDeck } from './editorModel'

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg=='
const replacement = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const source = `<!doctype html><html><body><main data-slide-deck><section data-slide="one"><h1 data-editable="title">First</h1><img data-editable-image="hero" src="${image}" style="width:2px;height:2px"></section><section data-slide="two"><p data-editable="body">Second</p></section><section data-slide="one-copy"><p data-editable="title-copy">Existing</p><img data-editable-image="hero-copy" src="${image}" style="width:2px;height:2px"></section></main></body></html>`

function deck(html = source) {
  const result = parseDeck(html)
  if (!result.ok) throw new Error(result.errors.join(', '))
  return result.deck
}

describe('page operations', () => {
  it('adds a blank editable slide after the target with a unique ID and round trips through HTML', () => {
    const first = addPage(deck(), 'one')
    const second = addPage(first, 'one')
    expect(second.slides.map((slide) => slide.id)).toEqual(['one', 'slide-2', 'slide-1', 'two', 'one-copy'])
    const blank = second.slides[1]
    expect(blank.editables).toEqual([])
    expect(blank.images).toEqual([])
    const doc = new DOMParser().parseFromString(serializeDeck(second, {}), 'text/html')
    const element = doc.querySelector(`[data-slide="${blank.id}"]`) as HTMLElement
    expect(element.style.width).toBe('1280px')
    expect(element.style.height).toBe('720px')
    expect(element.style.background).toBe('rgb(255, 255, 255)')
    expect(element.querySelector(':scope > [data-editable-layer]')).not.toBeNull()
    expect(deck(serializeDeck(second, {})).slides).toEqual(second.slides)
  })
  it('moves pages in document order and survives export and reload', () => {
    const moved = movePage(deck(), 'one', 1)
    expect(moved.slides.map((slide) => slide.id)).toEqual(['two', 'one', 'one-copy'])
    expect(deck(serializeDeck(moved, {})).slides.map((slide) => slide.id)).toEqual(['two', 'one', 'one-copy'])
  })

  it('duplicates edited text and images with document-wide unique IDs', () => {
    const edited = deck(serializeDeck(deck(), { title: 'Updated' }, {}, { hero: replacement }))
    const duplicated = duplicatePage(edited, 'one')
    expect(duplicated.slides.map((slide) => slide.id)).toEqual(['one', 'one-copy-2', 'two', 'one-copy'])
    expect(duplicated.slides[1].editables[0]).toMatchObject({ id: 'title-copy-2', text: 'Updated' })
    expect(duplicated.slides[1].images[0].id).toBe('hero-copy-2')
    expect(duplicated.slides[1].images[0].src).toBe(replacement)
    expect(deck(serializeDeck(duplicated, {})).slides).toEqual(duplicated.slides)
  })

  it('keeps attribute-selector styling through repeated duplication without changing CSS values or comments', () => {
    const css = `/* [data-slide="one"] must stay a comment */
      [data-slide="one"] [data-editable="title"], [data-editable-image='hero'] { color: red; --label: "[data-slide=one]"; }
      @media screen { [data-slide="one"] > [data-editable-image="hero"] { object-fit: cover !important; } }`
    const styled = deck(source.replace('<body>', `<head><style>${css}</style></head><body>`))
    const first = duplicatePage(styled, 'one')
    const second = duplicatePage(first, 'one-copy-2')
    const doc = new DOMParser().parseFromString(second.source, 'text/html')
    const styles = doc.querySelector('style')?.textContent ?? ''
    expect(styles).toContain('/* [data-slide="one"] must stay a comment */')
    expect(styles).toContain('--label: "[data-slide=one]";')
    expect(styles).toContain('[data-slide="one-copy-2"] [data-editable="title-copy-2"]')
    expect(styles).toContain('[data-slide="one-copy-2-copy"] [data-editable="title-copy-2-copy"]')
    expect(styles).toContain('[data-editable-image=\'hero-copy-2-copy\']')
    expect(styles).toContain('@media screen {')
    expect(styles).toContain('[data-slide="one-copy-2-copy"] > [data-editable-image="hero-copy-2-copy"]')
    const stylesheet = document.head.appendChild(doc.querySelector('style')!.cloneNode(true) as HTMLStyleElement)
    const slides = document.body.appendChild(doc.querySelector('main')!.cloneNode(true) as HTMLElement)
    try {
      const copiedTitle = slides.querySelector('[data-slide="one-copy-2-copy"] [data-editable="title-copy-2-copy"]') as HTMLElement
      expect(getComputedStyle(copiedTitle).color).toBe('rgb(255, 0, 0)')
    } finally {
      stylesheet.remove()
      slides.remove()
    }
    const charset = duplicatePage(deck(source.replace('<body>', '<head><style>@charset "UTF-8"; [data-slide="one"]{color:red}</style></head><body>')), 'one')
    expect(charset.source).toContain('@charset "UTF-8"; [data-slide="one"], [data-slide="one-copy-2"]{color:red}')
    expect(deck(second.source).slides).toHaveLength(5)
  })

  it('deletes a page but keeps the last page', () => {
    expect(removePage(deck(), 'two').slides.map((slide) => slide.id)).toEqual(['one', 'one-copy'])
    expect(() => removePage(deck('<main data-slide-deck><section data-slide="only"></section></main>'), 'only')).toThrow()
  })

  it('shares ordered undo and redo with content edits', () => {
    const initial = { source, texts: {}, formats: {}, images: {} }
    let history = createHistory(initial)
    history = recordChange(history, { ...initial, texts: { title: 'Updated' } }, '文字', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    const current = deck(serializeDeck(deck(history.present.source), history.present.texts))
    history = recordChange(history, { source: duplicatePage(current, 'one').source, texts: {}, formats: {}, images: {} }, '複製', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(deck(history.present.source).slides[1].editables[0].text).toBe('Updated')
    expect(undo(history).present.texts).toEqual({ title: 'Updated' })
    expect(undo(undo(history)).present).toEqual(initial)
    expect(deck(redo(undo(history)).present.source).slides).toHaveLength(4)
  })
})
