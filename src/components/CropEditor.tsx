import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { cropHandleRects, cropParts, moveCrop, type CropPart } from '../deck/cropInteraction'
import { validImageCrop, type ImageCrop } from '../deck/images'

type Frame = { left: number; top: number; width: number; height: number }
type Props = {
  src: string
  alt: string
  frame: Frame
  bounds: ImageCrop
  busy: boolean
  error: string
  onChange: (bounds: ImageCrop) => void
  onApply: () => void
  onCancel: () => void
}

const SELECTION_BORDER = 2
const names: Record<CropPart, string> = { 'top-left': '左上角', top: '上辺', 'top-right': '右上角', right: '右辺', 'bottom-right': '右下角', bottom: '下辺', 'bottom-left': '左下角', left: '左辺', move: '切り抜き範囲' }
function handleLabel(part: CropPart, bounds: ImageCrop): string {
  if (part === 'move') return `${names[part]}を移動（左${bounds.left}%・上${bounds.top}%）`
  if (part.includes('-')) {
    const [vertical, horizontal] = part.split('-') as ['top' | 'bottom', 'left' | 'right']
    return `${names[part]}を調整（${names[horizontal]}${bounds[horizontal]}%・${names[vertical]}${bounds[vertical]}%）`
  }
  return `${names[part]}を調整`
}

