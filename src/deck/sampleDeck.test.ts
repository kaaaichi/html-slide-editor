import { describe, expect, it } from 'vitest'
import sampleDeck from '../../examples/sample-deck.html?raw'
import { parseDeck } from './parseDeck'
import { renderSlideDocument } from './renderDeck'
import { serializeDeck } from './editorModel'

describe('sample deck round trip', () => {
  it('loads, edits, renders a selected slide, and reloads', () => {
    const parsed = parseDeck(sampleDeck)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.deck.slides).toHaveLength(3)
    const edits = { 'cover-title': '編集後のタイトル' }
    const preview = new DOMParser().parseFromString(renderSlideDocument(parsed.deck, edits, 'cover'), 'text/html')
    expect(preview.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toContain("script-src 'none'")
    expect(preview.querySelector('[data-slide="challenge"]')?.getAttribute('style')).toContain('display: none')
    expect(preview.querySelector('[data-editable="cover-title"]')?.textContent).toBe('編集後のタイトル')
    const exported = serializeDeck(parsed.deck, edits)
    const reloaded = parseDeck(exported)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(reloaded.deck.slides[0].editables.find((item) => item.id === 'cover-title')?.text).toBe('編集後のタイトル')
  })
})
