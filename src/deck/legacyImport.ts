import { validImageDataUri } from './images'
import { safeLink } from './links'
import { parseDeck } from './parseDeck'

export interface TextCandidate { id: string; label: string; element: Element }
export interface SlideCandidate { id: string; label: string; element: Element; texts: TextCandidate[]; suggested: boolean }
export interface LegacyImport { title: string; slides: SlideCandidate[]; warnings: string[]; styles: string[] }

const slideHints = '[class~="slide"], [class*="slide-"], [class*="slide_"], [id*="slide"], [class~="page"], [class*="page-"]'
const textTags = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'SPAN', 'DIV', 'LI', 'TD', 'TH', 'BLOCKQUOTE', 'FIGCAPTION', 'SMALL', 'STRONG', 'EM', 'B', 'I'])
const allowedTags = new Set(['DIV', 'P', 'SPAN', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'SMALL', 'STRONG', 'EM', 'B', 'I', 'BR', 'HR', 'IMG', 'A'])
const dropTags = new Set(['SCRIPT', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'SOURCE', 'LINK', 'STYLE'])
const safeCss = (css: string) => !/@import\b|url\s*\(|\\|expression\s*\(|https?:|\/\/|image-set\s*\(|@font-face\b/i.test(css)

export function detectLegacyImport(source: string): LegacyImport {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const warnings: string[] = []
  const styles = Array.from(doc.querySelectorAll('style')).map((style) => style.textContent ?? '').filter((css) => {
    if (safeCss(css)) return true
    warnings.push('外部参照などを含むCSSを除外しました。')
    return false
  })
  const hinted = Array.from(doc.body.querySelectorAll(slideHints)).filter((element) => !element.closest('nav,header,footer,aside'))
  const sections = Array.from(doc.body.querySelectorAll('section,article')).filter((element) => !element.closest('nav,header,footer,aside'))
  const pool = hinted.length ? hinted : sections.length ? sections : [doc.body]
  const roots = pool.filter((element) => !pool.some((other) => other !== element && other.contains(element)))
  const alternatives = [...sections.filter((element) => !roots.includes(element) && !sections.some((other) => other !== element && other.contains(element))), ...(roots.includes(doc.body) ? [] : [doc.body])]
  const candidates = [...roots, ...alternatives]
  const slides = candidates.map((element, index) => {
    const texts = [element, ...Array.from(element.querySelectorAll('*'))].filter((target) => textTags.has(target.tagName) &&
      !target.closest('script,style,nav,footer,aside,template,noscript,svg,math') &&
      target.children.length === 0 && !!target.textContent?.trim())
      .map((target, textIndex) => ({ id: `import-text-${index + 1}-${textIndex + 1}`, label: target.textContent!.trim().slice(0, 90), element: target }))
    const title = texts.find((text) => /^H[1-6]$/.test(text.element.tagName))?.label ?? texts[0]?.label ?? `候補 ${index + 1}`
    return { id: `import-slide-${index + 1}`, label: `${element === doc.body && roots[0] !== doc.body ? '本文全体: ' : ''}${title.slice(0, 70)}`, element, texts, suggested: index < roots.length }
  }).filter((slide) => slide.element.textContent?.trim() || slide.element.querySelector('img'))
  if (!hinted.length && !sections.length) warnings.push('ページ境界が見つからないため、本文全体を1ページの候補にしました。')
  if (doc.querySelector('script,[onload],[onclick],[onerror]')) warnings.push('JavaScriptとイベント属性は変換後の資料から除外します。')
  if (doc.querySelector('link[rel="stylesheet"],img:not([src^="data:"])')) warnings.push('外部CSSや外部画像は変換後の資料に含めません。')
  return { title: doc.title || '取り込んだプレゼンテーション', slides, warnings, styles }
}

function copyNode(node: Node, doc: Document, editable: Map<Element, string>): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '')
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const source = node as Element
  if (dropTags.has(source.tagName)) return null
  if (!allowedTags.has(source.tagName)) {
    const wrapper = doc.createDocumentFragment()
    for (const child of Array.from(source.childNodes)) { const copied = copyNode(child, doc, editable); if (copied) wrapper.append(copied) }
    return wrapper
  }
  if (source.tagName === 'IMG' && !validImageDataUri(source.getAttribute('src') ?? '')) return null
  const target = doc.createElement(source.tagName.toLowerCase())
  for (const name of ['class', 'id', 'title']) {
    const value = source.getAttribute(name)
    if (value) target.setAttribute(name, value)
  }
  const style = source.getAttribute('style')
  if (style && safeCss(style)) target.setAttribute('style', style)
  if (source.tagName === 'IMG') {
    target.setAttribute('src', source.getAttribute('src')!)
    target.setAttribute('alt', source.getAttribute('alt') ?? '')
  }
  if (source.tagName === 'A') {
    const href = source.getAttribute('href')
    if (href && safeLink(href)) target.setAttribute('href', href)
  }
  const textId = editable.get(source)
  if (textId) target.setAttribute('data-editable', textId)
  for (const child of Array.from(source.childNodes)) { const copied = copyNode(child, doc, editable); if (copied) target.append(copied) }
  return target
}

export function convertLegacyImport(analysis: LegacyImport, slideIds: string[], textIds: string[]): string {
  const doc = document.implementation.createHTMLDocument(analysis.title)
  doc.documentElement.lang = 'ja'
  const meta = doc.createElement('meta')
  meta.setAttribute('charset', 'utf-8')
  doc.head.prepend(meta)
  for (const css of analysis.styles) { const style = doc.createElement('style'); style.textContent = css; doc.head.append(style) }
  const base = doc.createElement('style')
  base.textContent = 'html,body{margin:0}body{background:#e9edf1}[data-slide-deck]{display:flex;flex-direction:column;align-items:center;gap:32px;padding:32px}[data-slide]{display:block!important;visibility:visible!important;opacity:1!important;position:relative;box-sizing:border-box;width:1280px;height:720px;flex:none;overflow:hidden;background:#fff}'
  doc.head.append(base)
  const main = doc.createElement('main')
  main.setAttribute('data-slide-deck', '')
  doc.body.append(main)
  const selectedSlides = new Set(slideIds)
  const chosen = analysis.slides.filter((slide) => selectedSlides.has(slide.id))
  if (chosen.some((slide) => chosen.some((other) => other !== slide && (slide.element.contains(other.element) || other.element.contains(slide.element))))) {
    throw new Error('重なるページ候補は同時に選べません。どちらか一方を選んでください。')
  }
  const selectedTexts = new Set(textIds)
  for (const slide of analysis.slides) {
    if (!selectedSlides.has(slide.id)) continue
    const section = doc.createElement('section')
    section.setAttribute('data-slide', slide.id)
    for (const name of ['class', 'id']) { const value = slide.element.getAttribute(name); if (value) section.setAttribute(name, value) }
    const style = slide.element.getAttribute('style')
    if (style && safeCss(style)) section.setAttribute('style', style)
    const editable = new Map(slide.texts.filter((text) => selectedTexts.has(text.id)).map((text) => [text.element, text.id]))
    const rootTextId = editable.get(slide.element)
    if (rootTextId) {
      const text = doc.createElement('div')
      text.setAttribute('data-editable', rootTextId)
      text.textContent = slide.element.textContent
      section.append(text)
    } else {
      for (const child of Array.from(slide.element.childNodes)) { const copied = copyNode(child, doc, editable); if (copied) section.append(copied) }
    }
    main.append(section)
  }
  const html = `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
  const result = parseDeck(html)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return html
}
