import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import { readRecovery } from './deck/recovery'
import { parseDeck } from './deck/parseDeck'

const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII='
const source = `<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer><img data-editable-image="photo" src="${src}" alt="旧い説明" data-layout-x="10" data-layout-y="20" data-layout-width="200" data-layout-height="150"></div></section></main></body></html>`
let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; localStorage.clear(); vi.unstubAllGlobals() })

it('offers replace in the image context menu, crop on selection, and persists alt text', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'photo.html', text: async () => source }] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
  const iframe = host.querySelector<HTMLIFrameElement>('.main-frame iframe')!
  const doc = iframe.contentDocument!
  doc.open(); doc.write(iframe.getAttribute('srcdoc')!); doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const image = doc.querySelector('img[data-editable-image="photo"]')!
  Object.defineProperty(iframe, 'clientWidth', { value: 1280 })
  Object.defineProperty(iframe, 'clientHeight', { value: 720 })
  iframe.getBoundingClientRect = () => ({ left: 100, top: 100, width: 640, height: 360, right: 740, bottom: 460, x: 100, y: 100, toJSON: () => ({}) })
  image.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 150, right: 210, bottom: 170, x: 10, y: 20, toJSON: () => ({}) })
  await act(async () => { image.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
  const menu = host.querySelector('[role="menu"][aria-label="要素の操作"]')!
  expect(menu.textContent).toContain('画像を差し替え')
  expect(menu.textContent).toContain('切り抜き')
  expect(menu.textContent).toContain('代替テキスト')
  await act(async () => { Array.from(menu.querySelectorAll('button')).find((item) => item.textContent === '切り抜き')!.click() })
  const crop = host.querySelector<HTMLElement>('[role="dialog"][aria-label="画像を切り抜き"]')!
  expect(crop).not.toBeNull()
  expect(crop.querySelector<HTMLElement>('.crop-result')?.style.left).toBe('105px')
  expect(crop.querySelector<HTMLElement>('.crop-result')?.style.width).toBe('100px')
  await act(async () => { host!.querySelector<HTMLButtonElement>('.crop-actions button')!.click() })
  const alt = host.querySelector<HTMLInputElement>('#image-alt')!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(alt, '新しい説明'); alt.dispatchEvent(new Event('input', { bubbles: true })) })
  const recovery = readRecovery(localStorage)
  expect(recovery).not.toBeNull()
  const parsed = parseDeck(recovery!.source)
  expect(parsed.ok && parsed.deck.slides[0].images[0].alt).toBe('新しい説明')
})
