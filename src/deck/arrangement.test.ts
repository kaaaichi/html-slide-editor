import { describe, expect, it } from 'vitest'
import { arrange, snapPosition } from './arrangement'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { createHistory, recordChange, undo, redo } from './history'
import { addCommentReply, setComment } from './comments'

const source = `<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer>
<div data-editable="a" data-layout-x="10" data-layout-y="20" data-layout-width="100" data-layout-height="50">A</div>
<img data-editable-image="b" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=" alt="B" data-layout-x="210" data-layout-y="50" data-layout-width="100" data-layout-height="50">
<div data-element-id="c" data-layout-x="410" data-layout-y="80" data-layout-width="100" data-layout-height="50">C</div>
</div></section></main></body></html>`
function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('object arrangement', () => {
  it('aligns, distributes, centers, and saves coordinates in HTML', () => {
    const first = arrange(deck(), 'one', ['text:a', 'image:b', 'element:c'], 'top').deck
    expect(first.slides[0].layouts['image:b'].y).toBe(20)
    const spaced = arrange(first, 'one', ['text:a', 'image:b', 'element:c'], 'distribute-h').deck
    expect(spaced.slides[0].layouts['image:b'].x).toBe(210)
    const centered = arrange(spaced, 'one', ['text:a'], 'page-hcenter').deck
    const reloaded = parseDeck(serializeDeck(centered, {}, {}, {}, centered.comments))
    expect(reloaded.ok && reloaded.deck.slides[0].layouts['text:a'].x).toBe(590)
  })

  it('reorders selected objects and duplicates IDs and comments safely', () => {
    const original = deck()
    const comments = setComment(original, [], { slideId: 'one', kind: 'text', targetId: 'a' }, 'Review')
    const withComment = parseDeck(serializeDeck(original, {}, {}, {}, comments))
    if (!withComment.ok) throw new Error(withComment.errors.join(' / '))
    const moved = arrange(withComment.deck, 'one', ['text:a'], 'front').deck
    const html = new DOMParser().parseFromString(moved.source, 'text/html')
    expect(Array.from(html.querySelector('[data-editable-layer]')!.children).at(-1)?.getAttribute('data-editable')).toBe('a')
    const duplicated = arrange(moved, 'one', ['text:a'], 'duplicate')
    expect(duplicated.selectedKeys).toEqual(['text:a-copy'])
    expect(duplicated.deck.slides[0].layouts['text:a-copy'].x).toBe(26)
    expect(duplicated.deck.comments).toContainEqual({ slideId: 'one', kind: 'text', targetId: 'a-copy', text: 'Review' })
    const deleted = arrange(duplicated.deck, 'one', ['text:a'], 'delete').deck
    expect(deleted.slides[0].editables.map((item) => item.id)).toEqual(['a-copy'])
    expect(deleted.comments.map((item) => item.targetId)).toEqual(['a-copy'])
  })

  it('records a structural change in undo and redo history', () => {
    const original = deck()
    const next = arrange(original, 'one', ['text:a'], 'duplicate').deck
    const initial = { source: original.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: [] }
    const updated = { ...initial, source: next.source }
    const history = recordChange(createHistory(initial), updated, '複製', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(history).present.source).toBe(original.source)
    expect(redo(undo(history)).present.source).toBe(next.source)
  })

  it('copies the full thread to a duplicated element and removes only the deleted target thread', () => {
    const original = deck()
    const target = { slideId: 'one', kind: 'element' as const, targetId: 'c' }
    const thread = addCommentReply(original, setComment(original, [], target, '確認'), target, '了解')
    const withThread = parseDeck(serializeDeck(original, {}, {}, {}, thread))
    if (!withThread.ok) throw new Error(withThread.errors.join(' / '))
    const copy = arrange(withThread.deck, 'one', ['element:c'], 'duplicate').deck
    expect(copy.comments).toContainEqual({ ...thread[0], targetId: 'c-copy' })
    const removed = arrange(copy, 'one', ['element:c'], 'delete').deck
    expect(removed.comments).toEqual([{ ...thread[0], targetId: 'c-copy' }])
  })

  it('snaps to another object and the page center with guides', () => {
    expect(snapPosition({ x: 205, y: 300, width: 100, height: 50 }, [{ x: 100, y: 100, width: 100, height: 50 }])).toMatchObject({ geometry: { x: 200 }, guides: { x: 200 } })
    expect(snapPosition({ x: 586, y: 331, width: 100, height: 50 }, [])).toMatchObject({ geometry: { x: 590, y: 335 }, guides: { x: 640, y: 360 } })
  })
})
