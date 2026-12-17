import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import { readRecovery } from './deck/recovery'
import { parseDeck } from './deck/parseDeck'

const source = `<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer>
<img data-editable-image="image" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=" alt="image" data-layout-x="10" data-layout-y="20" data-layout-width="100" data-layout-height="50">
<div data-element-id="shape" data-layout-x="200" data-layout-y="100" data-layout-width="100" data-layout-height="50"></div>
</div></section></main></body></html>`
let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; localStorage.clear(); vi.unstubAllGlobals() })

it('routes Shift selection and Arrange menu into history and recovery', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'arrange.html', text: async () => source }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  const iframe = host.querySelector<HTMLIFrameElement>('.main-frame iframe')!
  const doc = iframe.contentDocument!
  doc.open(); doc.write(iframe.getAttribute('srcdoc')!); doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  await act(async () => { doc.querySelector('[data-editable-image="image"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await act(async () => { doc.querySelector('[data-element-id="shape"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })) })
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-controls="arrange-menu"]')!.click() })
  const align = Array.from(host.querySelectorAll<HTMLButtonElement>('#arrange-menu button')).find((item) => item.textContent === '上揃え')!
  expect(align.disabled).toBe(false)
  await act(async () => { align.click() })
  const recovery = readRecovery(localStorage)!
  const parsed = parseDeck(recovery.source)
  expect(parsed.ok && parsed.deck.slides[0].layouts['element:shape'].y).toBe(20)
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  expect(readRecovery(localStorage)).toBeNull()
  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="やり直す"]')!.click() })
  expect(readRecovery(localStorage)).not.toBeNull()
})
