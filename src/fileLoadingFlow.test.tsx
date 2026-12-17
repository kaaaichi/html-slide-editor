import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import sampleDeck from '../examples/sample-deck.html?raw'
import App from './App'

vi.mock('./deck/lastFile', () => ({
  readLastFile: async () => null,
  writeLastFile: async () => {},
  clearLastFile: async () => {},
}))

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('confirm', vi.fn(() => true))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const shell = () => host!.querySelector<HTMLElement>('.app-shell')!
const overlay = () => host!.querySelector<HTMLElement>('.file-loading-overlay')
const liveRegion = () => host!.querySelector<HTMLElement>('.file-loading-status')!

async function startLoading(name: string) {
  let finish!: (source: string) => void
  const text = new Promise<string>((resolve) => { finish = resolve })
  const input = host!.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name, text: () => text }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  return async (source: string) => { await act(async () => { finish(source); await text; await Promise.resolve() }) }
}

it('locks the editor and shows the file name while a file is being read', async () => {
  const finish = await startLoading('四半期レビュー.html')
  expect(shell().hasAttribute('inert')).toBe(true)
  expect(shell().getAttribute('aria-busy')).toBe('true')
  expect(overlay()?.textContent).toContain('読み込んでいます')
  expect(overlay()?.textContent).toContain('四半期レビュー.html')
  expect(liveRegion().textContent).toBe('四半期レビュー.html を読み込んでいます')

  await finish(sampleDeck)
  expect(shell().hasAttribute('inert')).toBe(false)
  expect(shell().getAttribute('aria-busy')).toBe('false')
  expect(overlay()).toBeNull()
  expect(liveRegion().textContent).toBe('')
  expect(host!.textContent).toContain('四半期レビュー.html を読み込みました')
})

it('unlocks the editor when the file cannot be read', async () => {
  const finish = await startLoading('broken.html')
  await finish('<p>not a deck</p>')
  expect(shell().hasAttribute('inert')).toBe(false)
  expect(overlay()).toBeNull()
})

it('ignores undo shortcuts while a file is loading', async () => {
  const finish = await startLoading('next.html')
  const undo = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })
  await act(async () => { document.dispatchEvent(undo) })
  expect(undo.defaultPrevented).toBe(false)
  await finish(sampleDeck)
})

it('keeps a dropped file from opening in the browser while loading', async () => {
  const finish = await startLoading('next.html')
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  await act(async () => { overlay()!.dispatchEvent(drop) })
  expect(drop.defaultPrevented).toBe(true)
  await finish(sampleDeck)
})

it('keeps the overlay visible briefly once it has appeared, so it does not flash', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
  const finish = await startLoading('slow.html')
  vi.advanceTimersByTime(300)
  await finish(sampleDeck)
  expect(overlay()).not.toBeNull()
  expect(shell().hasAttribute('inert')).toBe(true)
  await act(async () => { vi.advanceTimersByTime(500) })
  expect(overlay()).toBeNull()
  expect(shell().hasAttribute('inert')).toBe(false)
})
