import { describe, expect, it } from 'vitest'
import { detectLegacyImport, convertLegacyImport } from './legacyImport'
import { parseDeck } from './parseDeck'
import { serializeDeck, setEdit } from './editorModel'

const legacy = `<!doctype html><html><head><title>Old deck</title><style>.slide{color:#123456}</style></head><body><main><section class="slide"><h1>Intro</h1><p>First line</p></section><section class="slide"><h2>Next</h2><p>Second line</p></section></main></body></html>`

function convert(source: string) {
  const analysis = detectLegacyImport(source)
  return { analysis, html: convertLegacyImport(analysis, analysis.slides.filter((slide) => slide.suggested).map((slide) => slide.id), analysis.slides.filter((slide) => slide.suggested).flatMap((slide) => slide.texts.map((text) => text.id))) }
}

describe('legacy HTML import', () => {
  it('detects pages and text, supports manual exclusions, and round trips edited HTML', () => {
    const analysis = detectLegacyImport(legacy)
    expect(analysis.slides.filter((slide) => slide.suggested).map((slide) => slide.label)).toEqual(['Intro', 'Next'])
    const html = convertLegacyImport(analysis, [analysis.slides[1].id], [analysis.slides[1].texts[0].id])
    const result = parseDeck(html)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.deck.slides).toHaveLength(1)
    expect(result.deck.slides[0].editables).toHaveLength(1)
    const edited = serializeDeck(result.deck, setEdit(result.deck, {}, result.deck.slides[0].editables[0].id, 'Changed'))
    const reloaded = parseDeck(edited)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(reloaded.deck.slides[0].editables[0].text).toBe('Changed')
    expect(edited).toContain('.slide{color:#123456}')
  })

  it('offers a whole-document alternative when page detection is wrong', () => {
    const analysis = detectLegacyImport(legacy)
    const whole = analysis.slides.find((slide) => !slide.suggested && slide.element.tagName === 'BODY')
    expect(whole).toBeDefined()
    expect(() => convertLegacyImport(analysis, [analysis.slides[0].id, whole!.id], [])).toThrow('重なるページ候補')
    expect(parseDeck(convertLegacyImport(analysis, [whole!.id], whole!.texts.map((text) => text.id))).ok).toBe(true)
  })

  it('falls back to one page when there are no page markers', () => {
    const { analysis, html } = convert('<html><body><h1>Standalone</h1><p>Body</p></body></html>')
    expect(analysis.slides).toHaveLength(1)
    expect(analysis.warnings).toContain('ページ境界が見つからないため、本文全体を1ページの候補にしました。')
    expect(parseDeck(html).ok).toBe(true)
  })

  it('keeps a selected text-only page root editable', () => {
    const analysis = detectLegacyImport('<html><body><div class="slide">One line</div></body></html>')
    expect(analysis.slides[0].texts).toHaveLength(1)
    const html = convertLegacyImport(analysis, [analysis.slides[0].id], [analysis.slides[0].texts[0].id])
    const result = parseDeck(html)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.deck.slides[0].editables.map((text) => text.text)).toEqual(['One line'])
  })

  it('removes execution, external resources, and unsafe attributes from converted source', () => {
    const source = `<html><head><style>@import url(https://evil.example/a.css);</style><style>.x{background:image-set("https://evil.example/b.png")}</style></head><body><article><h1 onclick="alert(1)">Safe</h1><script>alert(1)</script><iframe src="https://evil.example/"></iframe><img src="https://evil.example/a.png"><p style="background:url(https://evil.example/b.png)">Text</p></article></body></html>`
    const { analysis, html } = convert(source)
    expect(analysis.warnings.length).toBeGreaterThan(0)
    expect(html).not.toMatch(/evil\.example|<script|<iframe|onclick|@import/)
    expect(parseDeck(html).ok).toBe(true)
  })

  it('preserves an embedded image without external dependencies', () => {
    const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
    const { html } = convert(`<html><body><section><h1>Image</h1><img src="${image}" alt="dot"></section></body></html>`)
    expect(html).toContain(image)
    expect(parseDeck(html).ok).toBe(true)
  })
})
