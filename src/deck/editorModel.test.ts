import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { getText, isDirty, serializeDeck, setEdit } from './editorModel'

const source = `<!doctype html><html><head><style>.x{color:red}</style></head><body><main data-slide-deck><section data-slide="s1"><h1 data-editable="title">Original</h1><span class="x">Keep</span></section></main></body></html>`

function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(', '))
  return result.deck
}

describe('editorModel', () => {
  it('tracks changes and clears dirty state when restored', () => {
    const parsed = deck()
    const changed = setEdit(parsed, {}, 'title', 'Updated')
    expect(isDirty(changed)).toBe(true)
    expect(isDirty(setEdit(parsed, changed, 'title', 'Original'))).toBe(false)
  })

  it('writes text while preserving styling and non-editable elements', () => {
    const parsed = deck()
    const html = serializeDeck(parsed, { title: '<New & safe>' })
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('&lt;New &amp; safe&gt;')
    expect(html).toContain('.x{color:red}')
    expect(html).toContain('>Keep</span>')
    const reloaded = parseDeck(html)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(reloaded.deck.slides[0].editables[0].text).toBe('<New & safe>')
  })

  it('keeps entered line breaks visible after export and reload', () => {
    const html = serializeDeck(deck(), { title: 'First\nSecond' })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
    expect(title.textContent).toBe('First\nSecond')
    expect(title.style.whiteSpace).toBe('pre-wrap')
    const reloaded = parseDeck(html)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(reloaded.deck.slides[0].editables[0].text).toBe('First\nSecond')
  })

  it.each(['__proto__', 'toString'])('handles a text ID matching %s', (id) => {
    const result = parseDeck(source.replace('data-editable="title"', `data-editable="${id}"`))
    if (!result.ok) throw new Error(result.errors.join(', '))
    expect(getText(result.deck, {}, id)).toBe('Original')
    const edits = setEdit(result.deck, {}, id, 'Changed')
    expect(isDirty(edits)).toBe(true)
    expect(getText(result.deck, edits, id)).toBe('Changed')
    expect(serializeDeck(result.deck, edits)).toContain(`data-editable="${id}">Changed`)
  })
})
