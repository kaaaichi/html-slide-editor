import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { renderSlideDocument } from '../deck/renderDeck'
import type { Deck, Edits, FormatEdits, Geometry, GeometryEdits, ImageEdits, LinkEdits } from '../deck/types'
import { geometryKey, readGeometry } from '../deck/geometry'
import { snapPosition } from '../deck/arrangement'

interface Props {
  deck: Deck
  edits: Edits
  formats: FormatEdits
  images: ImageEdits
  links?: LinkEdits
  geometry?: GeometryEdits
  slideId: string
  selectedId?: string | null
  selectedImageId?: string | null
  selectedElementId?: string | null
  selectedKeys?: string[]
  thumbnail?: boolean
  preview?: boolean
  commentMode?: boolean
  onSelectSlide?: () => void
  onSelect?: (id: string, extend?: boolean) => void
  onSelectImage?: (id: string, extend?: boolean) => void
  onSelectElement?: (id: string, extend?: boolean) => void
  onClearSelection?: () => void
  onGeometryChange?: (key: string, geometry: Geometry) => void
  onObjectContextMenu?: (key: string, x: number, y: number) => void
  onObjectAction?: (kind: 'duplicate' | 'delete') => void
  onCommit?: (id: string, value: string) => void
  onDraft?: (id: string, value: string) => void
  onTextSelection?: (id: string, start: number, end: number) => void
  onFormatShortcut?: (id: string, property: 'fontStyle' | 'textDecoration' | 'listStyle') => void
  onOverflow?: (overflow: boolean) => void
  onUndo?: () => void
  onRedo?: () => void
  onSlideAction?: (kind: 'add' | 'duplicate') => void
  insertionMode?: 'text' | 'image' | null
  focusTextId?: string | null
  onCanvasInsert?: (geometry: Geometry) => void
  onCancelInsert?: () => void
}

