import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Presentation from './Presentation'
import type { Slide } from '../deck/types'

const slides: Slide[] = [
  { id: 'one', editables: [], images: [], elements: [], layouts: {} },
  { id: 'two', notes: '二枚目のノート', transition: 'fade', editables: [], images: [], elements: [], layouts: {} },
  { id: 'three', editables: [], images: [], elements: [], layouts: {} },
]

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const containers: HTMLDivElement[] = []
afterEach(() => { for (const container of containers.splice(0)) container.remove() })

describe('slideshow controls', () => {
  it('starts on the selected slide and handles number, Home, End, black screen and notes', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    containers.push(container)
    const root = createRoot(container)
    const close = vi.fn()
    await act(async () => root.render(createElement(Presentation, { title: 'Demo', slides, initialIndex: 1, renderSlide: (index) => createElement('div', {}, slides[index].id), onClose: close })))
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!
    const key = async (value: string) => { await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })) }) }
    expect(container.querySelector('.presentation-stage')?.textContent).toBe('two')
    await key('s')
    expect(container.querySelector('.presentation-notes')?.textContent).toContain('二枚目のノート')
    await key('3'); await key('Enter')
    expect(container.querySelector('.presentation-stage')?.textContent).toBe('three')
    await key('Home')
    expect(container.querySelector('.presentation-stage')?.textContent).toBe('one')
    await key('End')
    expect(container.querySelector('.presentation-stage')?.textContent).toBe('three')
    await key('b')
    expect(container.querySelector('.presentation-blank.black')).not.toBeNull()
    await key('ArrowLeft')
    expect(container.querySelector('.presentation-blank')).toBeNull()
    expect(container.querySelector('.presentation-stage')?.textContent).toBe('three')
    await key('ArrowLeft')
    expect(container.querySelector('.presentation-stage')?.getAttribute('data-transition')).toBe('fade')
    await key('Escape')
    expect(close).toHaveBeenCalledOnce()
    await act(async () => root.unmount())
  })
})

describe('presenter notes panel', () => {
  async function openWithNotes() {
    const container = document.createElement('div')
    document.body.append(container)
    containers.push(container)
    const root = createRoot(container)
    await act(async () => root.render(createElement(Presentation, { title: 'Demo', slides, initialIndex: 1, renderSlide: (index) => createElement('div', {}, slides[index].id), onClose: () => {} })))
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!
    await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })) })
    return { container, dialog, root }
  }

  afterEach(() => { localStorage.clear() })

  it('places the slide and notes side by side and resizes the notes by dragging the divider', async () => {
    const { container, root } = await openWithNotes()
    const body = container.querySelector<HTMLElement>('.presentation-body')!
    const children = Array.from(body.children).map((child) => child.className)
    expect(children).toEqual(['presentation-stage', 'presentation-resizer', 'presentation-notes'])
    const resizer = container.querySelector<HTMLElement>('[role="separator"]')!
    const notes = container.querySelector<HTMLElement>('.presentation-notes')!
    expect(resizer.getAttribute('aria-orientation')).toBe('vertical')
    expect(resizer.getAttribute('aria-valuenow')).toBe('30')
    expect(notes.style.width).toBe('30%')
    body.getBoundingClientRect = () => ({ left: 0, right: 1000, width: 1000, top: 0, bottom: 600, height: 600, x: 0, y: 0, toJSON() {} })
    await act(async () => {
      resizer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 700, button: 0 }))
      resizer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 400 }))
      resizer.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 400 }))
    })
    expect(notes.style.width).toBe('60%')
    expect(resizer.getAttribute('aria-valuenow')).toBe('60')
    await act(async () => { resizer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 100 })) })
    expect(notes.style.width).toBe('60%')
    await act(async () => {
      resizer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 400, button: 0 }))
      resizer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 0 }))
    })
    expect(notes.style.width).toBe('80%')
    await act(async () => root.unmount())
  })

  it('resizes with arrow keys on the divider without changing the slide', async () => {
    const { container, root } = await openWithNotes()
    const resizer = container.querySelector<HTMLElement>('[role="separator"]')!
    const key = async (value: string) => { await act(async () => { resizer.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })) }) }
    await key('ArrowLeft')
    expect(resizer.getAttribute('aria-valuenow')).toBe('35')
    await key('ArrowRight'); await key('ArrowRight')
    expect(resizer.getAttribute('aria-valuenow')).toBe('25')
    await key('Home')
    expect(resizer.getAttribute('aria-valuenow')).toBe('20')
    await key('End')
    expect(resizer.getAttribute('aria-valuenow')).toBe('80')
    expect(container.querySelector('.presentation-stage')?.textContent).toBe('two')
    await act(async () => root.unmount())
  })

  it('changes the notes text size within limits and remembers the layout', async () => {
    const { container, root } = await openWithNotes()
    const text = container.querySelector<HTMLElement>('.presentation-notes-text')!
    const bigger = container.querySelector<HTMLButtonElement>('button[aria-label="ノートの文字を大きく"]')!
    const smaller = container.querySelector<HTMLButtonElement>('button[aria-label="ノートの文字を小さく"]')!
    expect(text.style.fontSize).toBe('20px')
    await act(async () => { bigger.click() })
    expect(text.style.fontSize).toBe('24px')
    expect(container.querySelector('.presentation-notes-size')?.textContent).toBe('24px')
    for (let i = 0; i < 20; i++) await act(async () => { smaller.click() })
    expect(text.style.fontSize).toBe('12px')
    expect(smaller.disabled).toBe(true)
    for (let i = 0; i < 30; i++) await act(async () => { if (!bigger.disabled) bigger.click() })
    expect(text.style.fontSize).toBe('64px')
    expect(bigger.disabled).toBe(true)
    await act(async () => root.unmount())
    const again = await openWithNotes()
    expect(again.container.querySelector<HTMLElement>('.presentation-notes-text')!.style.fontSize).toBe('64px')
    await act(async () => again.root.unmount())
  })

  it('keeps Tab focus within the slideshow including the divider and size buttons', async () => {
    const { container, dialog, root } = await openWithNotes()
    const controls = Array.from(container.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),[role="separator"]'))
    expect(controls[0].getAttribute('role')).toBe('separator')
    controls.at(-1)!.focus()
    await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })) })
    expect(document.activeElement).toBe(controls[0])
    await act(async () => { controls[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })) })
    expect(document.activeElement).toBe(controls.at(-1))
    await act(async () => root.unmount())
  })
})
