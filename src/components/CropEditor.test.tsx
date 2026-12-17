import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import CropEditor from './CropEditor'
import type { ImageCrop } from '../deck/images'

afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals() })

it('synchronizes a handle, keyboard, dragging, and number inputs without committing before Enter', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  let bounds: ImageCrop = { left: 10, top: 10, right: 20, bottom: 20 }
  const apply = vi.fn()
  const cancel = vi.fn()
  const render = () => root.render(<CropEditor src="data:image/png;base64,a" alt="photo" frame={{ left: 20, top: 30, width: 200, height: 100 }} bounds={bounds} busy={false} error="" onChange={(next) => { bounds = next; render() }} onApply={apply} onCancel={cancel} />)
  await act(async () => { render() })
  const img = host.querySelector<HTMLImageElement>('.crop-original img')!
  Object.defineProperty(img, 'naturalWidth', { value: 400 })
  Object.defineProperty(img, 'naturalHeight', { value: 200 })
  await act(async () => { img.dispatchEvent(new Event('load')) })
  const left = host.querySelector<HTMLElement>('.crop-handle-left')!
  expect(document.activeElement).toBe(left)
  await act(async () => { left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
  expect(bounds.left).toBe(11)
  expect(host.querySelector<HTMLInputElement>('.crop-fields input')!.value).toBe('11')
  expect(left.getAttribute('aria-valuenow')).toBe('11')
  Object.defineProperty(left, 'setPointerCapture', { value: () => {} })
  await act(async () => { left.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 50 })) })
  await act(async () => { left.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 120, clientY: 50 })) })
  await act(async () => { left.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })) })
  expect(bounds.left).toBe(21)
  expect(apply).not.toHaveBeenCalled()
  await act(async () => { left.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(apply).toHaveBeenCalledOnce()
  await act(async () => { left.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(cancel).toHaveBeenCalledOnce()
  await act(async () => { root.unmount() })
})

it('moves the handles outside a selection too short to hold them for a very wide image', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(<CropEditor src="data:image/png;base64,a" alt="banner" frame={{ left: 0, top: 0, width: 200, height: 100 }} bounds={{ left: 0, top: 0, right: 0, bottom: 0 }} busy={false} error="" onChange={() => {}} onApply={() => {}} onCancel={() => {}} />) })
  const img = host.querySelector<HTMLImageElement>('.crop-original img')!
  Object.defineProperty(img, 'naturalWidth', { value: 4000 })
  Object.defineProperty(img, 'naturalHeight', { value: 100 })
  await act(async () => { img.dispatchEvent(new Event('load')) })
  // The image is shown 200×5px; the selection's inner box is 196×1px.
  const style = (part: string) => host.querySelector<HTMLElement>(`.crop-handle-${part}`)!.style
  expect([style('top').top, style('bottom').top]).toEqual(['-15px', '1px'])
  expect([style('left').left, style('right').left]).toEqual(['-7.5px', '188.5px'])
  expect([style('move').width, style('move').height]).toEqual(['196px', '1px'])
  await act(async () => { root.unmount() })
})
