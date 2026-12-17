import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) { act(() => root!.unmount()); root = null }; host?.remove(); host = null; localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function input(element: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

it('reviews a selected text proposal before adoption, keeps undo, and reloads exported HTML', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const copied = vi.fn(async (_value: string) => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copied } })
  vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const instruction = host.querySelector<HTMLTextAreaElement>('#partial-instruction')!
  await act(async () => { input(instruction, '短くする') })
  const make = Array.from(host.querySelectorAll('button')).find((item) => item.textContent === '選択対象の修正依頼を作成・コピー')!
  await act(async () => { make.click(); await Promise.resolve() })
  expect(copied).toHaveBeenCalledOnce()
  expect(copied.mock.calls[0][0]).toContain('cover-title')
  const proposal = { slideId: 'cover', kind: 'text', targetId: 'cover-title', field: 'text', value: 'AIの新しい表題' }
  const response = host.querySelector<HTMLTextAreaElement>('#partial-response')!
  await act(async () => { input(response, JSON.stringify(proposal)) })
  const inspect = Array.from(host.querySelectorAll('button')).find((item) => item.textContent === '変更案を確認')!
  await act(async () => { inspect.click() })
  expect(host.querySelector('.partial-comparison')?.textContent).toContain('AIの新しい表題')
  const renderedTitle = () => new DOMParser().parseFromString(host!.querySelector('.main-frame iframe')!.getAttribute('srcdoc')!, 'text/html').querySelector('[data-editable="cover-title"]')?.textContent
  expect(host.querySelector('#text-content')).toBeNull()
  expect(renderedTitle()).not.toBe('AIの新しい表題')
  const adopt = Array.from(host.querySelectorAll('button')).find((item) => item.textContent === 'この変更案を採用')!
  await act(async () => { adopt.click() })
  expect(renderedTitle()).toBe('AIの新しい表題')
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  expect(renderedTitle()).not.toBe('AIの新しい表題')
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="やり直す"]')!.click() })
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-controls="file-menu"]')!.click() })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('#file-menu button')).find((item) => item.textContent === 'HTMLを書き出す')!.click() })
  expect(renderedTitle()).toBe('AIの新しい表題')
  expect(host.textContent).not.toContain('保存するHTMLが無効')
})