export default function CropEditor({ src, alt, frame, bounds, busy, error, onChange, onApply, onCancel }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const drag = useRef<{ part: CropPart; start: ImageCrop; x: number; y: number; width: number; height: number } | null>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  useEffect(() => { overlayRef.current?.querySelector<HTMLElement>('.crop-handle-left')?.focus() }, [])
  const fit = size.width && size.height ? Math.min(frame.width / size.width, frame.height / size.height) : 0
  const image = { left: frame.left + (frame.width - size.width * fit) / 2, top: frame.top + (frame.height - size.height * fit) / 2, width: size.width * fit, height: size.height * fit }
  const box = { left: bounds.left, top: bounds.top, width: 100 - bounds.left - bounds.right, height: 100 - bounds.top - bounds.bottom }
  const frameStyle = { left: frame.left, top: frame.top, width: frame.width, height: frame.height }
  const imageStyle = { left: image.left, top: image.top, width: image.width, height: image.height }
  const valid = validImageCrop(bounds)
  const changed = Object.values(bounds).some((value) => value > 0)

  function pointerDown(event: PointerEvent<HTMLElement>, part: CropPart) {
    if (busy || !image.width || !image.height) return
    event.preventDefault()
    event.stopPropagation()
    drag.current = { part, start: bounds, x: event.clientX, y: event.clientY, width: image.width, height: image.height }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function pointerMove(event: PointerEvent<HTMLElement>) {
    if (!drag.current) return
    const { start, part, x, y, width, height } = drag.current
    onChange(moveCrop(start, part, (event.clientX - x) * 100 / width, (event.clientY - y) * 100 / height))
  }
  function pointerUp() { drag.current = null }
  function keyChange(event: KeyboardEvent<HTMLElement>, part: CropPart) {
    if (busy || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const step = event.shiftKey ? 10 : 1
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
    onChange(moveCrop(bounds, part, dx, dy))
  }
  // Handles are positioned inside the selection's border, so measure its inner box in screen px.
  const handleRects = cropHandleRects(Math.max(0, image.width * box.width / 100 - SELECTION_BORDER * 2), Math.max(0, image.height * box.height / 100 - SELECTION_BORDER * 2))
  const boxStyle = { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }
  const cropX = Math.round(size.width * bounds.left / 100)
  const cropY = Math.round(size.height * bounds.top / 100)
  const cropWidth = Math.round(size.width * box.width / 100)
  const cropHeight = Math.round(size.height * box.height / 100)
  const previewScale = cropWidth && cropHeight ? Math.min(frame.width / cropWidth, frame.height / cropHeight) : 0
  const previewImage = {
    width: size.width * previewScale,
    height: size.height * previewScale,
    left: (frame.width - cropWidth * previewScale) / 2 - cropX * previewScale,
    top: (frame.height - cropHeight * previewScale) / 2 - cropY * previewScale,
  }
  const thumbnailScale = Math.min(180 / frame.width, 100 / frame.height)
  const panelOnLeft = frame.left + frame.width / 2 > window.innerWidth / 2
  const panelOnTop = frame.top + frame.height / 2 > window.innerHeight / 2
  const controlsStyle = { left: panelOnLeft ? 16 : undefined, right: panelOnLeft ? undefined : 16, top: panelOnTop ? 16 : undefined, bottom: panelOnTop ? undefined : 16 }
  return <div ref={overlayRef} className="crop-stage-overlay" role="dialog" aria-modal="true" aria-label="画像を切り抜き" onPointerDown={(event) => { if (event.target === event.currentTarget && !busy) onApply() }} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); onCancel() } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement) && !busy) { event.preventDefault(); onApply() } else if (event.key === 'Tab') { const items = Array.from(overlayRef.current?.querySelectorAll<HTMLElement>('[tabindex="0"], input:not(:disabled), button:not(:disabled)') ?? []); const index = items.indexOf(document.activeElement as HTMLElement); if (event.shiftKey && index === 0) { event.preventDefault(); items.at(-1)?.focus() } else if (!event.shiftKey && index === items.length - 1) { event.preventDefault(); items[0]?.focus() } } }}>
    <div className="crop-result" style={frameStyle} aria-hidden="true"><div className="crop-result-window" style={{ left: (frame.width - cropWidth * previewScale) / 2, top: (frame.height - cropHeight * previewScale) / 2, width: cropWidth * previewScale, height: cropHeight * previewScale }}><img src={src} alt="" style={{ width: previewImage.width, height: previewImage.height, left: previewImage.left - (frame.width - cropWidth * previewScale) / 2, top: previewImage.top - (frame.height - cropHeight * previewScale) / 2 }} /></div></div>
    <div className="crop-original" style={imageStyle} onPointerDown={(event) => { if (!busy && !(event.target as HTMLElement).closest('.crop-selection')) onApply() }}>
      <img src={src} alt={alt} onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      <div className="crop-shade crop-shade-top" style={{ height: `${bounds.top}%` }} />
      <div className="crop-shade crop-shade-bottom" style={{ top: `${100 - bounds.bottom}%`, height: `${bounds.bottom}%` }} />
      <div className="crop-shade crop-shade-left" style={{ top: `${bounds.top}%`, width: `${bounds.left}%`, height: `${box.height}%` }} />
      <div className="crop-shade crop-shade-right" style={{ top: `${bounds.top}%`, left: `${100 - bounds.right}%`, width: `${bounds.right}%`, height: `${box.height}%` }} />
      <div className="crop-selection" style={boxStyle}>
        {cropParts.map((part) => <div key={part} className={`crop-handle crop-handle-${part}`} style={handleRects[part]} role={part === 'move' || part.includes('-') ? 'button' : 'slider'} tabIndex={0} aria-label={handleLabel(part, bounds)} aria-valuemin={part === 'left' || part === 'top' || part === 'right' || part === 'bottom' ? 0 : undefined} aria-valuemax={part === 'left' ? 99 - bounds.right : part === 'right' ? 99 - bounds.left : part === 'top' ? 99 - bounds.bottom : part === 'bottom' ? 99 - bounds.top : undefined} aria-valuenow={part === 'left' || part === 'top' || part === 'right' || part === 'bottom' ? bounds[part] : undefined} aria-valuetext={part === 'left' || part === 'top' || part === 'right' || part === 'bottom' ? `${bounds[part]}%` : undefined} aria-describedby="crop-help" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown" title={`${names[part]}：矢印キーで1%、Shift+矢印キーで10%`} onPointerDown={(event) => pointerDown(event, part)} onPointerMove={pointerMove} onPointerUp={pointerUp} onLostPointerCapture={pointerUp} onKeyDown={(event) => keyChange(event, part)} />)}
      </div>
    </div>
    <section className="crop-controls" style={controlsStyle} onPointerDown={(event) => event.stopPropagation()}>
      <h2>画像を切り抜き</h2>
      <p id="crop-help">青い辺・角をドラッグして範囲を変更します。内側のドラッグで移動できます。矢印キーで1%、Shift+矢印キーで10%動かせます。左右・上下の合計は100%未満です。Enterまたは外側クリックで確定、Escでキャンセルします。</p>
      <div className="crop-output-row"><span>適用後の表示</span><div className="crop-output-preview" style={{ width: frame.width * thumbnailScale, height: frame.height * thumbnailScale }} aria-hidden="true"><div className="crop-result-window" style={{ left: (frame.width - cropWidth * previewScale) / 2 * thumbnailScale, top: (frame.height - cropHeight * previewScale) / 2 * thumbnailScale, width: cropWidth * previewScale * thumbnailScale, height: cropHeight * previewScale * thumbnailScale }}><img src={src} alt="" style={{ width: previewImage.width * thumbnailScale, height: previewImage.height * thumbnailScale, left: (previewImage.left - (frame.width - cropWidth * previewScale) / 2) * thumbnailScale, top: (previewImage.top - (frame.height - cropHeight * previewScale) / 2) * thumbnailScale }} /></div></div></div>
      <div className="crop-fields">{(['left', 'top', 'right', 'bottom'] as const).map((edge) => <label key={edge}>{({ left: '左', top: '上', right: '右', bottom: '下' })[edge]}（%）<input type="number" min="0" max="99" step="1" value={bounds[edge]} disabled={busy} onChange={(event) => { const value = Number(event.target.value); const next = { ...bounds, [edge]: value }; if (event.target.value !== '' && validImageCrop(next)) onChange(next) }} /></label>)}</div>
      {!valid && <p role="alert">左右と上下の合計は、それぞれ100%未満にしてください。</p>}
      {error && <p role="alert">{error}</p>}
      <p>GIF・アニメーションWebP/AVIFは、適用すると静止PNGになります。元画像は「切り抜きを解除」で戻せます。IDのない画像は編集できません。</p>
      <div className="crop-actions"><button type="button" disabled={busy} onClick={onCancel}>キャンセル</button><button type="button" disabled={busy || !valid || !changed} onClick={onApply}>{busy ? '処理中…' : '切り抜きを適用'}</button></div>
    </section>
  </div>
}
