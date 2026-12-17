import type { Deck, EditorChanges, Geometry, ShapeAppearance, SlideComment, TextFormat } from './types'
import { getText } from './editorModel'
import { getGeometry, validGeometry } from './geometry'
import { validImageDataUri } from './images'
import { validColor } from './appearance'
import { sourceFormat, validFormatValue, type FormatProperty } from './formatting'

export type PartialField = 'text' | 'format' | 'image' | 'shape' | 'geometry'
export type PartialTarget = { slideId: string; kind: 'text' | 'image' | 'element'; targetId: string; field: PartialField }
export type PartialRequest = { target: PartialTarget; before: string; prompt: string }
export type PartialProposal = PartialTarget & { value: string | TextFormat | ShapeAppearance | Geometry }

function imageDescription(src: string, alt: string): string {
  const type = /^data:([^;]+);/.exec(src)?.[1] ?? '不明な形式'
  return `画像: ${type}、データURI ${src.length}文字、代替テキスト: ${alt || 'なし'}`
}

export function currentPartialValue(deck: Deck, changes: EditorChanges, target: PartialTarget): string {
  const slide = deck.slides.find((item) => item.id === target.slideId)
  if (!slide) throw new Error('対象のスライドが見つかりません。')
  if (target.field === 'text' && target.kind === 'text' && slide.editables.some((item) => item.id === target.targetId)) {
    return getText(deck, changes.texts, target.targetId)
  }
  if (target.field === 'format' && target.kind === 'text' && slide.editables.some((item) => item.id === target.targetId)) {
    return JSON.stringify({ ...sourceFormat(deck, target.targetId), ...changes.formats[target.targetId] })
  }
  if (target.field === 'image' && target.kind === 'image') {
    const image = slide.images.find((item) => item.id === target.targetId)
    if (image) return changes.images[image.id] ?? image.src
  }
  if (target.field === 'shape' && target.kind === 'element') {
    const shape = slide.elements.find((item) => item.id === target.targetId)?.shape
    if (shape) return JSON.stringify(shape)
  }
  if (target.field === 'geometry' &&
    ({ text: slide.editables, image: slide.images, element: slide.elements })[target.kind].some((item) => item.id === target.targetId)) {
    const geometry = getGeometry(deck, changes.geometry, `${target.kind}:${target.targetId}`)
    if (geometry) return JSON.stringify(geometry)
  }
  throw new Error('この対象では指定した種類の修正ができません。')
}

export function createPartialRequest(deck: Deck, changes: EditorChanges, target: PartialTarget, instruction: string, comments: SlideComment[]): PartialRequest {
  if (!instruction.trim()) throw new Error('修正してほしい内容を入力してください。')
  const before = currentPartialValue(deck, changes, target)
  const image = target.kind === 'image' ? deck.slides.find((slide) => slide.id === target.slideId)?.images.find((item) => item.id === target.targetId) : undefined
  const current = target.field === 'image' ? imageDescription(before, image?.alt ?? '') : before
  const relatedComments = comments.filter((item) => item.slideId === target.slideId && (item.kind === 'slide' || item.kind === target.kind && item.targetId === target.targetId))
  const commentText = relatedComments.length ? `\n関連コメント:\n${relatedComments.map((item) => `- ${item.kind === 'slide' ? 'スライド' : '対象'}: ${item.text}`).join('\n')}` : ''
  const selector = { text: 'data-editable', image: 'data-editable-image', element: 'data-element-id' }[target.kind]
  const valueRule = target.field === 'text' ? 'value は変更後の文字列です。' : target.field === 'format' ? 'value は変更する書式だけを含むオブジェクトです。fontSize は1〜300px、color は#RRGGBB、fontWeight はnormal/bold、textAlign はleft/center/right/justify、fontFamily は画面の候補、fontStyle はnormal/italic、textDecoration はnone/underline、lineHeight は1〜2、padding は0〜99px、autofit はnone/shrink/resize、listStyle はnone/bullet/numberです。' : target.field === 'image' ? 'value は PNG/JPEG/GIF/WebP/AVIF の5 MiB以下のbase64データURIです。画像を生成できない場合は提案を返さないでください。' : target.field === 'shape' ? 'value は kind（rectangle/ellipse/line）, fill, stroke（#RRGGBB）, strokeWidth（0〜40、lineは1以上）を持つオブジェクトです。' : 'value は x, y, width, height を持つ数値オブジェクトです。1280×720の範囲内に収めてください。'
  const prompt = `添付するHTMLスライドの選択対象だけについて修正案を作ってください。HTML全体やJavaScriptコードは返さず、次の形式のJSONオブジェクト1個だけを返してください。実際の適用は利用者が確認して行います。\n\n対象: [data-slide=${JSON.stringify(target.slideId)}] [${selector}=${JSON.stringify(target.targetId)}]\n修正する項目: ${target.field}\n現在値: ${current}${commentText}\n依頼: ${instruction.trim()}\n\nJSON形式: ${JSON.stringify({ ...target, value: target.field === 'text' ? '変更後の文字' : target.field === 'format' ? { fontSize: '48px' } : target.field === 'image' ? 'data:image/png;base64,...' : target.field === 'shape' ? { kind: 'rectangle', fill: '#ffffff', stroke: '#000000', strokeWidth: 1 } : { x: 0, y: 0, width: 100, height: 100 } })}\n${valueRule}\n対象IDと項目は変えず、指定した箇所以外を変更しないでください。HTML本文は必要に応じて別途添付します。`
  return { target, before, prompt }
}