export default function SlideFrame({ deck, edits, formats, images, links = {}, geometry = {}, slideId, selectedId, selectedImageId, selectedElementId, selectedKeys = [], onObjectContextMenu, onObjectAction, onClearSelection, thumbnail = false, preview = false, commentMode = false, onSelectSlide, onSelect, onSelectImage, onSelectElement, onGeometryChange, onCommit, onDraft, onTextSelection, onFormatShortcut, onOverflow, onUndo, onRedo, onSlideAction, insertionMode = null, focusTextId, onCanvasInsert, onCancelInsert }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const loadedDocRef = useRef<Document | null>(null)
  const draftRef = useRef<{ id: string; value: string } | null>(null)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit
  const commentModeRef = useRef(commentMode)
  commentModeRef.current = commentMode
  const selectSlideRef = useRef(onSelectSlide)
  selectSlideRef.current = onSelectSlide
  const selectTextRef = useRef(onSelect)
  selectTextRef.current = onSelect
  const selectImageRef = useRef(onSelectImage)
  selectImageRef.current = onSelectImage
  const selectElementRef = useRef(onSelectElement)
  selectElementRef.current = onSelectElement
  const insertionRef = useRef({ mode: insertionMode, insert: onCanvasInsert, cancel: onCancelInsert })
  insertionRef.current = { mode: insertionMode, insert: onCanvasInsert, cancel: onCancelInsert }
  const actionRef = useRef({ onSelect, onSelectImage, onSelectElement, onObjectContextMenu, onObjectAction, onClearSelection, selectedKeys })
  actionRef.current = { onSelect, onSelectImage, onSelectElement, onObjectContextMenu, onObjectAction, onClearSelection, selectedKeys }
  const showContext = (key: string, x: number, y: number) => {
    const rect = frameRef.current?.getBoundingClientRect()
    actionRef.current.onObjectContextMenu?.(key, (rect?.left ?? 0) + x * scaleRef.current, (rect?.top ?? 0) + y * scaleRef.current)
  }
  const focusedInsertRef = useRef<string | null>(null)
  const [scale, setScale] = useState(0.75)
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const [frameVersion, setFrameVersion] = useState(0)
  const source = useMemo(() => renderSlideDocument(deck, edits, slideId, formats, images, links, geometry), [deck, edits, formats, images, links, geometry, slideId])

  useEffect(() => () => {
    if (draftRef.current) {
      commitRef.current?.(draftRef.current.id, draftRef.current.value)
      draftRef.current = null
    }
  }, [slideId])

  useEffect(() => {
    if (!focusTextId || thumbnail || preview || focusedInsertRef.current === focusTextId) return
    const doc = frameRef.current?.contentDocument
    const target = Array.from(doc?.querySelectorAll<HTMLElement>('[data-editable]') ?? []).find((item) => item.getAttribute('data-editable') === focusTextId)
    if (target) { focusedInsertRef.current = focusTextId; target.click() }
  }, [focusTextId, source, frameVersion, thumbnail, preview])

  useEffect(() => {
    if (thumbnail || preview) return
    const slide = frameRef.current?.contentDocument?.querySelector<HTMLElement>('section[data-slide]')
    if (slide) slide.style.cursor = insertionMode ? 'crosshair' : ''
  }, [insertionMode, frameVersion, thumbnail, preview])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const measure = () => setScale(Math.max(0.05, Math.min(host.clientWidth / 1280, host.clientHeight / 720, preview ? 4 : 1)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [preview])

  useEffect(() => {
    const doc = frameRef.current?.contentDocument
    if (!doc) return
    doc.querySelectorAll('.slide-editor-selected').forEach((el) => el.classList.remove('slide-editor-selected'))
    for (const element of doc.querySelectorAll('[data-editable],[data-editable-image],[data-element-id]')) {
      const active = selectedKeys.includes(geometryKey(element) ?? '') || (commentMode && (
        (selectedId != null && element.getAttribute('data-editable') === selectedId) ||
        (selectedImageId != null && element.getAttribute('data-editable-image') === selectedImageId) ||
        (selectedElementId != null && element.getAttribute('data-element-id') === selectedElementId)
      ))
      if (active) element.classList.add('slide-editor-selected')
      if (element.getAttribute('role') === 'button') element.setAttribute('aria-pressed', String(active))
    }
  }, [selectedId, selectedImageId, selectedElementId, selectedKeys, commentMode, source, frameVersion])

  useEffect(() => {
    const doc = frameRef.current?.contentDocument
    if (!doc || thumbnail || preview) return
    if (commentMode) (doc.activeElement as HTMLElement | null)?.blur()
    let style = doc.getElementById('slide-editor-comment-style')
    if (!style) { style = doc.createElement('style'); style.id = 'slide-editor-comment-style'; doc.head.append(style) }
    style.textContent = commentMode ? '.slide-editor-selected{outline:3px solid #2d69db!important;outline-offset:4px!important}' : ''
    doc.querySelectorAll<HTMLElement>('[data-editable]').forEach((element) => {
      element.style.cursor = commentMode ? 'pointer' : 'text'
      element.setAttribute('role', commentMode ? 'button' : 'textbox')
      element.setAttribute('aria-label', `${commentMode ? 'コメント対象を選択' : '文字を編集'}: ${element.getAttribute('data-editable') ?? ''}`)
    })
  }, [commentMode, frameVersion, thumbnail, preview])

  useEffect(() => {
    if (thumbnail || preview) return
    if (commentMode) return
    const doc = frameRef.current?.contentDocument
    if (!doc) return
    const selectedKey = selectedId ? `text:${selectedId}` : selectedImageId ? `image:${selectedImageId}` : selectedElementId ? `element:${selectedElementId}` : null
    const selectedTarget = selectedKey ? Array.from(doc.querySelectorAll<HTMLElement>('[data-layout-x]')).find((item) => geometryKey(item) === selectedKey) : null
    if (selectedTarget && selectedKey) {
      const resizeHandle = doc.createElement('div')
      resizeHandle.setAttribute('aria-label', '選択要素のサイズ変更')
      resizeHandle.style.cssText = 'position:fixed;width:15px;height:15px;background:#2d69db;border:2px solid white;box-shadow:0 0 0 1px #2d69db;cursor:nwse-resize;z-index:2147483647;touch-action:none'
      doc.body.append(resizeHandle)
      const placeHandle = () => {
        const box = selectedTarget.getBoundingClientRect()
        resizeHandle.style.left = `${box.right - 8}px`
        resizeHandle.style.top = `${box.bottom - 8}px`
      }
      placeHandle()
      const begin = (event: PointerEvent, mode: 'move' | 'resize') => {
        if (event.button !== 0 || selectedTarget.isContentEditable) return
        const before = readGeometry(selectedTarget)
        if (!before) return
        event.preventDefault()
        event.stopPropagation()
        ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
        const startX = event.clientX
        const startY = event.clientY
        let changed = false
        let current = before
        const others = Array.from(doc.querySelectorAll<HTMLElement>('[data-editable-layer] > [data-layout-x]')).filter((item) => item !== selectedTarget).map(readGeometry).filter((item): item is Geometry => !!item)
        const guideX = doc.createElement('div')
        const guideY = doc.createElement('div')
        for (const guide of [guideX, guideY]) { guide.style.cssText = 'position:fixed;background:#d429aa;pointer-events:none;z-index:2147483646;display:none'; doc.body.append(guide) }
        const move = (nextEvent: PointerEvent) => {
          const dx = Math.round(nextEvent.clientX - startX)
          const dy = Math.round(nextEvent.clientY - startY)
          if (Math.abs(dx) + Math.abs(dy) < 2 && !changed) return
          changed = true
          if (mode === 'move') {
            const snapped = snapPosition({ ...before, x: Math.max(0, Math.min(1280 - before.width, before.x + dx)), y: Math.max(0, Math.min(720 - before.height, before.y + dy)) }, others)
            current = snapped.geometry
            Object.assign(guideX.style, { display: snapped.guides.x === undefined ? 'none' : 'block', left: `${snapped.guides.x ?? 0}px`, top: '0', width: '1px', height: '720px' })
            Object.assign(guideY.style, { display: snapped.guides.y === undefined ? 'none' : 'block', top: `${snapped.guides.y ?? 0}px`, left: '0', height: '1px', width: '1280px' })
          } else {
            current = { ...before, width: Math.max(1, Math.min(1280 - before.x, before.width + dx)), height: Math.max(1, Math.min(720 - before.y, before.height + dy)) }
          }
          for (const [property, value] of Object.entries({ left: current.x, top: current.y, width: current.width, height: current.height })) selectedTarget.style.setProperty(property, `${value}px`, 'important')
          placeHandle()
        }
        const end = () => {
          doc.removeEventListener('pointermove', move)
          doc.removeEventListener('pointerup', end)
          doc.removeEventListener('pointercancel', end)
          guideX.remove(); guideY.remove()
          if (changed) onGeometryChange?.(selectedKey, current)
        }
        doc.addEventListener('pointermove', move)
        doc.addEventListener('pointerup', end)
        doc.addEventListener('pointercancel', end)
      }
      const moveStart = (event: PointerEvent) => begin(event, 'move')
      const resizeStart = (event: PointerEvent) => begin(event, 'resize')
      selectedTarget.addEventListener('pointerdown', moveStart)
      resizeHandle.addEventListener('pointerdown', resizeStart)
      return () => {
        selectedTarget.removeEventListener('pointerdown', moveStart)
        resizeHandle.removeEventListener('pointerdown', resizeStart)
        resizeHandle.remove()
      }
    }
  }, [source, frameVersion, thumbnail, preview, commentMode, selectedId, selectedImageId, selectedElementId, onGeometryChange])

  const handleLoad = useCallback(() => {
    const doc = frameRef.current?.contentDocument
    if (!doc?.querySelector('[data-slide-deck]') || loadedDocRef.current === doc) return
    loadedDocRef.current = doc
    setFrameVersion((version) => version + 1)
    const preventLinkNavigation = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.('a[href]')) event.preventDefault()
    }
    doc.addEventListener('click', preventLinkNavigation, true)
    doc.addEventListener('auxclick', preventLinkNavigation, true)
    if (thumbnail || preview) return
    doc.addEventListener('click', () => { if (commentModeRef.current) selectSlideRef.current?.() })
    const slide = doc.querySelector<HTMLElement>('section[data-slide]')
    if (slide) {
      slide.addEventListener('click', (event) => { if (!commentModeRef.current && (event.target === slide || (event.target as Element).hasAttribute('data-editable-layer'))) actionRef.current.onClearSelection?.() })
      slide.tabIndex = 0
      slide.setAttribute('aria-label', 'スライドのキャンバス。挿入ツール選択後、ドラッグして配置。Enterで中央に配置')
      slide.addEventListener('keydown', (event) => {
        if (insertionRef.current.mode && event.target === slide && event.key === 'Enter') {
          event.preventDefault()
          insertionRef.current.insert?.({ x: 440, y: 280, width: 400, height: 160 })
        }
      })
      slide.addEventListener('pointerdown', (event) => {
        if (commentModeRef.current || !insertionRef.current.mode || event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const box = slide.getBoundingClientRect()
        const point = (e: PointerEvent) => ({ x: Math.max(0, Math.min(1279, Math.round(e.clientX - box.left))), y: Math.max(0, Math.min(719, Math.round(e.clientY - box.top))) })
        const start = point(event)
        const outline = doc.createElement('div')
        outline.style.cssText = 'position:fixed;border:2px dashed #2d69db;background:#2d69db22;pointer-events:none;z-index:2147483646'
        doc.body.append(outline)
        const move = (e: PointerEvent) => {
          const end = point(e)
          Object.assign(outline.style, { left: `${Math.min(start.x, end.x)}px`, top: `${Math.min(start.y, end.y)}px`, width: `${Math.abs(end.x - start.x)}px`, height: `${Math.abs(end.y - start.y)}px` })
        }
        const finish = (e: PointerEvent) => {
          doc.removeEventListener('pointermove', move)
          doc.removeEventListener('pointerup', finish)
          doc.removeEventListener('pointercancel', cancel)
          outline.remove()
          const end = point(e)
          const x = Math.min(start.x, end.x)
          const y = Math.min(start.y, end.y)
          const width = Math.abs(end.x - start.x)
          const height = Math.abs(end.y - start.y)
          insertionRef.current.insert?.(width < 8 || height < 8 ? { x: Math.min(start.x, 880), y: Math.min(start.y, 560), width: 400, height: 160 } : { x, y, width, height })
        }
        const cancel = () => { doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', finish); outline.remove() }
        doc.addEventListener('pointermove', move)
        doc.addEventListener('pointerup', finish)
        doc.addEventListener('pointercancel', cancel)
      }, true)
    }
    doc.addEventListener('keydown', (event) => {
      if (commentModeRef.current) {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
          event.preventDefault()
          if (event.key.toLowerCase() === 'y' || event.shiftKey) onRedo?.()
          else onUndo?.()
        }
        return
      }
      if (event.key === 'Escape' && insertionRef.current.mode) {
        event.preventDefault()
        insertionRef.current.cancel?.()
        return
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && actionRef.current.selectedKeys.length && !(event.target as HTMLElement | null)?.isContentEditable) { event.preventDefault(); actionRef.current.onObjectAction?.('delete'); return }
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if ((event.target as HTMLElement | null)?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"]')) return
      if ((key === 'm' || key === 'd') && !event.shiftKey && (onSlideAction || (key === 'd' && actionRef.current.selectedKeys.length))) {
        event.preventDefault()
        if (key === 'd' && actionRef.current.selectedKeys.length) actionRef.current.onObjectAction?.('duplicate')
        else onSlideAction?.(key === 'm' ? 'add' : 'duplicate')
        return
      }
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      if (key === 'y' || event.shiftKey) onRedo?.()
      else onUndo?.()
    })
    const reportOverflow = (element: HTMLElement) => {
      onOverflow?.((element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 2) ||
        (element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 2))
    }
    for (const element of doc.querySelectorAll<HTMLElement>('[data-editable]')) {
      const id = element.getAttribute('data-editable') ?? ''
      element.style.cursor = 'text'
      element.tabIndex = 0
      element.setAttribute('role', 'textbox')
      element.setAttribute('aria-label', `文字を編集: ${id}`)
      element.setAttribute('aria-multiline', 'true')
      const originalWhiteSpace = element.style.getPropertyValue('white-space')
      const originalWhiteSpacePriority = element.style.getPropertyPriority('white-space')
      let composing = false
      const captureSelection = () => {
        const selection = doc.getSelection()
        if (!selection?.rangeCount || selection.isCollapsed) { onTextSelection?.(id, 0, 0); return }
        const range = selection.getRangeAt(0)
        if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return
        const prefix = doc.createRange()
        prefix.selectNodeContents(element)
        prefix.setEnd(range.startContainer, range.startOffset)
        onTextSelection?.(id, prefix.toString().length, prefix.toString().length + range.toString().length)
      }
      element.addEventListener('mouseup', captureSelection)
      element.addEventListener('keyup', captureSelection)
      element.addEventListener('mousedown', () => onTextSelection?.(id, 0, 0))
      const beginEdit = (pointer?: MouseEvent) => {
        if (commentModeRef.current) { selectTextRef.current?.(id); return }
        actionRef.current.onSelect?.(id)
        if (element.hasAttribute('contenteditable')) return
        element.setAttribute('contenteditable', 'plaintext-only')
        element.style.setProperty('white-space', 'pre-wrap', 'important')
        element.focus()
        const selection = doc.getSelection()
        const pointerRange = pointer ? (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(pointer.clientX, pointer.clientY) : null
        const range = pointerRange && element.contains(pointerRange.startContainer) ? pointerRange : doc.createRange()
        if (range !== pointerRange) {
          range.selectNodeContents(element)
          range.collapse(false)
        }
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      const insertText = (text: string) => {
        const selection = doc.getSelection()
        if (!selection?.rangeCount) return
        const range = selection.getRangeAt(0)
        range.deleteContents()
        const node = doc.createTextNode(text)
        range.insertNode(node)
        range.setStartAfter(node)
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
        draftRef.current = { id, value: element.textContent ?? '' }
        onDraft?.(id, draftRef.current.value)
      }
      element.addEventListener('click', (event) => { event.stopPropagation(); if (event.shiftKey) { element.blur(); actionRef.current.onSelect?.(id, true); return }; beginEdit(event) })
      element.addEventListener('contextmenu', (event) => { event.preventDefault(); event.stopPropagation(); showContext(`text:${id}`, event.clientX, event.clientY) })
      element.addEventListener('paste', (event) => {
        event.preventDefault()
        insertText(event.clipboardData?.getData('text/plain') ?? '')
      })
      element.addEventListener('input', () => {
        draftRef.current = { id, value: element.textContent ?? '' }
        onDraft?.(id, draftRef.current.value)
      })
      element.addEventListener('compositionstart', () => { composing = true })
      element.addEventListener('compositionend', () => { composing = false })
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && (event.isComposing || composing || event.keyCode === 229)) return
        if (commentModeRef.current) {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectTextRef.current?.(id) }
          return
        }
        if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') { event.preventDefault(); showContext(`text:${id}`, 24, 90); return }
        if ((event.metaKey || event.ctrlKey) && !event.altKey) {
          const key = event.key.toLowerCase()
          const property = key === 'i' ? 'fontStyle' : key === 'u' ? 'textDecoration' : key === '8' && event.shiftKey ? 'listStyle' : null
          if (property) { event.preventDefault(); onFormatShortcut?.(id, property); return }
        }
        if (!element.hasAttribute('contenteditable') && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          beginEdit()
          return
        }
        if (element.hasAttribute('contenteditable') && event.key === 'Enter') {
          event.preventDefault()
          insertText('\n')
        }
        if (event.key === 'Escape') element.blur()
      })
      element.addEventListener('blur', () => {
        element.removeAttribute('contenteditable')
        if (originalWhiteSpace) element.style.setProperty('white-space', originalWhiteSpace, originalWhiteSpacePriority)
        else element.style.removeProperty('white-space')
        reportOverflow(element)
        draftRef.current = null
        onCommit?.(id, element.textContent ?? '')
      })
    }
    for (const element of doc.querySelectorAll<HTMLElement>('img[data-editable-image]')) {
      const id = element.getAttribute('data-editable-image') ?? ''
      element.style.cursor = 'pointer'
      element.tabIndex = 0
      element.setAttribute('role', 'button')
      element.setAttribute('aria-label', `画像を選択: ${element.getAttribute('alt') || id}`)
      element.addEventListener('click', (event) => { event.stopPropagation(); if (commentModeRef.current) selectImageRef.current?.(id); else actionRef.current.onSelectImage?.(id, event.shiftKey) })
      element.addEventListener('keydown', (event) => { if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') { if (!commentModeRef.current) { event.preventDefault(); showContext(`image:${id}`, 24, 90) } } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (commentModeRef.current) selectImageRef.current?.(id); else actionRef.current.onSelectImage?.(id, event.shiftKey) } })
      element.addEventListener('contextmenu', (event) => { if (commentModeRef.current) return; event.preventDefault(); event.stopPropagation(); showContext(`image:${id}`, event.clientX, event.clientY) })
    }
    for (const element of doc.querySelectorAll<HTMLElement>('[data-element-id]:not([data-editable-image])')) {
      const id = element.getAttribute('data-element-id') ?? ''
      element.style.cursor = 'pointer'
      element.tabIndex = 0
      element.setAttribute('role', 'button')
      element.setAttribute('aria-label', `要素を選択: ${id}`)
      element.addEventListener('click', (event) => { event.stopPropagation(); if (commentModeRef.current) selectElementRef.current?.(id); else actionRef.current.onSelectElement?.(id, event.shiftKey) })
      element.addEventListener('keydown', (event) => { if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') { if (!commentModeRef.current) { event.preventDefault(); showContext(`element:${id}`, 24, 90) } } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (commentModeRef.current) selectElementRef.current?.(id); else actionRef.current.onSelectElement?.(id, event.shiftKey) } })
      element.addEventListener('contextmenu', (event) => { if (commentModeRef.current) return; event.preventDefault(); event.stopPropagation(); showContext(`element:${id}`, event.clientX, event.clientY) })
    }
    if (selectedId) {
      const element = Array.from(doc.querySelectorAll('[data-editable]')).find((el) => el.getAttribute('data-editable') === selectedId)
      element?.classList.add('slide-editor-selected')
      if (element) reportOverflow(element as HTMLElement)
    }
    if (selectedImageId) {
      const element = Array.from(doc.querySelectorAll('[data-editable-image]')).find((el) => el.getAttribute('data-editable-image') === selectedImageId)
      element?.classList.add('slide-editor-selected')
    }
    if (selectedElementId) {
      const element = Array.from(doc.querySelectorAll('[data-element-id]')).find((el) => el.getAttribute('data-element-id') === selectedElementId)
      element?.classList.add('slide-editor-selected')
    }
  }, [thumbnail, preview, onSelect, onSelectImage, onSelectElement, onObjectContextMenu, onObjectAction, selectedKeys, onGeometryChange, onCommit, onDraft, onTextSelection, onFormatShortcut, onOverflow, onUndo, onRedo, onSlideAction, selectedId, selectedImageId, selectedElementId])

  return (
    <div className={`slide-frame-host ${thumbnail ? 'thumbnail-frame' : preview ? 'preview-frame' : 'main-frame'}`} ref={hostRef}>
      <div className="slide-frame-sized" style={{ width: 1280 * scale, height: 720 * scale }}>
        <iframe
          ref={frameRef}
          title={thumbnail ? `スライド ${slideId} の縮小表示` : preview ? `スライド ${slideId} のプレビュー` : `スライド ${slideId} の編集画面`}
          srcDoc={source}
          sandbox="allow-same-origin"
          onLoad={handleLoad}
          tabIndex={thumbnail || preview ? -1 : 0}
          style={{ transform: `scale(${scale})` }}
        />
      </div>
    </div>
  )
}
