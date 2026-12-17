import type { Deck, Diagnostic, ParseResult, Slide } from './types'
import { describeElement, positionFor, sourceLocations } from './sourceLocations'
import { imageDataUriError, validImageCrop, validImageDataUri } from './images'
import { readComments } from './comments'
import { safeLink } from './links'
import { geometryAttributes, geometryKey, readGeometry } from './geometry'
import { readShape, validColor } from './appearance'
import { validInlineChildren } from './inlineText'
import { readDataObject } from './dataObjects'

const blockedElements = ['script', 'iframe', 'frame', 'object', 'embed', 'form', 'base', 'link', 'foreignobject']
const blockedEditableTags = new Set(['STYLE', 'TEMPLATE', 'NOSCRIPT', 'META', 'TITLE', 'HEAD', 'LINK', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'MATH', 'IMG'])
const urlAttributes = new Set(['src', 'href', 'xlink:href', 'poster', 'action', 'formaction', 'background', 'manifest', 'lowsrc', 'dynsrc'])

function isLocalReference(value: string): boolean {
  const trimmed = value.trim()
  return trimmed === '' || trimmed.startsWith('data:') || trimmed.startsWith('#')
}

function checkStyles(css: string, report: (message: string) => void, label: string): void {
  if (/@import\b/i.test(css)) report(`${label} に @import は使用できません。`)
  if (css.includes('\\')) report(`${label} にCSSエスケープは使用できません。`)
  for (const match of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gis)) {
    if (!isLocalReference(match[2])) report(`${label} に外部URLがあります: ${match[2]}`)
  }
}

