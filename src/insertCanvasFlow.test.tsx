import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import SlideFrame from './components/SlideFrame'
import { parseDeck } from './deck/parseDeck'

const parsed = parseDeck('<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer></div></section></main></body></html>')
if (!parsed.ok) throw new Error(parsed.errors.join(' / '))
let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; vi.unstubAllGlobals() })

it('places an insertion by canvas drag and supports Enter on the canvas', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const insert = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<SlideFrame deck={parsed.deck} edits={{}} formats={{}} images={{}} slideId="one" insertionMode="text" onCanvasInsert={insert} />) })
  const iframe = host.querySelector('iframe')!
  const doc = iframe.contentDocument!
  doc.open(); doc.write(iframe.getAttribute('srcdoc')!); doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const slide = doc.querySelector<HTMLElement>('section[data-slide]')!
  await act(async () => {
    slide.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 60 }))
    doc.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 350, clientY: 180 }))
    doc.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 350, clientY: 180 }))
  })
  expect(insert).toHaveBeenCalledWith({ x: 50, y: 60, width: 300, height: 120 })
  await act(async () => { slide.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  expect(insert).toHaveBeenLastCalledWith({ x: 440, y: 280, width: 400, height: 160 })
})
