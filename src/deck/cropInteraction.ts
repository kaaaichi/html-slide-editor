import { validImageCrop, type ImageCrop } from './images'

export type CropPart = 'move' | 'left' | 'top' | 'right' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

// All interactions use whole percentages because these are the values persisted in HTML.
export function moveCrop(start: ImageCrop, part: CropPart, dx: number, dy: number): ImageCrop {
  const horizontal = Math.round(dx)
  const vertical = Math.round(dy)
  if (part === 'move') {
    const x = clamp(horizontal, -start.left, start.right)
    const y = clamp(vertical, -start.top, start.bottom)
    return { left: start.left + x, right: start.right - x, top: start.top + y, bottom: start.bottom - y }
  }
  const next = { ...start }
  if (part.includes('left')) next.left = clamp(start.left + horizontal, 0, 99 - start.right)
  if (part.includes('right')) next.right = clamp(start.right - horizontal, 0, 99 - start.left)
  if (part.includes('top')) next.top = clamp(start.top + vertical, 0, 99 - start.bottom)
  if (part.includes('bottom')) next.bottom = clamp(start.bottom - vertical, 0, 99 - start.top)
  return validImageCrop(next) ? next : start
}

export const CROP_HANDLE_SIZE = 15
export type CropRect = { left: number; top: number; width: number; height: number }
// Rendering order of the handles; later entries are painted above earlier ones, and `move` sits below all of them.
export const cropParts: CropPart[] = ['top-left', 'top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left', 'left', 'move']

// Positions in px relative to the selection's inner box. Handles straddle the edges, but on an axis
// thinner than two handles they move just outside the selection so none hides another or the move area.
export function cropHandleRects(width: number, height: number): Record<CropPart, CropRect> {
  const size = CROP_HANDLE_SIZE
  const narrow = width < size * 2
  const short = height < size * 2
  const x = { left: narrow ? -size : -size / 2, center: (width - size) / 2, right: narrow ? width : width - size / 2 }
  const y = { top: short ? -size : -size / 2, middle: (height - size) / 2, bottom: short ? height : height - size / 2 }
  const at = (left: number, top: number): CropRect => ({ left, top, width: size, height: size })
  return {
    'top-left': at(x.left, y.top), top: at(x.center, y.top), 'top-right': at(x.right, y.top), right: at(x.right, y.middle),
    'bottom-right': at(x.right, y.bottom), bottom: at(x.center, y.bottom), 'bottom-left': at(x.left, y.bottom), left: at(x.left, y.middle),
    move: { left: 0, top: 0, width, height },
  }
}
