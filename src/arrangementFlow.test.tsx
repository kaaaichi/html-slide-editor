import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import SlideFrame from './components/SlideFrame'
import { parseDeck } from './deck/parseDeck'

const parsed = parseDeck(`<!doctype html><html><body><main data-slide-deck><section data-slide="one" style="width:1280px;height:720px"><div data-editable-layer>
<div data-element-id="a" data-layout-x="100" data-layout-y="100" data-layout-width="100" data-layout-height="50"></div>
<div data-element-id="b" data-layout-x="300" data-layout-y="100" data-layout-width="100" data-layout-height="50"></div>
</div></section></main></body></html>`)
if (!parsed.ok) throw new Error(parsed.errors.join(' / '))
let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => { if (root) act(() => root!.unmount()); root = null; host?.remove(); host = null; vi.unstubAllGlobals() })

it('selects with Shift, opens object context actions, and forwards keyboard commands', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const select = vi.fn()
  const context = vi.fn()
  const action = vi.fn()
  const geometry = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<SlideFrame deck={parsed.deck} edits={{}} formats={{}} images={{}} slideId="one" selectedKeys={['element:a']} selectedElementId="a" onSelectElement={select} onObjectContextMenu={context} onObjectAction={action} onGeometryChange={geometry} />) })
  const iframe = host.querySelector('iframe')!
  const doc = iframe.contentDocument!
  doc.open(); doc.write(iframe.getAttribute('srcdoc')!); doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const a = doc.querySelector<HTMLElement>('[data-element-id="a"]')!
  const b = doc.querySelector<HTMLElement>('[data-element-id="b"]')!
  expect(a.classList.contains('slide-editor-selected')).toBe(true)
  await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })) })
  expect(select).toHaveBeenCalledWith('b', true)
  await act(async () => { b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })) })
  expect(context).toHaveBeenCalledWith('element:b', expect.any(Number), expect.any(Number))
  await act(async () => { a.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'F10', shiftKey: true })) })
  expect(context).toHaveBeenCalledWith('element:a', expect.any(Number), expect.any(Number))
  await act(async () => { a.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Delete' })) })
  expect(action).toHaveBeenCalledWith('delete')
  await act(async () => { a.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'd', ctrlKey: true })) })
  expect(action).toHaveBeenCalledWith('duplicate')
  await act(async () => {
    a.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 100 }))
    doc.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 295, clientY: 100 }))
  })
  expect(Array.from(doc.body.children).some((item) => (item as HTMLElement).style?.background === 'rgb(212, 41, 170)')).toBe(true)
  await act(async () => { doc.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })) })
  expect(geometry).toHaveBeenCalledWith('element:a', expect.objectContaining({ x: 300 }))
})
