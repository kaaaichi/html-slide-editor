import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import sampleDeck from '../examples/sample-deck.html?raw'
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

it('keeps a picked source handle only for that loaded document', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const write = vi.fn(async () => {})
  const picker = vi.fn(async () => [{
    name: 'source.html',
    getFile: async () => ({ name: 'source.html', text: async () => sampleDeck }),
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({ write, close: async () => {}, abort: async () => {} }),
  }])
  vi.stubGlobal('showOpenFilePicker', picker)
  vi.stubGlobal('confirm', vi.fn(() => true))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const button = (label: string) => Array.from(host!.querySelectorAll('button')).find((item) => item.textContent?.includes(label))
  await act(async () => { button('ファイル')!.click() })
  await act(async () => { button('元ファイルを開く')!.click(); await Promise.resolve() })
  expect(picker).toHaveBeenCalledOnce()
  await act(async () => { button('ファイル')!.click() })
  expect(button('保存')).toBeDefined()
  await act(async () => { button('保存')!.click(); await Promise.resolve() })
  expect(write).toHaveBeenCalledOnce()
  const input = host.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'another.html', text: async () => sampleDeck }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  await act(async () => { button('ファイル')!.click() })
  expect(button('保存')).toBeDefined()
  expect(button('HTMLを書き出す')).toBeDefined()
})

it('lets a file loaded with the ordinary file input be saved back to the chosen original', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  let contents = sampleDeck
  const write = vi.fn(async (value: string) => { contents = value })
  const handle = {
    name: 'source.html',
    getFile: async () => ({ text: async () => contents }),
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({ write, close: async () => {}, abort: async () => {} }),
  }
  const picker = vi.fn(async () => handle)
  vi.stubGlobal('showSaveFilePicker', picker)
  vi.stubGlobal('confirm', vi.fn(() => true))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const button = (label: string) => Array.from(host!.querySelectorAll('button')).find((item) => item.textContent === label)
  const input = host.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'source.html', text: async () => sampleDeck }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  await act(async () => { button('ファイル')!.click() })
  await act(async () => { button('保存')!.click(); await Promise.resolve() })
  expect(picker).toHaveBeenCalledOnce()
  expect(write).toHaveBeenCalledOnce()
  await act(async () => { button('ファイル')!.click() })
  await act(async () => { button('保存')!.click(); await Promise.resolve() })
  expect(picker).toHaveBeenCalledOnce()
  expect(write).toHaveBeenCalledTimes(2)
})
