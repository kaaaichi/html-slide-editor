import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import sampleDeck from '../examples/sample-deck.html?raw'
import App from './App'
import { writeRecovery } from './deck/recovery'
import type { LastFile } from './deck/lastFile'

const stored = vi.hoisted(() => ({ entry: null as LastFile | null, writes: [] as LastFile[], gate: null as Promise<void> | null }))
vi.mock('./deck/lastFile', () => ({
  readLastFile: async () => { await stored.gate; return stored.entry },
  writeLastFile: async (entry: LastFile) => { stored.writes.push(entry) },
  clearLastFile: async () => { stored.entry = null },
}))

const otherDeck = sampleDeck.replace('未来の働き方を、ここから。', '前回の資料タイトル')
let root: Root | null = null
let host: HTMLDivElement | null = null

beforeEach(() => {
  // jsdom does not implement Blob.text(); browsers do.
  if (!Blob.prototype.text) Blob.prototype.text = function text(this: Blob) { return new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.readAsText(this) }) }
  stored.entry = null
  stored.writes = []
  stored.gate = null
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('confirm', vi.fn(() => true))
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function renderApp() {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

const button = (label: string) => Array.from(host!.querySelectorAll('button')).find((item) => item.textContent === label)
const slideText = () => Array.from(host!.querySelectorAll('iframe')).map((frame) => frame.getAttribute('srcdoc') ?? '').join('')

function fileHandle(permission: PermissionState) {
  const write = vi.fn(async () => {})
  return {
    write,
    handle: {
      name: 'last.html',
      getFile: async () => new File([otherDeck], 'last.html', { type: 'text/html' }),
      queryPermission: vi.fn(async () => permission),
      requestPermission: vi.fn(async () => 'granted' as PermissionState),
      createWritable: async () => ({ write, close: async () => {}, abort: async () => {} }),
    },
  }
}

it('shows the loading screen instead of the sample deck until the last file opens', async () => {
  let release!: () => void
  stored.gate = new Promise((resolve) => { release = resolve })
  stored.entry = { fileName: 'last.html', kind: 'static', source: otherDeck, savedAt: 1 }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const overlay = () => host!.querySelector<HTMLElement>('.file-loading-overlay')
  expect(overlay()?.classList.contains('startup')).toBe(true)
  expect(host!.querySelector('.app-shell')!.hasAttribute('inert')).toBe(true)

  await act(async () => { release() })
  // A shown overlay stays briefly so it does not flash.
  for (let i = 0; i < 20 && overlay(); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)) })
  expect(overlay()).toBeNull()
  expect(host!.querySelector('.app-shell')!.hasAttribute('inert')).toBe(false)
  expect(slideText()).toContain('前回の資料タイトル')
})

it('shows the sample deck once startup finds no last file', async () => {
  await renderApp()
  expect(host!.querySelector('.file-loading-overlay')).toBeNull()
  expect(host!.querySelector('.app-shell')!.hasAttribute('inert')).toBe(false)
  expect(slideText()).toContain('未来の働き方を、ここから。')
})

it('opens a copy of the last file when no file handle is available', async () => {
  stored.entry = { fileName: 'last.html', kind: 'static', source: otherDeck, savedAt: 1 }
  await renderApp()
  expect(slideText()).toContain('前回の資料タイトル')
  expect(host!.textContent).toContain('前回開いた last.html の内容を表示しています')
})

it('keeps the recovery prompt instead of opening the last file', async () => {
  stored.entry = { fileName: 'last.html', kind: 'static', source: otherDeck, savedAt: 1 }
  writeRecovery(localStorage, { fileName: 'draft.html', source: sampleDeck, edits: { 'cover-title': '復元前' }, savedAt: 1 })
  await renderApp()
  expect(host!.textContent).toContain('前回の作業が残っています')
  expect(slideText()).not.toContain('前回の資料タイトル')
})

it('reopens the original file automatically when read permission is still granted', async () => {
  const { handle, write } = fileHandle('granted')
  stored.entry = { fileName: 'last.html', kind: 'static', source: '', handle: handle as unknown as FileSystemFileHandle, savedAt: 1 }
  const savePicker = vi.fn()
  vi.stubGlobal('showSaveFilePicker', savePicker)
  await renderApp()
  expect(slideText()).toContain('前回の資料タイトル')
  expect(host!.textContent).toContain('前回開いた last.html を元ファイルから開きました')
  await act(async () => { button('ファイル')!.click() })
  await act(async () => { button('保存')!.click() })
  await vi.waitFor(() => expect(write).toHaveBeenCalledOnce())
  expect(savePicker).not.toHaveBeenCalled()
  expect(write).toHaveBeenCalledOnce()
})

it('asks with a button when the browser needs permission again', async () => {
  const { handle } = fileHandle('prompt')
  stored.entry = { fileName: 'last.html', kind: 'static', source: '', handle: handle as unknown as FileSystemFileHandle, savedAt: 1 }
  await renderApp()
  expect(slideText()).not.toContain('前回の資料タイトル')
  await act(async () => { button('last.html を開く')!.click() })
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'read' })
  expect(slideText()).toContain('前回の資料タイトル')
  expect(button('last.html を開く')).toBeUndefined()
})

it('remembers a file loaded with the ordinary file input', async () => {
  await renderApp()
  const input = host!.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'picked.html', text: async () => otherDeck }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  expect(stored.writes.at(-1)).toMatchObject({ fileName: 'picked.html', kind: 'static', source: otherDeck })
  expect(stored.writes.at(-1)?.handle).toBeUndefined()
})
