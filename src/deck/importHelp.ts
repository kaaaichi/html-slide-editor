import { parseDeck } from './parseDeck'
import { sourceLocations } from './sourceLocations'
import type { Diagnostic } from './types'

export function repairWhitespaceIds(source: string): string | null {
  const initial = parseDeck(source)
  if (initial.ok || initial.diagnostics.some((item) => !item.repairable || item.security)) return null
  const doc = new DOMParser().parseFromString(source, 'text/html')
  const locations = sourceLocations(source, doc)
  const changes: { start: number; end: number; text: string }[] = []
  for (const attr of ['data-slide', 'data-editable', 'data-editable-image', 'data-element-id']) {
    const seen = new Set<string>()
    for (const element of doc.querySelectorAll(`[${attr}]`)) {
      const raw = element.getAttribute(attr) ?? ''
      const id = raw.trim()
      if (!id || seen.has(id)) return null
      seen.add(id)
      if (id === raw) continue
      const point = locations.get(element)?.sourceCodeLocation?.attrs?.[attr]
      if (!point) return null
      const encoded = id.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
      changes.push({ start: point.startOffset, end: point.endOffset, text: `${attr}="${encoded}"` })
    }
  }
  if (!changes.length) return null
  let fixed = source
  for (const change of changes.sort((a, b) => b.start - a.start)) {
    fixed = fixed.slice(0, change.start) + change.text + fixed.slice(change.end)
  }
  return parseDeck(fixed).ok ? fixed : null
}

export function aiRepairPrompt(diagnostics: Diagnostic[]): string {
  const problems = diagnostics.map((item, index) =>
    `${index + 1}. ${item.line ? `${item.line}行${item.column ? `${item.column}列` : ''}、` : ''}${item.location}: ${item.message}`,
  ).join('\n')
  return `添付するHTMLスライドを、以下の読み込み診断に従って修正してください。元の内容・レイアウト・IDは必要な箇所以外変更せず、修正済みの単一HTMLファイル全体を返してください。\n\n診断:\n${problems}\n\n必須形式:\n- <main data-slide-deck> を1つ置き、直下に一意の data-slide IDを持つ <section> を並べる。\n- 各ページは1280×720px。表示文字には一意の data-editable IDを付け、子要素を入れない。差し替える画像には一意の data-editable-image IDを付ける。文字以外のコメント対象には一意の data-element-id を付ける。\n- 位置・大きさを編集する要素だけ、スライド直下の <div data-editable-layer> に置く。対象はID付き要素か、それ1つを包むリンクとし、対象自身に data-layout-x / data-layout-y / data-layout-width / data-layout-height の4つのスライド内px値を付ける。\n- CSSはHTML内の <style> に置く。画像は5 MiB以下のPNG・JPEG・GIF・WebP・AVIFのbase64データURIとし、フォントもデータURIで埋め込む。\n- JavaScript、イベント属性、外部URL・外部ファイル参照を含めない。\n\nHTML本文は別途添付します。`
}
