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

it('shows header actions in the matching menu and closes on Escape or outside click', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })

  const file = host.querySelector<HTMLButtonElement>('button[aria-controls="file-menu"]')!
  const view = host.querySelector<HTMLButtonElement>('button[aria-controls="view-menu"]')!
  expect(file.getAttribute('aria-expanded')).toBe('false')
  expect(host.querySelector('#file-menu')).toBeNull()
  await act(async () => { file.click() })
  expect(file.getAttribute('aria-expanded')).toBe('true')
  expect(host.querySelector('#file-menu')?.textContent).toContain('HTMLを書き出す')
  expect(host.querySelector('#file-menu')?.textContent).not.toContain('全画面プレビュー')

  await act(async () => { view.click() })
  expect(host.querySelector('#file-menu')).toBeNull()
  expect(host.querySelector('#view-menu')?.textContent).toContain('全画面プレビュー')
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(view.getAttribute('aria-expanded')).toBe('false')

  await act(async () => { file.click() })
  await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) })
  expect(host.querySelector('#file-menu')).toBeNull()
})

it('routes available N3 actions through menus and the selection toolbar', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })

  const triggers = Array.from(host.querySelectorAll<HTMLButtonElement>('.menu-trigger'))
  expect(triggers.map((button) => button.textContent)).toEqual(['ファイル', '編集', '表示', '挿入', 'スライド', 'レイアウト', '配置', '表示形式', 'アクセシビリティ'])
  const bold = host.querySelector<HTMLButtonElement>('.toolbar button[aria-label="太字"]')!
  expect(bold).toBeTruthy()
  await act(async () => { bold.click() })
  expect(bold.getAttribute('aria-pressed')).toBe('true')
  expect(host.querySelector('.save-indicator')?.textContent).toContain('未保存の変更')

  const edit = host.querySelector<HTMLButtonElement>('[aria-controls="edit-menu"]')!
  await act(async () => { edit.click() })
  const undo = Array.from(host.querySelectorAll<HTMLButtonElement>('#edit-menu button')).find((button) => button.textContent?.includes('元に戻す'))!
  expect(undo.disabled).toBe(false)
  await act(async () => { undo.click() })
  expect(host.querySelector<HTMLButtonElement>('.toolbar button[aria-label="太字"]')?.getAttribute('aria-pressed')).toBe('false')

  const arrange = host.querySelector<HTMLButtonElement>('[aria-controls="arrange-menu"]')!
  await act(async () => { arrange.click() })
  expect(host.querySelector<HTMLButtonElement>('#arrange-menu button')?.disabled).toBe(false)
  const format = host.querySelector<HTMLButtonElement>('[aria-controls="format-menu"]')!
  await act(async () => { format.click() })
  expect(host.querySelector<HTMLButtonElement>('#format-menu button')?.disabled).toBe(false)
  await act(async () => { format.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })) })
  expect(document.activeElement).toBe(arrange)
  expect(arrange.getAttribute('aria-expanded')).toBe('true')
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(document.activeElement).toBe(arrange)
})
