import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import { readRecovery } from './deck/recovery'
import { parseDeck } from './deck/parseDeck'

let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; localStorage.clear(); vi.unstubAllGlobals() })

it('opens background from Slide, applies a layout to a new blank slide, and records both edits', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  expect(host.querySelector('#slide-background')).toBeNull()
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="slide-menu"]')!.click() })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('#slide-menu button')).find((button) => button.textContent === '新しいスライド　⌘/Ctrl+M')!.click() })
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="layout-menu"]')!.click() })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('#layout-menu button')).find((button) => button.textContent === 'タイトルと本文')!.click() })
  let recovery = readRecovery(localStorage)
  let parsed = parseDeck(recovery!.source)
  expect(parsed.ok && parsed.deck.slides[1].layout).toBe('title-body')
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="slide-menu"]')!.click() })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('#slide-menu button')).find((button) => button.textContent === '背景を変更')!.click() })
  expect(host.querySelector('[role="dialog"][aria-label="背景を変更"]')).not.toBeNull()
  await act(async () => {
    const input = host!.querySelector<HTMLInputElement>('#slide-background')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '#112233')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  recovery = readRecovery(localStorage)
  parsed = parseDeck(recovery!.source)
  expect(parsed.ok && parsed.deck.slides[1].background).toBe('#112233')
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII='
  const file = new File([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], 'background.png', { type: 'image/png' })
  const imageInput = host.querySelectorAll<HTMLInputElement>('input[type="file"]')[4]
  Object.defineProperty(imageInput, 'files', { configurable: true, value: [file] })
  await act(async () => { imageInput.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 30)) })
  recovery = readRecovery(localStorage)
  parsed = parseDeck(recovery!.source)
  expect(parsed.ok && parsed.deck.slides[1].backgroundImage).toContain('data:image/png;base64,')
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  recovery = readRecovery(localStorage)
  parsed = parseDeck(recovery!.source)
  expect(parsed.ok && parsed.deck.slides[1].backgroundImage).toBeUndefined()
  expect(parsed.ok && parsed.deck.slides[1].background).toBe('#112233')
})
