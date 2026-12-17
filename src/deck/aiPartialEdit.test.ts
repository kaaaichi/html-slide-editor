import { describe, expect, it } from 'vitest'
import { createPartialRequest, currentPartialValue, parsePartialProposal } from './aiPartialEdit'
import { parseDeck } from './parseDeck'
import { serializeDeck, setEdit } from './editorModel'
import { setImage } from './images'
import { setShape } from './appearance'
import { setFormat, sourceFormat } from './formatting'
import { createHistory, recordChange, undo } from './history'
import { validateOutput } from './directSave'
import type { EditorChanges, ShapeAppearance } from './types'

const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg=='
const source = `<!doctype html><html><head><script>window.deckCounter = (window.deckCounter || 0) + 1</script></head><body><main data-slide-deck><section data-slide="s" style="width:1280px;height:720px"><h1 data-editable="t">Original</h1><img data-editable-image="i" src="${gif}" alt="hero" style="width:100px;height:100px"><div data-editable-layer><div data-element-id="shape" data-shape="rectangle" data-shape-fill="#ffffff" data-shape-stroke="#000000" data-shape-stroke-width="1" data-layout-x="10" data-layout-y="20" data-layout-width="100" data-layout-height="80"></div></div></section></main></body></html>`
const staticSource = source.replace('<script>window.deckCounter = (window.deckCounter || 0) + 1</script>', '')
const parsed = parseDeck(staticSource)
if (!parsed.ok) throw new Error(parsed.errors.join(' / '))
const deck = parsed.deck
const changes: EditorChanges = { source: deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: [] }

describe('AI partial edit exchange', () => {
  it('names the exact text ID, current content and related comment; rejects another ID and wrong type', () => {
    const target = { slideId: 's', kind: 'text' as const, targetId: 't', field: 'text' as const }
    const request = createPartialRequest(deck, changes, target, '短くする', [{ slideId: 's', kind: 'text', targetId: 't', text: '明確に' }])
    expect(request.prompt).toContain('[data-editable="t"]')
    expect(request.prompt).toContain('現在値: Original')
    expect(request.prompt).toContain('明確に')
    expect(() => parsePartialProposal(JSON.stringify({ ...target, targetId: 'other', value: 'New' }), request)).toThrow('一致しません')
    expect(() => parsePartialProposal(JSON.stringify({ ...target, value: 123 }), request)).toThrow('文字列')
    const proposal = parsePartialProposal(JSON.stringify({ ...target, value: 'New' }), request)
    const edited = { ...changes, texts: setEdit(deck, changes.texts, 't', proposal.value as string) }
    const history = recordChange(createHistory(changes), edited, '採用', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(history).present.texts).toEqual({})
    const html = serializeDeck({ ...deck, source }, edited.texts)
    expect(html).toContain('window.deckCounter = (window.deckCounter || 0) + 1')
    expect(html).toContain('>New</h1>')
    expect(validateOutput(html, true).slides[0].editables[0].text).toBe('New')
  })

  it('validates image and shape proposals through existing edit models and export', () => {
    const imageTarget = { slideId: 's', kind: 'image' as const, targetId: 'i', field: 'image' as const }
    const imageRequest = createPartialRequest(deck, changes, imageTarget, '差し替える', [])
    expect(imageRequest.prompt).toContain('代替テキスト: hero')
    expect(imageRequest.prompt).not.toContain(gif)
    expect(() => parsePartialProposal(JSON.stringify({ ...imageTarget, value: 'https://example.com/a.png' }), imageRequest)).toThrow('データURI')
    const imageProposal = parsePartialProposal(JSON.stringify({ ...imageTarget, value: png }), imageRequest)
    const images = setImage(deck, {}, 'i', imageProposal.value as string)
    const imageHtml = serializeDeck(deck, {}, {}, images)
    expect(parseDeck(imageHtml).ok).toBe(true)
    expect(imageHtml).toContain(png)

    const shapeTarget = { slideId: 's', kind: 'element' as const, targetId: 'shape', field: 'shape' as const }
    const shapeRequest = createPartialRequest(deck, changes, shapeTarget, '青くする', [])
    expect(currentPartialValue(deck, changes, shapeTarget)).toContain('#ffffff')
    const value: ShapeAppearance = { kind: 'ellipse', fill: '#123456', stroke: '#000000', strokeWidth: 2 }
    expect(() => parsePartialProposal(JSON.stringify({ ...shapeTarget, value: { ...value, fill: 'red' } }), shapeRequest)).toThrow('無効')
    expect(() => parsePartialProposal(JSON.stringify({ ...shapeTarget, value: { ...value, strokeWidth: '2' } }), shapeRequest)).toThrow('無効')
    const shapeProposal = parsePartialProposal(JSON.stringify({ ...shapeTarget, value }), shapeRequest)
    const updated = setShape(deck, 'shape', shapeProposal.value as typeof value)
    expect(parseDeck(serializeDeck(updated, {})).ok).toBe(true)
    expect(updated.slides[0].elements[0].shape).toEqual(value)
  })

  it('accepts only supported text formatting and persists it on reload', () => {
    const target = { slideId: 's', kind: 'text' as const, targetId: 't', field: 'format' as const }
    const request = createPartialRequest(deck, changes, target, '青くする', [])
    expect(() => parsePartialProposal(JSON.stringify({ ...target, value: { color: 'red' } }), request)).toThrow('無効')
    const proposal = parsePartialProposal(JSON.stringify({ ...target, value: { color: '#123456' } }), request)
    const formats = setFormat(deck, {}, 't', 'color', (proposal.value as { color: string }).color)
    const reloaded = parseDeck(serializeDeck(deck, {}, formats))
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(sourceFormat(reloaded.deck, 't').color).toBe('#123456')
  })
})