export function parsePartialProposal(raw: string, request: PartialRequest): PartialProposal {
  let value: unknown
  try { value = JSON.parse(raw.trim()) } catch { throw new Error('変更案はJSONオブジェクトで貼り付けてください。') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('変更案の形式が無効です。')
  const item = value as Record<string, unknown>
  if (Object.keys(item).sort().join(',') !== 'field,kind,slideId,targetId,value' ||
    item.slideId !== request.target.slideId || item.kind !== request.target.kind ||
    item.targetId !== request.target.targetId || item.field !== request.target.field) throw new Error('変更案の対象IDまたは項目が依頼と一致しません。')
  const field = request.target.field
  if (field === 'text' && typeof item.value !== 'string') throw new Error('文字の変更案は文字列で指定してください。')
  if (field === 'format') {
    const format = item.value as Record<string, unknown> | null
    if (!format || typeof format !== 'object' || Array.isArray(format) || Object.keys(format).length === 0 ||
      !Object.entries(format).every(([key, setting]) => ['fontSize', 'color', 'fontWeight', 'textAlign', 'fontFamily', 'fontStyle', 'textDecoration', 'lineHeight', 'padding', 'autofit', 'listStyle'].includes(key) && typeof setting === 'string' && validFormatValue(key as FormatProperty, setting))) throw new Error('書式の変更案が無効です。')
  }
  if (field === 'image' && (typeof item.value !== 'string' || !validImageDataUri(item.value))) throw new Error('画像は有効な5 MiB以下のデータURIで指定してください。')
  if (field === 'shape') {
    const shape = item.value as Record<string, unknown> | null
    if (!shape || typeof shape !== 'object' || Array.isArray(shape) || Object.keys(shape).sort().join(',') !== 'fill,kind,stroke,strokeWidth') throw new Error('図形の変更案が無効です。')
    if (!['rectangle', 'ellipse', 'line'].includes(shape.kind as string) || typeof shape.fill !== 'string' || !validColor(shape.fill) ||
      typeof shape.stroke !== 'string' || !validColor(shape.stroke) || typeof shape.strokeWidth !== 'number' ||
      !Number.isInteger(shape.strokeWidth) || shape.strokeWidth < (shape.kind === 'line' ? 1 : 0) || shape.strokeWidth > 40) throw new Error('図形の変更案が無効です。')
  }
  if (field === 'geometry' && (!item.value || typeof item.value !== 'object' || Array.isArray(item.value) ||
    Object.keys(item.value).sort().join(',') !== 'height,width,x,y' || !validGeometry(item.value))) throw new Error('位置・大きさがスライドの範囲外です。')
  return { ...request.target, value: item.value as PartialProposal['value'] }
}

export function proposalSummary(proposal: PartialProposal): string {
  return proposal.field === 'image' ? imageDescription(proposal.value as string, '') :
    typeof proposal.value === 'string' ? proposal.value : JSON.stringify(proposal.value, null, 2)
}
