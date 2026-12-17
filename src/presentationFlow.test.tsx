import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { parseDeck } from './deck/parseDeck'
import { readRecovery } from './deck/recovery'

let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; localStorage.clear(); vi.unstubAllGlobals() })

it('opens the slideshow from the header on the selected slide and keeps presentation settings in recovery', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  await act(async () => { host!.querySelectorAll<HTMLButtonElement>('.slide-item')[1].click() })
  await act(async () => {
    const input = host!.querySelector<HTMLTextAreaElement>('#speaker-notes')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '二枚目の説明')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    const select = host!.querySelector<HTMLSelectElement>('#slide-transition')!
    select.value = 'fade'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const recovery = readRecovery(localStorage)
  expect(recovery).not.toBeNull()
  const reopened = parseDeck(recovery!.source)
  expect(reopened.ok && reopened.deck.slides[1]).toMatchObject({ notes: '二枚目の説明', transition: 'fade' })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'スライドショー')!.click() })
  const dialog = host.querySelector<HTMLElement>('[role="dialog"][aria-label="スライドショー"]')!
  expect(dialog.querySelector<HTMLSelectElement>('select[aria-label="発表するスライド"]')?.value).toBe('1')
  await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })) })
  expect(dialog.querySelector('.presentation-notes')?.textContent).toContain('二枚目の説明')
  await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(host.querySelector('[role="dialog"][aria-label="スライドショー"]')).toBeNull()
})
