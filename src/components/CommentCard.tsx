import { useEffect, useState } from 'react'
import type { CommentTarget } from '../deck/comments'
import type { SlideComment } from '../deck/types'

interface Props {
  target: CommentTarget
  comment?: SlideComment
  onSubmit: (text: string, author: 'user' | 'ai') => void
  onClose: () => void
  onCopyAi: () => void
  copyMessage: string
  onResolve: (resolved: boolean) => void
}

export default function CommentCard({ target, comment, onSubmit, onClose, onCopyAi, copyMessage, onResolve }: Props) {
  const [draft, setDraft] = useState('')
  const [author, setAuthor] = useState<'user' | 'ai'>('user')
  useEffect(() => { setDraft(''); setAuthor('user') }, [target.slideId, target.kind, target.targetId])
  const label = target.kind === 'slide' ? 'スライド全体' : `${{ text: '文字', image: '画像', element: '要素' }[target.kind]} ${target.targetId}`

  function submit() {
    if (!draft.trim()) return
    onSubmit(draft.trim(), author)
    setDraft('')
    setAuthor('user')
  }

  return <section className="comment-card" aria-label={`${label}のコメント`}>
    <div className="comment-card-header">
      <span className="comment-avatar" aria-hidden="true">自</span>
      <div><strong>{comment?.resolved ? '解決済みのコメント' : comment ? 'コメント' : '新しいコメント'}</strong><small>スライド {target.slideId} · {label}</small></div>
      <button className="comment-close" type="button" onClick={onClose} aria-label="コメント欄を閉じる">×</button>
    </div>
    {comment && <div className="comment-messages">
      <div className="comment-message"><strong>自分</strong><p>{comment.text}</p></div>
      {comment.replies?.map((reply, index) => <div className={`comment-message ${typeof reply !== 'string' && reply.author === 'ai' ? 'ai' : ''}`} key={index}>
        <strong>{typeof reply === 'string' || reply.author === 'user' ? '自分' : 'AI'}</strong><p>{typeof reply === 'string' ? reply : reply.text}</p>
      </div>)}
    </div>}
    {comment?.resolved ? <div className="comment-archive-actions"><button type="button" onClick={() => onResolve(false)}>コメントを再開</button></div> : <div className="comment-composer">
      <label htmlFor="comment-card-draft">{comment ? author === 'ai' ? 'AIの返信を貼り付け' : '返信を入力' : 'コメントを入力'}</label>
      <textarea id="comment-card-draft" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={comment ? '返信を入力' : 'コメントを追加'} />
      <div className="comment-actions">
        {comment && <button type="button" className="comment-ai-action" onClick={() => setAuthor(author === 'user' ? 'ai' : 'user')}>{author === 'user' ? 'AIの返信を貼り付け' : '自分の返信に戻る'}</button>}
        <button type="button" onClick={onClose}>キャンセル</button>
        <button className="comment-submit" type="button" disabled={!draft.trim()} onClick={submit}>{comment ? '返信' : 'コメント'}</button>
      </div>
      {comment && <button className="comment-copy-ai" type="button" onClick={onCopyAi}>AIへの修正依頼をコピー</button>}
      {copyMessage && <p className="comment-copy-status" role="status">{copyMessage}</p>}
      {comment && <button className="comment-resolve" type="button" onClick={() => onResolve(true)}>✓ 解決する</button>}
    </div>}
  </section>
}