export function parseDeck(source: string): ParseResult {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const locations = sourceLocations(source, doc)
  const diagnostics: Diagnostic[] = []
  function report(message: string, element?: Element | null, attribute?: string, options: Pick<Diagnostic, 'repairable' | 'security'> = {}) {
    diagnostics.push({ message, location: describeElement(element), ...positionFor(locations, element, attribute), ...options })
  }

  for (const tag of blockedElements) {
    for (const element of doc.querySelectorAll(tag)) report(`<${tag}> は使用できません。`, element, undefined, { security: true })
  }
  for (const meta of doc.querySelectorAll('meta[http-equiv]')) {
    if (meta.getAttribute('http-equiv')?.toLowerCase() === 'refresh') {
      report('自動転送する meta 要素は使用できません。', meta, 'http-equiv', { security: true })
    }
  }
  for (const element of doc.querySelectorAll('*')) {
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on')) report(`<${element.tagName.toLowerCase()}> のイベント属性 ${attr.name} は使用できません。`, element, name, { security: true })
      if (name === 'srcset') report(`<${element.tagName.toLowerCase()}> の srcset は使用できません。`, element, name, { security: true })
      if (name === 'ping') report(`<${element.tagName.toLowerCase()}> の ping は使用できません。`, element, name, { security: true })
      if (name === 'href' && element.tagName === 'A' && !safeLink(attr.value)) {
        report('<a> の href は HTTPS URL または # で始まるページ内リンクにしてください。', element, name, { security: true })
      } else if (urlAttributes.has(name) && !(name === 'href' && element.tagName === 'A') && !isLocalReference(attr.value)) {
        report(`<${element.tagName.toLowerCase()}> の ${attr.name} に外部URLがあります。`, element, name, { security: true })
      }
      if (element.tagName === 'A' && name === 'target' && !['_blank', '_self'].includes(attr.value)) report('リンクのtargetが無効です。', element, name, { security: true })
      if (!(element.matches('meta[name="slide-editor-comments"]') && name === 'content') && name !== 'data-slide-notes' && /javascript\s*:/i.test(attr.value)) report(`<${element.tagName.toLowerCase()}> にJavaScript URLがあります。`, element, name, { security: true })
      if (name === 'style') checkStyles(attr.value, (message) => report(message, element, name, { security: true }), `<${element.tagName.toLowerCase()}> のstyle`)
    }
  }
  for (const style of doc.querySelectorAll('style')) checkStyles(style.textContent ?? '', (message) => report(message, style, undefined, { security: true }), '<style>')

  const decks = doc.querySelectorAll('main[data-slide-deck]')
  if (decks.length !== 1) report('<main data-slide-deck> は1つ必要です。', decks[1] ?? decks[0])
  const deckRoot = decks[0]
  const slideElements = deckRoot ? Array.from(deckRoot.children).filter((el) => el.matches('section[data-slide]')) : []
  if (slideElements.length === 0) report('スライドがありません。<section data-slide="ID"> を追加してください。', deckRoot)
  if (deckRoot && slideElements.length !== deckRoot.children.length) {
    report('スライドは <main data-slide-deck> の直下に置いてください。', Array.from(deckRoot.children).find((el) => !el.matches('section[data-slide]')))
  }
  if (deckRoot && deckRoot.querySelectorAll('[data-slide]').length !== slideElements.length) {
    report('スライドを入れ子にしないでください。', Array.from(deckRoot.querySelectorAll('[data-slide]')).find((el) => !slideElements.includes(el)))
  }
  if (doc.querySelectorAll('[data-slide]').length !== slideElements.length) {
    report('スライドは <main data-slide-deck> の中に置いてください。', Array.from(doc.querySelectorAll('[data-slide]')).find((el) => !deckRoot?.contains(el)))
  }

  const slideIds = new Set<string>()
  const editableIds = new Set<string>()
  const imageIds = new Set<string>()
  const elementIds = new Set<string>()
  const slides: Slide[] = []
  for (const element of slideElements) {
    const rawId = element.getAttribute('data-slide') ?? ''
    const id = rawId.trim()
    if (!id) report('IDが空のスライドがあります。', element, 'data-slide')
    else if (rawId !== id) report(`スライドID「${rawId}」の前後に空白を入れないでください。`, element, 'data-slide', { repairable: true })
    else if (slideIds.has(id)) report(`スライドID「${id}」が重複しています。`, element, 'data-slide')
    slideIds.add(id)
    const notes = element.getAttribute('data-slide-notes')
    if (notes !== null && (notes.length > 5000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(notes))) report('発表者ノートは5000文字以内のテキストにしてください。', element, 'data-slide-notes')
    const transition = element.getAttribute('data-slide-transition')
    if (transition !== null && transition !== 'fade') report('切り替え効果は fade のみ指定できます。', element, 'data-slide-transition')
    const background = element.getAttribute('data-slide-background')
    if (background !== null && !validColor(background)) report('背景色は #RRGGBB で指定してください。', element, 'data-slide-background')
    const backgroundImage = element.getAttribute('data-slide-background-image')
    if (backgroundImage !== null && !validImageDataUri(backgroundImage)) report(imageDataUriError(backgroundImage), element, 'data-slide-background-image', { security: true })
    const originalBackgroundStyle = element.getAttribute('data-editor-background-original-style')
    if ((backgroundImage === null) !== (originalBackgroundStyle === null)) report('背景画像の元スタイルが無効です。', element, 'data-editor-background-original-style')
    if (originalBackgroundStyle !== null) checkStyles(originalBackgroundStyle, (message) => report(message, element, 'data-editor-background-original-style', { security: true }), '背景画像の元スタイル')
    const layout = element.getAttribute('data-editor-layout')
    if (layout !== null && !['blank', 'title', 'title-body', 'two-columns'].includes(layout)) report('レイアウトが無効です。', element, 'data-editor-layout')

    const editables: Slide['editables'] = []
    for (const target of element.querySelectorAll('[data-editable]')) {
      const rawTextId = target.getAttribute('data-editable') ?? ''
      const textId = rawTextId.trim()
      if (!textId) report(`スライド「${id}」にIDが空の編集対象があります。`, target, 'data-editable')
      else if (rawTextId !== textId) report(`編集対象ID「${rawTextId}」の前後に空白を入れないでください。`, target, 'data-editable', { repairable: true })
      else if (editableIds.has(textId)) report(`編集対象ID「${textId}」が重複しています。`, target, 'data-editable')
      editableIds.add(textId)
      if (blockedEditableTags.has(target.tagName)) report(`編集対象「${textId}」は表示用の文字要素にしてください。<${target.tagName.toLowerCase()}> は編集できません。`, target)
      if (!validInlineChildren(target)) report(`編集対象「${textId}」には文字と許可された書式のspanだけを置いてください。`, target, undefined, { security: true })
      if (target.hasAttribute('data-text-autofit') && !['none', 'shrink', 'resize'].includes(target.getAttribute('data-text-autofit') ?? '')) report('文字の自動調整が無効です。', target, 'data-text-autofit')
      if (target.hasAttribute('data-text-list') && !['none', 'bullet', 'number'].includes(target.getAttribute('data-text-list') ?? '')) report('箇条書きの種類が無効です。', target, 'data-text-list')
      for (const attribute of ['data-text-base-font-size', 'data-text-base-height']) {
        const value = target.getAttribute(attribute)
        if (value !== null && (!/^\d+(?:\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 720)) report('文字の自動調整の基準値が無効です。', target, attribute)
      }
      editables.push({ id: textId, text: target.textContent ?? '', tagName: target.tagName })
    }
    const images: Slide['images'] = []
    for (const target of element.querySelectorAll('[data-editable-image]')) {
      const rawImageId = target.getAttribute('data-editable-image') ?? ''
      const imageId = rawImageId.trim()
      if (target.tagName !== 'IMG') report('画像編集IDは <img> に付けてください。', target, 'data-editable-image')
      if (!imageId) report(`スライド「${id}」にIDが空の画像があります。`, target, 'data-editable-image')
      else if (rawImageId !== imageId) report(`画像ID「${rawImageId}」の前後に空白を入れないでください。`, target, 'data-editable-image', { repairable: true })
      else if (imageIds.has(imageId)) report(`画像ID「${imageId}」が重複しています。`, target, 'data-editable-image')
      imageIds.add(imageId)
      const cropOriginal = target.getAttribute('data-image-crop-original')
      const cropValue = target.getAttribute('data-image-crop')
      const cropStyle = target.getAttribute('data-image-crop-style')
      if ((cropOriginal === null) !== (cropValue === null)) report('切り抜きの元画像と範囲を両方指定してください。', target, 'data-image-crop')
      if ((cropOriginal === null) !== (cropStyle === null)) report('切り抜き前の画像スタイルが無効です。', target, 'data-image-crop-style')
      if (cropStyle !== null) checkStyles(cropStyle, (message) => report(message, target, 'data-image-crop-style', { security: true }), '切り抜き前の画像スタイル')
      if (cropOriginal !== null && !validImageDataUri(cropOriginal)) report(imageDataUriError(cropOriginal), target, 'data-image-crop-original', { security: true })
      if (cropValue !== null) {
        const values = cropValue.split(',')
        if (values.length !== 4 || values.some((value) => !/^(?:0|[1-9]\d?)$/.test(value)) || !validImageCrop({ left: Number(values[0]), top: Number(values[1]), right: Number(values[2]), bottom: Number(values[3]) })) report('画像の切り抜き範囲が無効です。', target, 'data-image-crop')
      }
      if (target.tagName === 'IMG') images.push({ id: imageId, src: target.getAttribute('src') ?? '', alt: target.getAttribute('alt') ?? '' })
    }
    const elements: Slide['elements'] = []
    for (const target of element.querySelectorAll('[data-element-id]')) {
      const rawElementId = target.getAttribute('data-element-id') ?? ''
      const elementId = rawElementId.trim()
      if (!elementId) report(`スライド「${id}」にIDが空の要素があります。`, target, 'data-element-id')
      else if (rawElementId !== elementId) report(`要素ID「${rawElementId}」の前後に空白を入れないでください。`, target, 'data-element-id', { repairable: true })
      else if (elementIds.has(elementId)) report(`要素ID「${elementId}」が重複しています。`, target, 'data-element-id')
      if (target.hasAttribute('data-editable') || target.hasAttribute('data-editable-image')) report('文字・編集可能な画像にはdata-element-idを重ねないでください。', target, 'data-element-id')
      if (['STYLE', 'TEMPLATE', 'NOSCRIPT', 'META'].includes(target.tagName)) report('data-element-idは表示用の要素に付けてください。', target, 'data-element-id')
      elementIds.add(elementId)
      const hasShapeAttributes = Array.from(target.attributes).some((attribute) => attribute.name.startsWith('data-shape'))
      const shape = hasShapeAttributes ? readShape(target) : null
      const hasDataObject = target.hasAttribute('data-editor-data-object')
      const dataObject = hasDataObject ? readDataObject(target) : null
      if (hasDataObject && (!dataObject || hasShapeAttributes || target.querySelector('[data-editable],[data-editable-image],[data-element-id],script,iframe,svg,math'))) {
        report('表・グラフは編集可能レイヤー内の有効な静的データ要素にしてください。', target, 'data-editor-data-object', { security: true })
      }
      if (hasShapeAttributes && (!shape || target.tagName !== 'DIV' || !target.closest('[data-editable-layer]') ||
        target.hasAttribute('data-editable') || target.hasAttribute('data-editable-image') || target.children.length > 0)) {
        report('図形は編集可能レイヤー内の子要素を持たない <div data-element-id> に、有効な data-shape / 色 / 線幅を指定してください。', target, 'data-shape')
      }
      elements.push({ id: elementId, tagName: target.tagName, ...(shape ? { shape } : {}), ...(dataObject ? { dataObject } : {}) })
    }
    const layouts: Slide['layouts'] = {}
    const layers = Array.from(element.querySelectorAll('[data-editable-layer]'))
    if (layers.length > 1) report('編集可能レイヤーはスライドごとに1つだけにしてください。', layers[1], 'data-editable-layer')
    for (const layer of layers) {
      if (layer.parentElement !== element || layer.tagName !== 'DIV') report('編集可能レイヤーはスライド直下の <div data-editable-layer> にしてください。', layer, 'data-editable-layer')
      for (const child of layer.children) {
        const target = child.tagName === 'A' && child.children.length === 1 ? child.firstElementChild : child
        if (!target || !geometryKey(target) || (child.tagName === 'A' && Array.from(child.childNodes).some((node) => node !== target && node.textContent?.trim()))) {
          report('編集可能レイヤーの直下にはID付き要素か、それ1つを包むリンクだけを置いてください。', child)
        }
      }
    }
    for (const target of element.querySelectorAll('[data-editor-layout-slot]')) {
      const slot = target.getAttribute('data-editor-layout-slot')
      if (!['title', 'body', 'left', 'right'].includes(slot ?? '') || !target.hasAttribute('data-editable') || !target.parentElement?.hasAttribute('data-editable-layer')) {
        report('レイアウト枠は編集可能レイヤー直下のテキストに指定してください。', target, 'data-editor-layout-slot')
      }
    }
    for (const target of element.querySelectorAll('[data-layout-x], [data-layout-y], [data-layout-width], [data-layout-height]')) {
      const layer = target.closest('[data-editable-layer]')
      const direct = layer && (target.parentElement === layer || target.parentElement?.tagName === 'A' && target.parentElement.parentElement === layer)
      const key = geometryKey(target)
      if (!direct || !key || !readGeometry(target)) {
        report('座標は編集可能レイヤー直下のID付き要素に、data-layout-x / data-layout-y / data-layout-width / data-layout-height の4値（スライド内のpx）で指定してください。', target, 'data-layout-x')
      } else layouts[key] = readGeometry(target)!
    }
    for (const layer of layers) {
      for (const child of layer.children) {
        const target = child.tagName === 'A' ? child.firstElementChild : child
        if (target && !geometryAttributes.every((attribute) => target.hasAttribute(attribute))) report('レイヤー内の要素には4つの座標属性が必要です。', target)
      }
    }
    slides.push({ id, editables, images, elements, layouts, ...(notes ? { notes } : {}), ...(transition === 'fade' ? { transition } : {}), ...(background ? { background } : {}), ...(backgroundImage ? { backgroundImage } : {}), ...(layout ? { layout: layout as Slide['layout'] } : {}) })
  }
  if (deckRoot && doc.querySelectorAll('[data-editable]').length !== slides.reduce((sum, slide) => sum + slide.editables.length, 0)) {
    report('編集対象はスライドの中に置いてください。', Array.from(doc.querySelectorAll('[data-editable]')).find((el) => !deckRoot?.contains(el)))
  }
  if (doc.querySelectorAll('[data-editable-image]').length !== slides.reduce((sum, slide) => sum + slide.images.length, 0)) {
    report('画像編集対象はスライドの中の <img> に置いてください。', Array.from(doc.querySelectorAll('[data-editable-image]')).find((el) => !deckRoot?.contains(el)))
  }
  if (doc.querySelectorAll('[data-element-id]').length !== slides.reduce((sum, slide) => sum + slide.elements.length, 0)) {
    report('要素IDはスライドの中に置いてください。', Array.from(doc.querySelectorAll('[data-element-id]')).find((el) => !deckRoot?.contains(el)))
  }
  for (const target of doc.querySelectorAll('[data-editable-layer], [data-layout-x], [data-layout-y], [data-layout-width], [data-layout-height]')) {
    if (!slideElements.some((slide) => slide.contains(target))) report('編集可能レイヤーと座標はスライド内に置いてください。', target)
  }
  for (const target of doc.querySelectorAll('[data-shape], [data-shape-fill], [data-shape-stroke], [data-shape-stroke-width]')) {
    if (!target.hasAttribute('data-element-id') || !slideElements.some((slide) => slide.contains(target))) report('図形の属性はスライド内のID付き要素に付けてください。', target, 'data-shape')
  }
  for (const target of doc.querySelectorAll('[data-editor-data-object]')) {
    if (!target.hasAttribute('data-element-id') || !slideElements.some((slide) => slide.contains(target))) report('表・グラフはスライド内のID付き要素に指定してください。', target, 'data-editor-data-object')
  }
  for (const target of doc.querySelectorAll('[data-slide-background]')) {
    if (!slideElements.includes(target as Element)) report('背景色はスライドに指定してください。', target, 'data-slide-background')
  }
  for (const target of doc.querySelectorAll('[data-slide-notes], [data-slide-transition]')) {
    if (!slideElements.includes(target as Element)) report('発表者ノートと切り替え効果はスライドに指定してください。', target)
  }
  for (const target of doc.querySelectorAll('[data-slide-background-image], [data-editor-background-original-style], [data-editor-layout]')) {
    if (!slideElements.includes(target as Element)) report('背景画像とレイアウトはスライドに指定してください。', target)
  }
  for (const target of doc.querySelectorAll('[data-editor-layout-slot]')) {
    if (!slideElements.some((slide) => slide.contains(target))) report('レイアウト枠はスライド内に指定してください。', target, 'data-editor-layout-slot')
  }
  for (const image of doc.querySelectorAll('img')) {
    const src = image.getAttribute('src') ?? ''
    if (!validImageDataUri(src)) report(imageDataUriError(src), image, 'src', { security: true })
  }

  if (diagnostics.length > 0) return { ok: false, diagnostics, errors: [...new Set(diagnostics.map((item) => item.message))] }
  const deck: Deck = { source, title: doc.title || '名称未設定のプレゼンテーション', slides, comments: [] }
  try { deck.comments = readComments(doc, deck) } catch (error) {
    report(error instanceof Error ? error.message : 'コメントを読み込めません。', doc.querySelector('meta[name="slide-editor-comments"]'))
    return { ok: false, diagnostics, errors: diagnostics.map((item) => item.message) }
  }
  return { ok: true, deck }
}
