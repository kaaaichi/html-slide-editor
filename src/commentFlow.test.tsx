import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  localStorage.clear()
  vi.unstubAllGlobals()
})

function input(element: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

it('lists comments across slides, jumps to a target, replies, resolves and restores with undo', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const button = (label: string) => Array.from(host!.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === label)!
  await act(async () => { button('コメント').click() })
  await act(async () => { button('スライド全体を選択').click() })
  await act(async () => { input(host!.querySelector<HTMLTextAreaElement>('#comment-content')!, '最初のスライドを確認') })
  expect(host.querySelectorAll('.comment-jump')).toHaveLength(1)
  await act(async () => { host!.querySelectorAll<HTMLButtonElement>('.slide-item')[1].click() })
  await act(async () => { button('コメント').click() })
  await act(async () => { button('スライド全体を選択').click() })
  await act(async () => { input(host!.querySelector<HTMLTextAreaElement>('#comment-content')!, '2枚目も確認') })
  expect(host.querySelectorAll('.comment-jump')).toHaveLength(2)
  const firstJump = host.querySelectorAll<HTMLButtonElement>('.comment-jump')[0]
  firstJump.focus()
  await act(async () => { firstJump.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' })) })
  expect(document.activeElement).toBe(host.querySelectorAll('.comment-jump')[1])
  await act(async () => { host!.querySelectorAll<HTMLButtonElement>('.comment-jump')[0].click() })
  expect(host.querySelector<HTMLTextAreaElement>('#comment-content')?.value).toBe('最初のスライドを確認')
  await act(async () => { input(host!.querySelector<HTMLTextAreaElement>('#comment-reply')!, '確認しました') })
  await act(async () => { button('返信を追加').click() })
  expect(host.querySelector('.comment-thread ol')?.textContent).toContain('確認しました')
  await act(async () => { button('解決').click() })
  expect(host.querySelectorAll('.comment-jump')).toHaveLength(1)
  await act(async () => { host!.querySelector<HTMLInputElement>('.comment-filter input')!.click() })
  expect(host.querySelectorAll('.comment-jump')).toHaveLength(2)
  await act(async () => { host!.querySelectorAll<HTMLButtonElement>('.comment-jump')[0].dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'r' })) })
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(document.activeElement).toBe(host.querySelector('#comment-resolution'))
  await act(async () => { button('再開').click() })
  await act(async () => { host!.querySelectorAll<HTMLButtonElement>('.comment-jump')[0].dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'r' })) })
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(document.activeElement).toBe(host.querySelector('#comment-reply'))
  expect(host.querySelector('.comment-thread ol')?.textContent).toContain('確認しました')
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  expect(button('再開')).toBeTruthy()
})
