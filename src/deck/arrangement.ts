import { geometryKey, readGeometry, validGeometry } from './geometry'
import { writeComments } from './comments'
import { parseDeck } from './parseDeck'
import type { Deck, Geometry } from './types'

export type ArrangeAction = 'front' | 'back' | 'forward' | 'backward' | 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'distribute-h' | 'distribute-v' | 'page-hcenter' | 'page-vcenter' | 'duplicate' | 'delete'

function sourceDocument(deck: Deck): Document {
  return new DOMParser().parseFromString(deck.source, 'text/html')
}

function finish(doc: Document): Deck {
  const parsed = parseDeck(`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`)
  if (!parsed.ok) throw new Error(parsed.errors.join(' / '))
  return parsed.deck
}

function uniqueId(id: string, used: Set<string>): string {
  let number = 1
  while (used.has(`${id}-copy${number === 1 ? '' : `-${number}`}`)) number++
  const result = `${id}-copy${number === 1 ? '' : `-${number}`}`
  used.add(result)
  return result
}

function setPosition(element: Element, position: Geometry): void {
  if (!validGeometry(position)) throw new Error('要素をスライドの外へ配置できません。')
  element.setAttribute('data-layout-x', String(position.x))
  element.setAttribute('data-layout-y', String(position.y))
}

