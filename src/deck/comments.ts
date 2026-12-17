import type { Deck, SlideComment } from './types'

export type CommentTarget = Pick<SlideComment, 'slideId' | 'kind' | 'targetId'>
const metadataName = 'slide-editor-comments'

export function validCommentTarget(deck: Deck, target: CommentTarget): boolean {
  const slide = deck.slides.find((item) => item.id === target.slideId)
  if (!slide) return false
  if (target.kind === 'slide') return target.targetId === undefined
  if (typeof target.targetId !== 'string') return false
  const list = target.kind === 'text' ? slide.editables : target.kind === 'image' ? slide.images : target.kind === 'element' ? slide.elements : []
  return list.some((item) => item.id === target.targetId)
}

export function validComments(deck: Deck, value: unknown): value is SlideComment[] {
  if (!Array.isArray(value)) return false
  const seen = new Set<string>()
  return value.every((item) => item && typeof item === 'object' &&
    Object.keys(item).every((key) => ['slideId', 'kind', 'targetId', 'text', 'replies', 'resolved'].includes(key)) &&
    typeof item.slideId === 'string' && typeof item.text === 'string' && (item.text.trim() !== '' || Array.isArray(item.replies) && item.replies.length > 0) &&
    (item.replies === undefined || Array.isArray(item.replies) && item.replies.every((reply: unknown) =>
      typeof reply === 'string' ? reply.trim() !== '' :
        !!reply && typeof reply === 'object' && Object.keys(reply).every((key) => ['author', 'text'].includes(key)) &&
        ((reply as { author?: unknown }).author === 'user' || (reply as { author?: unknown }).author === 'ai') &&
        typeof (reply as { text?: unknown }).text === 'string' && (reply as { text: string }).text.trim() !== '')) &&
    (item.resolved === undefined || typeof item.resolved === 'boolean') &&
    validCommentTarget(deck, item) && (() => {
      const key = JSON.stringify([item.slideId, item.kind, item.targetId])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })())
}

export function readComments(doc: Document, deck: Deck): SlideComment[] {
  const nodes = doc.querySelectorAll(`meta[name="${metadataName}"]`)
  if (!nodes.length) return []
  if (nodes.length !== 1 || nodes[0].parentElement !== doc.head) throw new Error('コメントの保存形式が無効です。')
  let value: unknown
  try { value = JSON.parse(nodes[0].getAttribute('content') ?? '') } catch { throw new Error('コメントのJSONが無効です。') }
  if (!validComments(deck, value)) throw new Error('コメントの対象または内容が無効です。')
  return value
}

export function writeComments(doc: Document, comments: SlideComment[]): void {
  doc.querySelectorAll(`meta[name="${metadataName}"]`).forEach((item) => item.remove())
  if (!comments.length) return
  const meta = doc.createElement('meta')
  meta.setAttribute('name', metadataName)
  meta.setAttribute('content', JSON.stringify(comments))
  doc.head.append(meta)
}

export function setComment(deck: Deck, comments: SlideComment[], target: CommentTarget, text: string): SlideComment[] {
  if (!validCommentTarget(deck, target)) throw new Error('コメント対象が見つかりません。')
  const index = comments.findIndex((item) => item.slideId === target.slideId && item.kind === target.kind && item.targetId === target.targetId)
  if (!text.trim()) {
    if (index < 0) return comments
    if (!comments[index].replies?.length) return comments.filter((_, position) => position !== index)
  }
  if (index < 0) return [...comments, { ...target, text }]
  if (comments[index].text === text) return comments
  return comments.map((item, position) => position === index ? { ...item, text } : item)
}

export function removeComment(comments: SlideComment[], target: CommentTarget): SlideComment[] {
  return comments.filter((item) => item.slideId !== target.slideId || item.kind !== target.kind || item.targetId !== target.targetId)
}

export function addCommentReply(deck: Deck, comments: SlideComment[], target: CommentTarget, reply: string): SlideComment[]
export function addCommentReply(deck: Deck, comments: SlideComment[], target: CommentTarget, author: 'user' | 'ai', reply: string): SlideComment[]
export function addCommentReply(deck: Deck, comments: SlideComment[], target: CommentTarget, authorOrReply: string, text?: string): SlideComment[] {
  const reply = text ?? authorOrReply
  if (!reply.trim()) throw new Error('返信を入力してください。')
  if (!validCommentTarget(deck, target)) throw new Error('コメント対象が見つかりません。')
  const index = comments.findIndex((item) => item.slideId === target.slideId && item.kind === target.kind && item.targetId === target.targetId)
  if (index < 0 || comments[index].resolved) throw new Error('返信先のコメントが見つかりません。')
  const entry = text === undefined ? reply.trim() : { author: authorOrReply as 'user' | 'ai', text: reply.trim() }
  return comments.map((item, position) => position === index ? { ...item, replies: [...(item.replies ?? []), entry] } : item)
}

export function setCommentResolved(deck: Deck, comments: SlideComment[], target: CommentTarget, resolved: boolean): SlideComment[] {
  if (!validCommentTarget(deck, target)) throw new Error('コメント対象が見つかりません。')
  const index = comments.findIndex((item) => item.slideId === target.slideId && item.kind === target.kind && item.targetId === target.targetId)
  if (index < 0) throw new Error('コメントが見つかりません。')
  if (Boolean(comments[index].resolved) === resolved) return comments
  return comments.map((item, position) => position === index ? { ...item, resolved } : item)
}

export function aiCommentPrompt(deck: Deck, comments: SlideComment[]): string {
  if (!validComments(deck, comments)) throw new Error('コメントの対象が無効です。')
  const attribute = { slide: 'data-slide', text: 'data-editable', image: 'data-editable-image', element: 'data-element-id' }
  const lines = comments.filter((item) => !item.resolved).map((item, index) => {
    const selector = item.kind === 'slide' ? '' : ` [${attribute[item.kind]}=${JSON.stringify(item.targetId)}]`
    const replies = item.replies?.map((reply) => typeof reply === 'string' ? `    自分: ${reply}` : `    ${reply.author === 'ai' ? 'AI' : '自分'}: ${reply.text}`).join('\n')
    return `${index + 1}. [data-slide=${JSON.stringify(item.slideId)}]${selector}: ${item.text}${replies ? `\n${replies}` : ''}`
  })
  return `添付するHTMLスライドを、次のコメントに従って修正してください。対象IDを確認し、指定した箇所以外の内容・レイアウト・IDは維持してください。修正済みの単一HTMLファイル全体を返してください。\n\n${lines.join('\n')}\n\nHTML本文は別途添付します。`
}
