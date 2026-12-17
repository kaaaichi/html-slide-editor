import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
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

it('formats only a selected range from the canvas and keeps undo and reload compatibility', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  const iframe = host.querySelector<HTMLIFrameElement>('.main-frame iframe')!
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc')!)
  doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const title = doc.querySelector<HTMLElement>('[data-editable="cover-title"]')!
  const range = doc.createRange()
  range.setStart(title.firstChild!, 0)
  range.setEnd(title.firstChild!, 2)
  doc.getSelection()?.removeAllRanges()
  doc.getSelection()?.addRange(range)
  await act(async () => { title.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
  expect(host.querySelector('.toolbar')?.textContent).toContain('2文字を選択中')
  await act(async () => { host!.querySelector<HTMLButtonElement>('.toolbar button[aria-label="斜体"]')!.click() })
  const saved = iframe.getAttribute('srcdoc')!
  const formatted = new DOMParser().parseFromString(saved, 'text/html').querySelector('[data-editable="cover-title"]')!
  expect(formatted.querySelector('span')?.textContent).toBe(title.textContent?.slice(0, 2))
  expect(formatted.querySelector('span')?.getAttribute('style')).toContain('font-style: italic')
  expect(parseDeck(saved).ok).toBe(true)
  await act(async () => { host!.querySelector<HTMLButtonElement>('.toolbar button[aria-label="元に戻す"]')!.click() })
  expect(new DOMParser().parseFromString(iframe.getAttribute('srcdoc')!, 'text/html').querySelector('[data-editable="cover-title"] span')).toBeNull()
  const fit = host.querySelector<HTMLSelectElement>('#format-autofit')!
  expect(fit.disabled).toBe(false)
  await act(async () => { fit.value = 'shrink'; fit.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(new DOMParser().parseFromString(iframe.getAttribute('srcdoc')!, 'text/html').querySelector('[data-editable="cover-title"]')?.getAttribute('data-text-autofit')).toBe('shrink')
})
