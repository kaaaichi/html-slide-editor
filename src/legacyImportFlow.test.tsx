import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'

let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) { act(() => root!.unmount()); root = null }; host?.remove(); host = null; localStorage.clear() })

it('reviews an unmarked HTML before replacing the current deck', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const original = host.querySelector('.slide-sidebar')?.textContent
  const input = host.querySelector('input[type="file"]') as HTMLInputElement
  const file = { name: 'legacy.html', text: async () => '<html><body><section><h1>Imported</h1></section></body></html>' }
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  expect(host.querySelector('[aria-label="既存HTMLの取り込み確認"]')).not.toBeNull()
  expect(host.querySelector('.slide-sidebar')?.textContent).toBe(original)
  const apply = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'この結果を読み込む')!
  await act(async () => { apply.click() })
  expect(host.querySelector('[aria-label="既存HTMLの取り込み確認"]')).toBeNull()
  expect(host.querySelector('.slide-sidebar')?.textContent).toContain('Imported')
})