export function arrange(deck: Deck, slideId: string, keys: string[], action: ArrangeAction): { deck: Deck; selectedKeys: string[] } {
  const doc = sourceDocument(deck)
  const slide = Array.from(doc.querySelectorAll('section[data-slide]')).find((item) => item.getAttribute('data-slide') === slideId)
  const layer = Array.from(slide?.children ?? []).find((item) => item.hasAttribute('data-editable-layer'))
  if (!layer) throw new Error('座標付き編集レイヤーがありません。')
  const ordered = Array.from(layer.children).filter((element) => keys.includes(geometryKey(element) ?? '') && readGeometry(element))
  if (ordered.length !== new Set(keys).size || !ordered.length) throw new Error('座標付き要素だけを配置できます。')
  const selected = new Set(ordered)
  if (action === 'delete') {
    const deleted = new Set(ordered.flatMap((element) => [element, ...Array.from(element.querySelectorAll('[data-editable],[data-editable-image],[data-element-id]'))].map(geometryKey).filter((key): key is string => !!key)))
    writeComments(doc, deck.comments.filter((item) => item.kind === 'slide' || item.slideId !== slideId || !deleted.has(`${item.kind}:${item.targetId}`)))
    for (const element of ordered) element.remove()
    return { deck: finish(doc), selectedKeys: [] }
  }
  if (action === 'duplicate') {
    const used = new Set(Array.from(doc.querySelectorAll('[data-editable],[data-editable-image],[data-element-id],[id]')).flatMap((item) => ['data-editable', 'data-editable-image', 'data-element-id', 'id'].map((attribute) => item.getAttribute(attribute)).filter((value): value is string => !!value)))
    const nextKeys: string[] = []
    const copiedComments = [...deck.comments]
    for (const element of ordered) {
      const copy = element.cloneNode(true) as Element
      const fragmentIds = new Map<string, string>()
      const targetIds = new Map<string, string>()
      for (const node of [copy, ...Array.from(copy.querySelectorAll('*'))]) {
        for (const attr of ['data-editable', 'data-editable-image', 'data-element-id', 'id']) {
          const id = node.getAttribute(attr)
          if (id) { const replacement = uniqueId(id, used); node.setAttribute(attr, replacement); if (attr === 'id') fragmentIds.set(id, replacement)
            else targetIds.set(`${{ 'data-editable': 'text', 'data-editable-image': 'image', 'data-element-id': 'element' }[attr]}:${id}`, replacement) }
        }
      }
      for (const link of copy.querySelectorAll('a[href^="#"]')) {
        const original = link.getAttribute('href')!.slice(1)
        if (fragmentIds.has(original)) link.setAttribute('href', `#${fragmentIds.get(original)}`)
      }
      for (const comment of deck.comments) {
        const replacement = comment.slideId === slideId && comment.targetId ? targetIds.get(`${comment.kind}:${comment.targetId}`) : undefined
        if (replacement) copiedComments.push({ ...comment, targetId: replacement })
      }
      const geometry = readGeometry(copy)!
      setPosition(copy, { ...geometry, x: Math.min(1280 - geometry.width, geometry.x + 16), y: Math.min(720 - geometry.height, geometry.y + 16) })
      element.after(copy)
      nextKeys.push(geometryKey(copy)!)
    }
    writeComments(doc, copiedComments)
    return { deck: finish(doc), selectedKeys: nextKeys }
  }
  if (['front', 'back', 'forward', 'backward'].includes(action)) {
    if (action === 'front') for (const element of ordered) layer.append(element)
    if (action === 'back') for (const element of [...ordered].reverse()) layer.prepend(element)
    if (action === 'forward') for (const element of [...ordered].reverse()) {
      let sibling = element.nextElementSibling
      while (sibling && selected.has(sibling)) sibling = sibling.nextElementSibling
      if (sibling) sibling.after(element)
    }
    if (action === 'backward') for (const element of ordered) {
      let sibling = element.previousElementSibling
      while (sibling && selected.has(sibling)) sibling = sibling.previousElementSibling
      if (sibling) sibling.before(element)
    }
    return { deck: finish(doc), selectedKeys: keys }
  }
  const geometries = ordered.map((element) => readGeometry(element)!)
  const minX = Math.min(...geometries.map((item) => item.x))
  const maxX = Math.max(...geometries.map((item) => item.x + item.width))
  const minY = Math.min(...geometries.map((item) => item.y))
  const maxY = Math.max(...geometries.map((item) => item.y + item.height))
  if ((action === 'distribute-h' || action === 'distribute-v') && ordered.length < 3) throw new Error('等間隔の整列には3個以上の要素が必要です。')
  if (action.startsWith('distribute')) {
    const horizontal = action === 'distribute-h'
    const sorted = [...ordered].sort((a, b) => (horizontal ? readGeometry(a)!.x - readGeometry(b)!.x : readGeometry(a)!.y - readGeometry(b)!.y))
    const boxes = sorted.map((item) => readGeometry(item)!)
    const first = horizontal ? boxes[0].x : boxes[0].y
    const last = horizontal ? boxes.at(-1)!.x + boxes.at(-1)!.width : boxes.at(-1)!.y + boxes.at(-1)!.height
    const occupied = boxes.reduce((sum, item) => sum + (horizontal ? item.width : item.height), 0)
    const gap = (last - first - occupied) / (boxes.length - 1)
    let cursor = first
    for (let index = 0; index < sorted.length; index++) {
      const box = boxes[index]
      setPosition(sorted[index], { ...box, [horizontal ? 'x' : 'y']: Math.round(cursor * 100) / 100 })
      cursor += (horizontal ? box.width : box.height) + gap
    }
  } else {
    for (let index = 0; index < ordered.length; index++) {
      const element = ordered[index]
      const box = geometries[index]
      let x = box.x
      let y = box.y
      if (action === 'left') x = minX
      if (action === 'hcenter') x = (minX + maxX - box.width) / 2
      if (action === 'right') x = maxX - box.width
      if (action === 'top') y = minY
      if (action === 'vcenter') y = (minY + maxY - box.height) / 2
      if (action === 'bottom') y = maxY - box.height
      if (action === 'page-hcenter') x = (1280 - box.width) / 2
      if (action === 'page-vcenter') y = (720 - box.height) / 2
      setPosition(element, { ...box, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 })
    }
  }
  return { deck: finish(doc), selectedKeys: keys }
}

export function snapPosition(current: Geometry, others: Geometry[], threshold = 6): { geometry: Geometry; guides: { x?: number; y?: number } } {
  let x = current.x
  let y = current.y
  let bestX = threshold + 1
  let bestY = threshold + 1
  let guideX: number | undefined
  let guideY: number | undefined
  const xTargets = [0, 640, 1280, ...others.flatMap((item) => [item.x, item.x + item.width / 2, item.x + item.width])]
  const yTargets = [0, 360, 720, ...others.flatMap((item) => [item.y, item.y + item.height / 2, item.y + item.height])]
  for (const edge of [0, current.width / 2, current.width]) for (const target of xTargets) {
    const distance = Math.abs(current.x + edge - target)
    if (distance < bestX && distance <= threshold && target - edge >= 0 && target - edge + current.width <= 1280) { bestX = distance; x = target - edge; guideX = target }
  }
  for (const edge of [0, current.height / 2, current.height]) for (const target of yTargets) {
    const distance = Math.abs(current.y + edge - target)
    if (distance < bestY && distance <= threshold && target - edge >= 0 && target - edge + current.height <= 720) { bestY = distance; y = target - edge; guideY = target }
  }
  return { geometry: { ...current, x, y }, guides: { x: guideX, y: guideY } }
}
