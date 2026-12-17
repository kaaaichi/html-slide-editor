import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import animatedDeck from '../examples/animated-deck.html?raw'
import { readRecovery } from './deck/recovery'
import { parseDeck } from './deck/parseDeck'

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

it('adds, moves, duplicates, and deletes slides from menus and shortcuts with history and recovery', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })

  const slides = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.slide-item'))
  const slideMenu = () => host!.querySelector<HTMLButtonElement>('[aria-controls="slide-menu"]')!
  await act(async () => { slideMenu().click() })
  expect(host.querySelector('#slide-menu')?.textContent).toContain('新しいスライド')
  await act(async () => { host!.querySelector<HTMLButtonElement>('#slide-menu button')!.click() })
  expect(slides()).toHaveLength(4)
  expect(slides()[1].getAttribute('aria-current')).toBe('page')
  const recovery = readRecovery(localStorage)
  expect(recovery).not.toBeNull()
  const parsed = parseDeck(recovery!.source)
  expect(parsed.ok && parsed.deck.slides[1].id).toBe('slide-1')

  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  expect(slides()).toHaveLength(3)
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="やり直す"]')!.click() })
  expect(slides()).toHaveLength(4)

  await act(async () => {
    slides()[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 }))
  })
  expect(host.querySelector('.slide-context-menu')).not.toBeNull()
  await act(async () => { host!.querySelector<HTMLButtonElement>('.slide-context-menu button:nth-of-type(4)')!.click() })
  expect(slides()[2].getAttribute('aria-current')).toBe('page')

  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'd', ctrlKey: true })) })
  expect(slides()).toHaveLength(5)
  await act(async () => {
    slides()[3].focus()
    slides()[3].dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Delete' }))
  })
  expect(slides()).toHaveLength(4)

  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'm', ctrlKey: true })) })
  expect(slides()).toHaveLength(5)
})

it('explains why structural commands are disabled for a JS deck', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const input = host.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'animated.html', text: async () => animatedDeck }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  expect(host.querySelector('.playback-warning')?.textContent).toContain('追加・複製・削除・移動')
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="slide-menu"]')!.click() })
  expect(Array.from(host.querySelectorAll<HTMLButtonElement>('#slide-menu button')).every((button) => button.disabled)).toBe(true)
  expect(host.querySelector('#slide-menu .menu-disabled-reason')?.textContent).toContain('JS資料')
  expect(host.querySelectorAll('.slide-item')).toHaveLength(2)
})
