import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Slide } from '../deck/types'

const NOTES_WIDTH = { min: 20, max: 80, initial: 30, step: 5 }
const NOTES_FONT = { min: 12, max: 64, initial: 20, step: 4 }
const LAYOUT_KEY = 'html-slide-editor:presenter-notes'

function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)) }

function readLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as { width?: unknown, fontSize?: unknown }
    return {
      width: typeof saved.width === 'number' ? clamp(Math.round(saved.width), NOTES_WIDTH.min, NOTES_WIDTH.max) : NOTES_WIDTH.initial,
      fontSize: typeof saved.fontSize === 'number' ? clamp(Math.round(saved.fontSize), NOTES_FONT.min, NOTES_FONT.max) : NOTES_FONT.initial,
    }
  } catch { return { width: NOTES_WIDTH.initial, fontSize: NOTES_FONT.initial } }
}

interface Props {
  title: string
  slides: Slide[]
  initialIndex: number
  renderSlide: (index: number) => ReactNode
  onClose: () => void
}

export default function Presentation({ title, slides, initialIndex, renderSlide, onClose }: Props) {
  const [index, setIndex] = useState(initialIndex)
  const [hasNavigated, setHasNavigated] = useState(false)
  const [blank, setBlank] = useState<'black' | 'white' | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [number, setNumber] = useState('')
  const [layout, setLayout] = useState(readLayout)
  const [dragging, setDragging] = useState(false)
  const root = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const restoreFocus = useRef<HTMLElement | null>(null)
  const slide = slides[index]

  useEffect(() => {
    restoreFocus.current = document.activeElement as HTMLElement
    root.current?.focus()
    return () => restoreFocus.current?.focus()
  }, [])

  useEffect(() => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)) } catch { /* 保存できなくても発表は続ける */ }
  }, [layout])

  function setNotesWidth(width: number) { setLayout((current) => ({ ...current, width: clamp(Math.round(width), NOTES_WIDTH.min, NOTES_WIDTH.max) })) }
  function changeFontSize(delta: number) { setLayout((current) => ({ ...current, fontSize: clamp(current.fontSize + delta, NOTES_FONT.min, NOTES_FONT.max) })) }

  function dragTo(clientX: number) {
    const rect = body.current?.getBoundingClientRect()
    if (rect && rect.width > 0) setNotesWidth((rect.right - clientX) / rect.width * 100)
  }

  function onResizerPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    event.currentTarget.focus()
    draggingRef.current = true
    setDragging(true)
  }

  function endDrag() { draggingRef.current = false; setDragging(false) }

  function onResizerKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const next = { ArrowLeft: layout.width + NOTES_WIDTH.step, ArrowRight: layout.width - NOTES_WIDTH.step, Home: NOTES_WIDTH.min, End: NOTES_WIDTH.max }[event.key]
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    setNotesWidth(next)
  }

  function move(next: number) {
    setIndex(Math.max(0, Math.min(slides.length - 1, next)))
    if (next !== index) setHasNavigated(true)
    setNumber('')
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
    if (event.key === 'Tab') {
      const controls = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),[role="separator"]') ?? [])
      if (controls.length && (event.shiftKey && (document.activeElement === controls[0] || document.activeElement === root.current))) { event.preventDefault(); controls.at(-1)?.focus() }
      else if (controls.length && !event.shiftKey && (document.activeElement === controls.at(-1) || document.activeElement === root.current)) { event.preventDefault(); controls[0].focus() }
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    if (blank) { event.preventDefault(); event.stopPropagation(); setBlank(null); return }
    if ((event.target as Element).closest('select,input,textarea')) return
    if (/^[0-9]$/.test(event.key)) { event.preventDefault(); setNumber((current) => (current + event.key).slice(0, 5)); return }
    if (event.key === 'Enter' && number) {
      event.preventDefault()
      const target = Number(number)
      if (target >= 1 && target <= slides.length) move(target - 1)
      else setNumber('')
      return
    }
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) { event.preventDefault(); move(index + 1) }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) { event.preventDefault(); move(index - 1) }
    else if (event.key === 'Home') { event.preventDefault(); move(0) }
    else if (event.key === 'End') { event.preventDefault(); move(slides.length - 1) }
    else if (event.key.toLowerCase() === 'b' || event.key === '.') { event.preventDefault(); setBlank('black') }
    else if (event.key.toLowerCase() === 'w' || event.key === ',') { event.preventDefault(); setBlank('white') }
    else if (event.key.toLowerCase() === 's') { event.preventDefault(); setNotesOpen((open) => !open) }
  }

  return <section ref={root} className="presentation" role="dialog" aria-modal="true" aria-label="スライドショー" tabIndex={-1} onKeyDown={onKeyDown}>
    <div ref={body} className="presentation-body" data-dragging={dragging || undefined}>
      <div className="presentation-stage" key={slide.id} data-transition={hasNavigated ? slide.transition ?? 'none' : 'none'}>{renderSlide(index)}</div>
      {notesOpen && <>
        <div className="presentation-resizer" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="発表者ノートの幅" aria-controls="presentation-notes"
          aria-valuenow={layout.width} aria-valuemin={NOTES_WIDTH.min} aria-valuemax={NOTES_WIDTH.max} aria-valuetext={`ノート幅 ${layout.width}%`}
          onPointerDown={onResizerPointerDown} onPointerMove={(event) => { if (draggingRef.current) dragTo(event.clientX) }}
          onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
          onKeyDown={onResizerKeyDown} />
        <aside id="presentation-notes" className="presentation-notes" aria-label="発表者ノート" style={{ width: `${layout.width}%` }}>
          <div className="presentation-notes-header">
            <strong>スライド {index + 1} のノート</strong>
            <div className="presentation-notes-zoom" role="group" aria-label="ノートの文字サイズ">
              <button type="button" aria-label="ノートの文字を小さく" title="文字を小さく" disabled={layout.fontSize <= NOTES_FONT.min} onClick={() => changeFontSize(-NOTES_FONT.step)}>A−</button>
              <span className="presentation-notes-size" aria-live="polite">{layout.fontSize}px</span>
              <button type="button" aria-label="ノートの文字を大きく" title="文字を大きく" disabled={layout.fontSize >= NOTES_FONT.max} onClick={() => changeFontSize(NOTES_FONT.step)}>A＋</button>
            </div>
          </div>
          <p className="presentation-notes-text" style={{ fontSize: `${layout.fontSize}px` }}>{slide.notes || 'ノートはありません'}</p>
        </aside>
      </>}
    </div>
    <span className="visually-hidden" role="status" aria-live="polite">スライド {index + 1} / {slides.length}</span>
    <div className="presentation-controls" role="toolbar" aria-label="発表操作">
      <strong title={title}>{title}</strong>
      <label>スライド <select aria-label="発表するスライド" value={index} onChange={(event) => move(Number(event.target.value))}>{slides.map((item, slideIndex) => <option key={item.id} value={slideIndex}>{slideIndex + 1}</option>)}</select> / {slides.length}</label>
      <button type="button" disabled={index === 0} onClick={() => move(index - 1)}>← 前へ</button>
      <button type="button" disabled={index === slides.length - 1} onClick={() => move(index + 1)}>次へ →</button>
      <button type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen((open) => !open)}>発表者ノート</button>
      <button type="button" onClick={onClose}>終了</button>
    </div>
    {number && <div className="presentation-number" role="status">{number} → Enter</div>}
    {blank && <div className={`presentation-blank ${blank}`} role="status" aria-label={blank === 'black' ? '黒画面' : '白画面'} onClick={() => setBlank(null)}><span>任意のキーまたはクリックで戻る</span></div>}
  </section>
}
