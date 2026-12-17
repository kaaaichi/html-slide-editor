export interface SlideItem {
  label: string
  key: string | null
  kind: 'text' | 'image' | 'element'
}

export interface SlideIssue {
  message: string
  key: string | null
}

export interface SlideAudit {
  order: SlideItem[]
  issues: SlideIssue[]
  skippedContrast: number
}

function keyFor(element: Element): string | null {
  const text = element.getAttribute('data-editable')
  const image = element.getAttribute('data-editable-image')
  const other = element.getAttribute('data-element-id')
  return text ? `text:${text}` : image ? `image:${image}` : other ? `element:${other}` : null
}

function color(value: string): [number, number, number, number] | null {
  const match = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/.exec(value)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])] : null
}

function luminance(rgb: number[]): number {
  const channels = rgb.slice(0, 3).map((part) => {
    const value = part / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

export function contrastRatio(foreground: string, background: string): number | null {
  const front = color(foreground)
  const back = color(background)
  if (!front || !back || front[3] !== 1 || back[3] !== 1) return null
  const values = [luminance(front), luminance(back)]
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
}

function solidBackground(element: Element, stop: Element, view: Window): string | null {
  for (let current: Element | null = element; current; current = current.parentElement) {
    const style = view.getComputedStyle(current)
    if (style.backgroundImage && style.backgroundImage !== 'none' || style.opacity && Number(style.opacity) < 1) return null
    const background = color(style.backgroundColor)
    if (!background) return null
    if (background[3] === 1) return style.backgroundColor
    if (background[3] > 0) return null
    if (current === stop) break
  }
  return null
}

/** The order is DOM order, matching Tab traversal of slide objects, not their visual position. */
export function auditSlide(doc: Document, slideId: string): SlideAudit {
  const slide = Array.from(doc.querySelectorAll<HTMLElement>('section[data-slide]')).find((item) => item.dataset.slide === slideId)
  const order: SlideItem[] = []
  const issues: SlideIssue[] = []
  let skippedContrast = 0
  if (!slide || !doc.defaultView) return { order, issues, skippedContrast }
  const view = doc.defaultView
  for (const element of slide.querySelectorAll<HTMLElement>('*')) {
    const style = view.getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const key = keyFor(element)
    if (element.matches('img')) {
      const alt = element.getAttribute('alt')
      const label = alt?.trim() || '代替テキストなしの画像'
      order.push({ label, key, kind: 'image' })
      if (alt === null || !alt.trim() && !element.hasAttribute('data-decorative')) {
        issues.push({ message: `画像「${key?.split(':')[1] ?? 'IDなし'}」の代替テキストが空です。内容を伝える画像なら説明を入力してください。`, key })
      }
      continue
    }
    if (element.matches('[data-element-id]') && !element.textContent?.trim()) {
      order.push({ label: `図形・要素 ${element.getAttribute('data-element-id')}`, key, kind: 'element' })
    }
    const ownText = Array.from(element.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent ?? '').join('').trim()
    if (!ownText) continue
    const label = ownText.replace(/\s+/g, ' ').slice(0, 70)
    if (key || !element.closest('[data-editable]')) order.push({ label, key: key ?? keyFor(element.closest('[data-editable]') ?? element), kind: 'text' })
    const foreground = style.color
    const background = solidBackground(element, slide, view)
    const ratio = background ? contrastRatio(foreground, background) : null
    if (ratio === null) { skippedContrast++; continue }
    const fontSize = parseFloat(style.fontSize)
    const weight = Number(style.fontWeight) || (style.fontWeight === 'bold' ? 700 : 400)
    const threshold = fontSize >= 24 || fontSize >= 18.66 && weight >= 700 ? 3 : 4.5
    if (ratio < threshold) issues.push({ message: `文字「${label.slice(0, 24)}」のコントラストは ${ratio.toFixed(2)}:1（目安 ${threshold}:1）です。`, key: key ?? keyFor(element.closest('[data-editable]') ?? element) })
  }
  return { order, issues, skippedContrast }
}
