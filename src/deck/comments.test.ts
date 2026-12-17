import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { duplicatePage, removePage } from './pages'
import { addCommentReply, aiCommentPrompt, removeComment, setComment, setCommentResolved } from './comments'
import { createHistory, recordChange, undo } from './history'

const source = '<!doctype html><html><body><main data-slide-deck><section data-slide="one"><h1 data-editable="title">Hello</h1><div data-element-id="shape">Box</div><img data-element-id="photo" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></section><section data-slide="two"></section></main></body></html>'
function deck(html = source) {
  const result = parseDeck(html)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('comments', () => {
  it('persists slide, text and nontext comments through export and reload', () => {
    const initial = deck()
    const comments = [
      { slideId: 'one', kind: 'slide' as const, text: '全体を明るく' },
      { slideId: 'one', kind: 'text' as const, targetId: 'title', text: '短く' },
      { slideId: 'one', kind: 'element' as const, targetId: 'photo', text: '写真を変更' },
    ]
    const reloaded = deck(serializeDeck(initial, {}, {}, {}, comments))
    expect(reloaded.comments).toEqual(comments)
    expect(reloaded.slides[0].elements.map((item) => item.id)).toEqual(['shape', 'photo'])
    expect(reloaded.source).not.toContain('全体を明るく</section>')
  })

  it('persists user and AI replies, and rejects malformed replies', () => {
    const initial = deck()
    const target = { slideId: 'one', kind: 'text' as const, targetId: 'title' }
    const first = setComment(initial, [], target, '見出しを短く')
    const withUser = addCommentReply(initial, first, target, 'user', '候補をお願いします')
    const withAi = addCommentReply(initial, withUser, target, 'ai', '「概要」はどうでしょうか')
    expect(deck(serializeDeck(initial, {}, {}, {}, withAi)).comments).toEqual(withAi)
    expect(aiCommentPrompt(initial, withAi)).toContain('AI: 「概要」はどうでしょうか')
    expect(setComment(initial, withAi, target, '見出しを調整')).toEqual([{ ...withAi[0], text: '見出しを調整' }])
    expect(() => addCommentReply(initial, first, target, 'user', ' ')).toThrow()
    const malformed = serializeDeck(initial, {}, {}, {}, withAi).replace('&quot;author&quot;:&quot;ai&quot;', '&quot;author&quot;:&quot;system&quot;')
    expect(parseDeck(malformed).ok).toBe(false)
  })

  it('archives and reopens a discussion without deleting its replies', () => {
    const initial = deck()
    const target = { slideId: 'one', kind: 'slide' as const }
    const commented = addCommentReply(initial, setComment(initial, [], target, 'AIに依頼'), target, 'ai', '回答です')
    const archived = setCommentResolved(initial, commented, target, true)
    expect(deck(serializeDeck(initial, {}, {}, {}, archived)).comments).toEqual(archived)
    expect(aiCommentPrompt(initial, archived)).not.toContain('AIに依頼')
    expect(() => addCommentReply(initial, archived, target, 'user', '追加の質問')).toThrow()
    expect(setCommentResolved(initial, archived, target, false)[0].replies).toEqual(commented[0].replies)
  })

  it('rejects malformed metadata and duplicate generic IDs', () => {
    expect(parseDeck(source.replace('data-element-id="photo"', 'data-element-id="shape"')).ok).toBe(false)
    expect(parseDeck(source.replace('<body>', '<head><meta name="slide-editor-comments" content="broken"></head><body>')).ok).toBe(false)
    const annotated = serializeDeck(deck(), {}, {}, {}, [{ slideId: 'one', kind: 'element', targetId: 'shape', text: 'Keep' }])
    expect(parseDeck(annotated.replace('data-element-id="shape"', 'data-element-id="new-shape"')).ok).toBe(false)
  })

  it('updates and removes comments as history entries', () => {
    const initial = deck()
    const first = setComment(initial, [], { slideId: 'one', kind: 'slide' }, 'First')
    const second = setComment(initial, first, { slideId: 'one', kind: 'slide' }, 'Second')
    expect(second).toHaveLength(1)
    expect(setComment(initial, second, { slideId: 'one', kind: 'slide' }, '')).toEqual([])
    const state = recordChange(createHistory(first), second, 'コメントを編集', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(state).present).toEqual(first)
  })

  it('copies comments to remapped targets and drops removed page comments', () => {
    const initial = deck(serializeDeck(deck(), {}, {}, {}, [
      { slideId: 'one', kind: 'slide', text: 'overview' },
      { slideId: 'one', kind: 'element', targetId: 'shape', text: 'shape note' },
    ]))
    const copied = duplicatePage(initial, 'one')
    expect(copied.comments).toContainEqual({ slideId: 'one-copy', kind: 'slide', text: 'overview' })
    expect(copied.comments).toContainEqual({ slideId: 'one-copy', kind: 'element', targetId: 'shape-copy', text: 'shape note' })
    expect(removePage(copied, 'one').comments).toEqual(copied.comments.filter((item) => item.slideId !== 'one'))
  })

  it('retains element selectors and inert comment text on duplication', () => {
    const styled = deck(source.replace('<body>', '<head><style>[data-element-id="shape"]{color:red}</style></head><body>'))
    const annotated = deck(serializeDeck(styled, {}, {}, {}, [{ slideId: 'one', kind: 'element', targetId: 'shape', text: 'javascript: は文字列として確認' }]))
    const copy = duplicatePage(annotated, 'one')
    expect(copy.source).toContain('[data-element-id="shape-copy"]')
    expect(copy.comments[1].text).toBe('javascript: は文字列として確認')
  })

  it('names the exact target in an AI request', () => {
    expect(aiCommentPrompt(deck(), [{ slideId: 'one', kind: 'element', targetId: 'shape', text: '青く' }])).toContain('data-element-id="shape"')
    expect(aiCommentPrompt(deck(), [{ slideId: 'one', kind: 'element', targetId: 'shape', text: '青く' }])).toContain('青く')
  })

  it('uses a descendant selector for an element inside an editable layer', () => {
    const nested = deck(source.replace('<div data-element-id="shape">Box</div>', '<div data-editable-layer><div data-element-id="shape" data-layout-x="10" data-layout-y="10" data-layout-width="100" data-layout-height="100">Box</div></div>'))
    const prompt = aiCommentPrompt(nested, [{ slideId: 'one', kind: 'element', targetId: 'shape', text: '青く' }])
    expect(prompt).toContain('[data-slide="one"] [data-element-id="shape"]')
  })

  it('keeps replies and resolution in HTML, history, duplication and deletion', () => {
    const initial = deck()
    const target = { slideId: 'one', kind: 'element' as const, targetId: 'shape' }
    const first = setComment(initial, [], target, '色を直す')
    const replied = addCommentReply(initial, first, target, '青でお願いします')
    const resolved = setCommentResolved(initial, replied, target, true)
    const state = recordChange(createHistory(replied), resolved, '解決', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(state).present).toEqual(replied)
    const reloaded = deck(serializeDeck(initial, {}, {}, {}, resolved))
    expect(reloaded.comments).toEqual(resolved)
    expect(aiCommentPrompt(reloaded, reloaded.comments)).not.toContain('色を直す')
    const copied = duplicatePage(reloaded, 'one')
    expect(copied.comments).toContainEqual({ ...resolved[0], slideId: 'one-copy', targetId: 'shape-copy' })
    expect(removePage(copied, 'one').comments).toHaveLength(1)
  })

  it('rejects malformed replies and records a reply without changing the root comment', () => {
    const initial = deck()
    const target = { slideId: 'one', kind: 'slide' as const }
    const first = setComment(initial, [], target, '確認')
    expect(addCommentReply(initial, first, target, ' 返答 ')).toEqual([{ ...first[0], replies: ['返答'] }])
    expect(() => addCommentReply(initial, first, target, ' ')).toThrow()
    const malformed = source.replace('<body>', `<head><meta name="slide-editor-comments" content='${JSON.stringify([{ ...first[0], replies: [''] }])}'></head><body>`)
    expect(parseDeck(malformed).ok).toBe(false)
  })

  it('preserves replies while replacing the root text and deletes only on explicit removal', () => {
    const initial = deck()
    const target = { slideId: 'one', kind: 'slide' as const }
    const replied = addCommentReply(initial, setComment(initial, [], target, '旧本文'), target, '保持する返信')
    const cleared = setComment(initial, replied, target, '')
    expect(cleared[0].replies).toEqual(['保持する返信'])
    expect(deck(serializeDeck(initial, {}, {}, {}, cleared)).comments).toEqual(cleared)
    expect(setComment(initial, cleared, target, '新本文')[0]).toMatchObject({ text: '新本文', replies: ['保持する返信'] })
    expect(removeComment(cleared, target)).toEqual([])
  })
})
