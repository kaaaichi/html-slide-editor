import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import { readRecovery } from './deck/recovery'
import { parseDeck } from './deck/parseDeck'

let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; localStorage.clear(); vi.unstubAllGlobals() })

it('inserts a table and chart from Insert, edits their data, and keeps undo/recovery', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="insert-menu"]')!.click() })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('#insert-menu button')).find((item) => item.textContent === '表')!.click() })
  expect(host.querySelector('[role="dialog"][aria-label="表を挿入"]')).not.toBeNull()
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('[aria-label="表を挿入"] button')).find((item) => item.textContent === '挿入')!.click() })
  let recovered = parseDeck(readRecovery(localStorage)!.source)
  expect(recovered.ok && recovered.deck.slides[0].elements.some((item) => item.dataObject?.kind === 'table')).toBe(true)
  const cell = host.querySelector<HTMLInputElement>('[aria-label="1行 1列"]')!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cell, '地域'); cell.dispatchEvent(new Event('input', { bubbles: true })) })
  recovered = parseDeck(readRecovery(localStorage)!.source)
  expect(recovered.ok && recovered.deck.slides[0].elements.find((item) => item.dataObject?.kind === 'table')?.dataObject).toMatchObject({ cells: [['地域', '', ''], ['', '', ''], ['', '', '']] })
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="insert-menu"]')!.click() })
  await act(async () => { Array.from(host!.querySelectorAll<HTMLButtonElement>('#insert-menu button')).find((item) => item.textContent === 'グラフ → 横棒')!.click() })
  expect(host.querySelector<HTMLInputElement>('[aria-label="1番目の値"]')).not.toBeNull()
  recovered = parseDeck(readRecovery(localStorage)!.source)
  expect(recovered.ok && recovered.deck.slides[0].elements.some((item) => item.dataObject?.kind === 'chart')).toBe(true)
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  recovered = parseDeck(readRecovery(localStorage)!.source)
  expect(recovered.ok && recovered.deck.slides[0].elements.some((item) => item.dataObject?.kind === 'chart')).toBe(false)
})
