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

function dragEvent(type: string, dataTransfer: object, clientY = 0): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    clientY: { value: clientY },
  })
  return event
}

it('reorders thumbnails at the indicated position and supports undo and keyboard movement', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })

  const slides = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.slide-item'))
  const order = () => slides().map((item) => item.querySelector('.visually-hidden')?.textContent?.replace(/^スライド \d+: /, ''))
  const original = order()
  expect(original).toHaveLength(3)
  expect(host.querySelector('.slide-actions')).toBeNull()

  const transfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
  const target = slides()[2].parentElement!
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 100 } as DOMRect)
  await act(async () => {
    slides()[0].dispatchEvent(dragEvent('dragstart', transfer))
    target.dispatchEvent(dragEvent('dragover', transfer, 175))
  })
  expect(target.classList.contains('drop-after')).toBe(true)
  await act(async () => { target.dispatchEvent(dragEvent('drop', transfer, 175)) })
  expect(order()).toEqual([original[1], original[2], original[0]])
  expect(transfer.setData).toHaveBeenCalledWith('text/plain', expect.any(String))
  expect(host.querySelector('.drop-after')).toBeNull()

  await act(async () => { host!.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.click() })
  expect(order()).toEqual(original)

  const second = slides()[1].parentElement!
  vi.spyOn(second, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 100 } as DOMRect)
  await act(async () => {
    slides()[0].dispatchEvent(dragEvent('dragstart', transfer))
    second.dispatchEvent(dragEvent('drop', transfer, 110))
  })
  expect(order()).toEqual(original)
  expect(host.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!.disabled).toBe(true)

  await act(async () => {
    slides()[1].dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp', ctrlKey: true }))
  })
  expect(order()).toEqual([original[1], original[0], original[2]])
})

it('moves to the previous or next slide with plain arrow keys on a thumbnail', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })

  const slides = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.slide-item'))
  const original = slides().map((item) => item.dataset.slideId)
  const press = async (key: string) => {
    await act(async () => { (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key })) })
  }

  slides()[0].focus()
  await act(async () => { slides()[0].click() })
  await press('ArrowDown')
  expect(slides()[1].getAttribute('aria-current')).toBe('page')
  expect(document.activeElement).toBe(slides()[1])
  await press('ArrowDown')
  await press('ArrowDown')
  expect(slides()[2].getAttribute('aria-current')).toBe('page')
  expect(document.activeElement).toBe(slides()[2])
  await press('ArrowUp')
  expect(slides()[1].getAttribute('aria-current')).toBe('page')
  expect(document.activeElement).toBe(slides()[1])
  expect(slides().map((item) => item.dataset.slideId)).toEqual(original)
})
