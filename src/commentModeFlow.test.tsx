import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

let root: Root | null = null
let host: HTMLDivElement | null = null
const setTextareaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('opens the floating comment card from a slide, saves a comment and a reply', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })

  const mode = host.querySelector<HTMLButtonElement>('button[aria-label="コメントモードを開始"]')!
  await act(async () => { mode.click() })
  expect(mode.getAttribute('aria-pressed')).toBe('true')
  expect(host.querySelector('aside[aria-label="編集パネル"]')?.hasAttribute('hidden')).toBe(true)
  expect(host.querySelector('.toolbar')?.textContent).toContain('スライドや要素を選んでコメント')
  expect(host.querySelector<HTMLButtonElement>('button[aria-label="選択ツール"]')).toBeNull()
  const iframe = host.querySelector<HTMLIFrameElement>('.main-frame iframe')!
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc')!)
  doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  await act(async () => { doc.querySelector<HTMLElement>('[data-editable]')!.click() })
  expect(host.querySelector('.comment-card')?.textContent).toContain('文字')
  expect(doc.querySelector('[data-editable]')?.classList.contains('slide-editor-selected')).toBe(true)
  expect(doc.querySelector('[data-editable]')?.hasAttribute('contenteditable')).toBe(false)
  await act(async () => { host!.querySelector<HTMLButtonElement>('.slide-item')!.click() })
  expect(host.querySelector('.comment-card')).not.toBeNull()

  const draft = host.querySelector<HTMLTextAreaElement>('#comment-card-draft')!
  await act(async () => { setTextareaValue.call(draft, '全体を明るく'); draft.dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => { host!.querySelector<HTMLButtonElement>('.comment-submit')!.click() })
  expect(host.querySelector('.comment-messages')?.textContent).toContain('全体を明るく')

  await act(async () => { setTextareaValue.call(draft, '具体的には背景を変更'); draft.dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => { host!.querySelector<HTMLButtonElement>('.comment-submit')!.click() })
  expect(host.querySelector('.comment-messages')?.textContent).toContain('具体的には背景を変更')
  await act(async () => { host!.querySelector<HTMLButtonElement>('.comment-ai-action')!.click() })
  await act(async () => { setTextareaValue.call(draft, 'AIからの回答'); draft.dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => { host!.querySelector<HTMLButtonElement>('.comment-submit')!.click() })
  expect(host.querySelector('.comment-messages')?.textContent).toContain('AIからの回答')
  await act(async () => { host!.querySelector<HTMLButtonElement>('.comment-resolve')!.click() })
  expect(host.querySelector('.comment-card')).toBeNull()
  await act(async () => { host!.querySelector<HTMLButtonElement>('.slide-item')!.click() })
  expect(host.querySelector('.comment-card')?.textContent).toContain('解決済みのコメント')
  expect(host.querySelector('.comment-card')?.textContent).toContain('AIからの回答')
  await act(async () => { host!.querySelector<HTMLButtonElement>('.comment-archive-actions button')!.click() })
  expect(host.querySelector('.comment-composer')).not.toBeNull()
  expect(host.querySelector('.save-indicator')?.textContent).toContain('未保存の変更')
})
