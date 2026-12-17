import { expect, it } from 'vitest'
import { cropHandleRects, cropParts, moveCrop, type CropPart } from './cropInteraction'

it('adjusts each edge and corner while preserving a nonempty crop', () => {
  const start = { left: 10, top: 20, right: 30, bottom: 40 }
  expect(moveCrop(start, 'left', 5, 0)).toEqual({ ...start, left: 15 })
  expect(moveCrop(start, 'right', 5, 0)).toEqual({ ...start, right: 25 })
  expect(moveCrop(start, 'top-left', -5, 7)).toEqual({ ...start, left: 5, top: 27 })
  expect(moveCrop(start, 'bottom-right', 5, 7)).toEqual({ ...start, right: 25, bottom: 33 })
  expect(moveCrop(start, 'left', 500, 0).left).toBe(69)
  expect(moveCrop(start, 'top', 0, 500).top).toBe(59)
})

it('moves the selected region without changing its size or leaving the source', () => {
  const start = { left: 10, top: 20, right: 30, bottom: 40 }
  expect(moveCrop(start, 'move', 8, -9)).toEqual({ left: 18, top: 11, right: 22, bottom: 49 })
  expect(moveCrop(start, 'move', 500, -500)).toEqual({ left: 40, top: 0, right: 0, bottom: 60 })
})

// Mirrors document.elementFromPoint: the last painted part containing the point wins.
function topmostPart(rects: ReturnType<typeof cropHandleRects>, x: number, y: number) {
  const inside = (part: CropPart) => { const r = rects[part]; return x > r.left && x < r.left + r.width && y > r.top && y < r.top + r.height }
  const handles = cropParts.filter((part) => part !== 'move')
  return handles.reverse().find(inside) ?? (inside('move') ? 'move' : null)
}

it.each([
  ['a regular selection', 380, 180],
  ['a 4000×100 image (very short selection)', 393.2, 5.9],
  ['a 100×4000 image (very narrow selection)', 2.4, 250.2],
  ['a tiny selection on both axes', 2, 2],
])('keeps the center of every handle and the move area reachable for %s', (_, width, height) => {
  const rects = cropHandleRects(width, height)
  for (const part of cropParts) {
    const r = rects[part]
    expect(topmostPart(rects, r.left + r.width / 2, r.top + r.height / 2), part).toBe(part)
  }
})

it('keeps handles centered on the edges when the selection is large enough', () => {
  const rects = cropHandleRects(200, 100)
  expect(rects['top-left']).toEqual({ left: -7.5, top: -7.5, width: 15, height: 15 })
  expect(rects.bottom).toEqual({ left: 92.5, top: 92.5, width: 15, height: 15 })
  expect(rects.move).toEqual({ left: 0, top: 0, width: 200, height: 100 })
})
