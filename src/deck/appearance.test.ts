import { describe, expect, it } from 'vitest'
import { addShape, setShape, setSlideBackground } from './appearance'
import { setGeometry } from './geometry'
import { serializeDeck } from './editorModel'
import { parseDeck } from './parseDeck'
import { duplicatePage } from './pages'
import { setLink } from './links'
import { setComment } from './comments'
import { createHistory, recordChange, undo, redo } from './history'

const source = '<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><h1 data-editable="title">Hello</h1></section></main></body></html>'
function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('slide appearance', () => {
  it('adds editable shapes to the R06 layer and retains colors, line, background and geometry through export', () => {
    const rectangle = addShape(deck(), 'one', 'rectangle')
    const ellipse = addShape(rectangle.deck, 'one', 'ellipse')
    const line = addShape(ellipse.deck, 'one', 'line')
    expect([rectangle.id, ellipse.id, line.id]).toEqual(['shape-1', 'shape-2', 'shape-3'])
    let updated = setShape(line.deck, rectangle.id, { kind: 'rectangle', fill: '#aabbcc', stroke: '#112233', strokeWidth: 5 })
    updated = setSlideBackground(updated, 'one', '#abcdef')
    const geometry = setGeometry(updated, {}, `element:${line.id}`, { x: 10, y: 20, width: 500, height: 40 })
    const html = serializeDeck(updated, {}, {}, {}, updated.comments, {}, geometry)
    const parsed = parseDeck(html)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.deck.slides[0].background).toBe('#abcdef')
    expect(parsed.deck.slides[0].elements.map((item) => item.shape?.kind)).toEqual(['rectangle', 'ellipse', 'line'])
    expect(parsed.deck.slides[0].elements[0].shape).toEqual({ kind: 'rectangle', fill: '#aabbcc', stroke: '#112233', strokeWidth: 5 })
    expect(parsed.deck.slides[0].layouts['element:shape-3']).toEqual({ x: 10, y: 20, width: 500, height: 40 })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector<HTMLElement>('[data-slide]')?.style.backgroundColor).toBe('rgb(171, 205, 239)')
    expect(doc.querySelector<HTMLElement>('[data-element-id="shape-3"]')?.style.getPropertyValue('clip-path')).toContain('polygon(')
  })

  it('keeps a linked and commented shape when its page is duplicated', () => {
    const added = addShape(deck(), 'one', 'rectangle')
    const comments = setComment(added.deck, [], { slideId: 'one', kind: 'element', targetId: added.id }, '色を調整')
    const links = setLink(added.deck, {}, 'element', added.id, 'https://example.com')
    const current = parseDeck(serializeDeck(added.deck, {}, {}, {}, comments, links))
    if (!current.ok) throw new Error(current.errors.join(' / '))
    const copy = duplicatePage(current.deck, 'one')
    expect(copy.slides[1].elements[0].shape?.kind).toBe('rectangle')
    expect(copy.slides[1].layouts['element:shape-1-copy']).toEqual(copy.slides[0].layouts['element:shape-1'])
    expect(copy.comments).toContainEqual({ slideId: 'one-copy', kind: 'element', targetId: 'shape-1-copy', text: '色を調整' })
    expect(copy.source).toContain('href="https://example.com"')
  })

  it('rejects malformed appearance attributes and records a source change in history', () => {
    const original = deck()
    const added = addShape(original, 'one', 'line')
    expect(parseDeck(added.deck.source.replace('data-shape-stroke-width="4"', 'data-shape-stroke-width="0"')).ok).toBe(false)
    expect(parseDeck(added.deck.source.replace('data-shape-fill="#d2e3fc"', 'data-shape-fill="red;url(x)"')).ok).toBe(false)
    expect(parseDeck(added.deck.source.replace('data-shape="line"', 'data-shape="triangle"')).ok).toBe(false)
    expect(parseDeck(added.deck.source.replace('data-slide="one"', 'data-slide="one" data-slide-background="red"')).ok).toBe(false)
    const history = recordChange(createHistory(source), added.deck.source, '図形を追加', (a, b) => a === b)
    expect(undo(history).present).toBe(source)
    expect(redo(undo(history)).present).toBe(added.deck.source)
  })
})
