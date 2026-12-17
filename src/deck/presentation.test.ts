import { describe, expect, it } from 'vitest'
import { createHistory, recordChange, redo, undo } from './history'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { setSlidePresentation } from './presentation'
import { readRecovery, writeRecovery } from './recovery'
import { preparePlayback } from './playback'

const source = '<!doctype html><html><head><title>Demo</title></head><body><main data-slide-deck><section data-slide="one">One</section><section data-slide="two">Two</section></main></body></html>'

function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('L1 presentation metadata', () => {
  it('saves notes and fade in static HTML, history and recovery', () => {
    const note = '話す内容\n<script>alert(1)</script> と javascript: の説明'
    const original = deck()
    const edited = setSlidePresentation(setSlidePresentation(original, 'two', 'notes', note), 'two', 'transition', 'fade')
    const html = serializeDeck(edited, {})
    const reopened = parseDeck(html)
    expect(reopened.ok).toBe(true)
    if (!reopened.ok) return
    expect(reopened.deck.slides[1]).toMatchObject({ notes: note, transition: 'fade' })
    expect(reopened.deck.slides[0].notes).toBeUndefined()
    expect(new DOMParser().parseFromString(html, 'text/html').querySelectorAll('script')).toHaveLength(0)
    const history = recordChange(createHistory(original.source), html, '発表者ノートを編集', (a, b) => a === b)
    expect(undo(history).present).toBe(original.source)
    expect(redo(undo(history)).present).toBe(html)
    const data = new Map<string, string>()
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) }, removeItem: (key: string) => { data.delete(key) } }
    writeRecovery(storage, { fileName: 'demo.html', source: html, edits: {}, savedAt: 1 })
    expect(readRecovery(storage)?.source).toBe(html)
    const playback = preparePlayback(html)
    expect(playback.slides[1].document).toContain('data-slide-transition="fade"')
  })

  it('rejects invalid metadata and keeps it on slide elements only', () => {
    const original = deck()
    expect(() => setSlidePresentation(original, 'two', 'transition', 'javascript:alert(1)')).toThrow()
    expect(() => setSlidePresentation(original, 'two', 'notes', 'x'.repeat(5001))).toThrow()
    expect(parseDeck(source.replace('data-slide="two"', 'data-slide="two" data-slide-transition="evil"')).ok).toBe(false)
    expect(parseDeck(source.replace('<main data-slide-deck>', '<main data-slide-deck data-slide-notes="outside">')).ok).toBe(false)
  })
})
