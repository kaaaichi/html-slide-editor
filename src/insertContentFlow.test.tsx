import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import { parseDeck } from './deck/parseDeck'
import { readRecovery } from './deck/recovery'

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

it('uses Insert menu and toolbar to populate a blank slide, then edits alt text with undo', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="新しいスライド"]')?.click() })
  // N1 also exposes the command with its visible toolbar label.
  if (!readRecovery(localStorage)) await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('.toolbar button')).find((button) => button.textContent?.includes('新しいスライド'))!.click() })
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="insert-menu"]')!.click() })
  await act(async () => { host!.querySelector<HTMLButtonElement>('#insert-menu button')!.click() })
  expect(host.querySelector('.toolbar')?.textContent).toContain('中央に配置')
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('.toolbar button')).find((button) => button.textContent === '中央に配置')!.click() })
  let recovery = readRecovery(localStorage)!
  let parsed = parseDeck(recovery.source)
  expect(parsed.ok && parsed.deck.slides[1].editables).toHaveLength(1)
  const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg=='), (char) => char.charCodeAt(0))
  const input = host.querySelectorAll<HTMLInputElement>('input[accept^="image/png"]')[1]!
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([bytes], 'point.png', { type: 'image/png' })] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 20)) })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('.toolbar button')).find((button) => button.textContent === '中央に配置')!.click() })
  const alt = host.querySelector<HTMLInputElement>('#image-alt')!
  expect(alt).not.toBeNull()
  await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; setter.call(alt, '青い点'); alt.dispatchEvent(new Event('input', { bubbles: true })) })
  recovery = readRecovery(localStorage)!
  parsed = parseDeck(recovery.source)
  expect(parsed.ok && parsed.deck.slides[1].images[0].alt).toBe('青い点')
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  expect(host.querySelector<HTMLInputElement>('#image-alt')?.value).toBe('')
})
