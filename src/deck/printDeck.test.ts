import { describe, expect, it } from 'vitest'
import sampleDeck from '../../examples/sample-deck.html?raw'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { printDocument } from './printDeck'

describe('PDF print document', () => {
  it('prints current edits as one full-colour page per slide without editor UI', () => {
    const parsed = parseDeck(sampleDeck)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const html = serializeDeck(parsed.deck, { 'cover-title': '印刷するタイトル' }, {}, {}, [
      { slideId: 'cover', kind: 'slide', text: '編集者だけのコメント' },
    ])
    const output = printDocument(html)
    const doc = new DOMParser().parseFromString(output, 'text/html')
    expect(doc.querySelectorAll('[data-slide]')).toHaveLength(3)
    expect(doc.querySelector('[data-editable="cover-title"]')?.textContent).toBe('印刷するタイトル')
    expect(doc.querySelector('[data-slide] .comments-panel')).toBeNull()
    expect(doc.body.textContent).not.toContain('編集者だけのコメント')
    expect(doc.querySelector('meta[name="slide-editor-comments"]')).not.toBeNull()
    expect(doc.querySelector('[data-slide-editor-print-guide]')?.textContent).toContain('PDFに保存')
    expect(doc.querySelector('[data-slide-editor-print-guide]')?.textContent).toContain('ブラウザの印刷処理に依存')
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toContain("script-src 'none'")
    const css = doc.querySelector('[data-slide-editor-print]')?.textContent ?? ''
    expect(css).toContain('@page { size: 13.333333in 7.5in; margin: 0; }')
    expect(css).toContain('print-color-adjust: exact')
    expect(css).toContain('break-after: page')
    expect(css).toContain('[data-slide]:last-child { break-after: auto')
    expect(css).toContain('[data-slide-editor-print-guide] { display: none !important; }')
  })

  it('keeps embedded font CSS and image data unchanged', () => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg=='
    const source = `<!doctype html><html><head><style>@font-face{font-family:DeckFont;src:url(data:font/woff2;base64,d09GMgABAAAA)}</style></head><body><main data-slide-deck><section data-slide="one"><img src="${image}"></section></main></body></html>`
    const doc = new DOMParser().parseFromString(printDocument(source), 'text/html')
    expect(doc.querySelector('style')?.textContent).toContain('data:font/woff2;base64,d09GMgABAAAA')
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(image)
  })
})
