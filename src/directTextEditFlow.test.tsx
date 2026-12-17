import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import SlideFrame from './components/SlideFrame'
import { parseDeck } from './deck/parseDeck'

const source = '<!doctype html><html><body><main data-slide-deck><section data-slide="one"><h1 data-editable="title">Original</h1></section><section data-slide="two"><p data-editable="body">Second</p></section></main></body></html>'
const parsed = parseDeck(source)
if (!parsed.ok) throw new Error(parsed.errors.join(', '))
const deck = parsed.deck
let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  vi.unstubAllGlobals()
})

it('starts editing on click or Enter, commits on blur and preserves a draft on page change', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const commit = vi.fn()
  const draft = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  const show = async (slideId: string) => {
    await act(async () => { root!.render(<SlideFrame deck={deck} edits={{}} formats={{}} images={{}} slideId={slideId} onCommit={commit} onDraft={draft} />) })
    const iframe = host!.querySelector('iframe')!
    const doc = iframe.contentDocument!
    doc.open()
    doc.write(iframe.getAttribute('srcdoc')!)
    doc.close()
    if (doc.querySelector<HTMLElement>('[data-editable]')?.tabIndex !== 0) await act(async () => { iframe.dispatchEvent(new Event('load')) })
    return doc
  }
  const doc = await show('one')
  const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
  expect(title.textContent).toBe('Original')
  expect(title.tabIndex).toBe(0)
  expect(title.getAttribute('role')).toBe('textbox')
  await act(async () => { title.click() })
  expect(title.getAttribute('contenteditable')).toBe('plaintext-only')
  await act(async () => { title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  expect(title.textContent).toBe('Original\n')
  const paste = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '<b>plain</b>' } })
  await act(async () => { title.dispatchEvent(paste) })
  expect(title.textContent).toBe('Original\n<b>plain</b>')
  expect(title.querySelector('b')).toBeNull()
  title.textContent = 'Clicked'
  await act(async () => { title.dispatchEvent(new Event('input', { bubbles: true })) })
  expect(draft).toHaveBeenLastCalledWith('title', 'Clicked')
  await act(async () => { title.blur() })
  expect(commit).toHaveBeenLastCalledWith('title', 'Clicked')

  await act(async () => { title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(title.hasAttribute('contenteditable')).toBe(true)
  title.textContent = 'Next draft'
  await act(async () => { title.dispatchEvent(new Event('input', { bubbles: true })) })
  await show('two')
  expect(commit).toHaveBeenLastCalledWith('title', 'Next draft')
})

it('does not insert a newline when Enter confirms IME composition', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const draft = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<SlideFrame deck={deck} edits={{}} formats={{}} images={{}} slideId="one" onDraft={draft} />) })
  const iframe = host.querySelector('iframe')!
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc')!)
  doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
  await act(async () => { title.click() })

  const composingEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true })
  await act(async () => { title.dispatchEvent(composingEnter) })
  expect(composingEnter.defaultPrevented).toBe(false)
  expect(title.textContent).toBe('Original')
  expect(draft).not.toHaveBeenCalled()

  await act(async () => { title.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })) })
  const fallbackEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  await act(async () => { title.dispatchEvent(fallbackEnter) })
  expect(fallbackEnter.defaultPrevented).toBe(false)
  expect(title.textContent).toBe('Original')
  await act(async () => { title.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })) })

  const legacyEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  Object.defineProperty(legacyEnter, 'keyCode', { value: 229 })
  await act(async () => { title.dispatchEvent(legacyEnter) })
  expect(legacyEnter.defaultPrevented).toBe(false)
  expect(title.textContent).toBe('Original')

  const normalEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  await act(async () => { title.dispatchEvent(normalEnter) })
  expect(normalEnter.defaultPrevented).toBe(true)
  expect(title.textContent).toBe('Original\n')
  expect(draft).toHaveBeenLastCalledWith('title', 'Original\n')
})

it('forwards new and duplicate slide shortcuts from the editing iframe', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const action = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<SlideFrame deck={deck} edits={{}} formats={{}} images={{}} slideId="one" onSlideAction={action} />) })
  const iframe = host.querySelector('iframe')!
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc')!)
  doc.close()
  if (doc.querySelector<HTMLElement>('[data-editable]')?.tabIndex !== 0) await act(async () => { iframe.dispatchEvent(new Event('load')) })
  await act(async () => {
    doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', ctrlKey: true, bubbles: true, cancelable: true }))
    doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true }))
  })
  expect(action.mock.calls).toEqual([['add'], ['duplicate']])
  const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
  title.setAttribute('contenteditable', 'true')
  await act(async () => { title.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', ctrlKey: true, bubbles: true })) })
  expect(action).toHaveBeenCalledTimes(2)
})

it('reports only the selected characters for partial formatting', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const selectionChanged = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<SlideFrame deck={deck} edits={{}} formats={{}} images={{}} slideId="one" onTextSelection={selectionChanged} />) })
  const iframe = host.querySelector('iframe')!
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc')!)
  doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
  const range = doc.createRange()
  range.setStart(title.firstChild!, 1)
  range.setEnd(title.firstChild!, 4)
  doc.getSelection()?.removeAllRanges()
  doc.getSelection()?.addRange(range)
  await act(async () => { title.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
  expect(selectionChanged).toHaveBeenLastCalledWith('title', 1, 4)
})

it('selects comment targets without entering text editing in comment mode', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const selectText = vi.fn()
  const selectSlide = vi.fn()
  const commit = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<SlideFrame deck={deck} edits={{}} formats={{}} images={{}} slideId="one" commentMode onSelect={selectText} onSelectSlide={selectSlide} onCommit={commit} />) })
  const iframe = host.querySelector('iframe')!
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(iframe.getAttribute('srcdoc')!)
  doc.close()
  await act(async () => { iframe.dispatchEvent(new Event('load')) })
  const title = doc.querySelector<HTMLElement>('[data-editable="title"]')!
  expect(title.getAttribute('role')).toBe('button')
  await act(async () => { title.click() })
  expect(selectText).toHaveBeenCalledWith('title')
  expect(title.hasAttribute('contenteditable')).toBe(false)
  expect(commit).not.toHaveBeenCalled()
  await act(async () => { doc.querySelector<HTMLElement>('[data-slide="one"]')!.click() })
  expect(selectSlide).toHaveBeenCalledOnce()
})
