import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'

const valid = `<!doctype html><html><head><title>Test</title><style>section{width:1280px;height:720px}</style></head><body><main data-slide-deck><section data-slide="one"><h1 data-editable="title">Hello</h1></section><section data-slide="two"><p data-editable="body">World</p></section></main></body></html>`

describe('parseDeck', () => {
  it('extracts ordered slides and editable text', () => {
    const result = parseDeck(valid)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.deck.title).toBe('Test')
    expect(result.deck.slides.map((slide) => slide.id)).toEqual(['one', 'two'])
    expect(result.deck.slides[0].editables[0]).toEqual({ id: 'title', text: 'Hello', tagName: 'H1' })
  })

  it.each([
    ['duplicate slide ID', valid.replace('data-slide="two"', 'data-slide="one"')],
    ['duplicate text ID', valid.replace('data-editable="body"', 'data-editable="title"')],
    ['missing slide ID', valid.replace('data-slide="two"', 'data-slide=""')],
    ['spaced slide ID', valid.replace('data-slide="two"', 'data-slide=" two "')],
    ['spaced text ID', valid.replace('data-editable="body"', 'data-editable=" body "')],
    ['nested editable', valid.replace('Hello</h1>', '<b>Hello</b></h1>')],
    ['script', valid.replace('</body>', '<script>alert(1)</script></body>')],
    ['event handler', valid.replace('<h1 data-editable', '<h1 onclick="alert(1)" data-editable')],
    ['external image', valid.replace('</body>', '<img src="https://example.com/image.png"></body>')],
    ['external body background', valid.replace('<body>', '<body background="https://example.com/tracker.png">')],
    ['external table background', valid.replace('<h1 data-editable', '<table background="https://example.com/tracker.png"><tr><td>Cell</td></tr></table><h1 data-editable')],
    ['external manifest', valid.replace('<html>', '<html manifest="https://example.com/cache.appcache">')],
    ['legacy image source', valid.replace('</body>', '<img lowsrc="https://example.com/tracker.png"></body>')],
    ['link ping', valid.replace('Hello</h1>', 'Hello</h1><a href="#local" ping="https://example.com/tracker">Link</a>')],
    ['external CSS URL', valid.replace('</style>', 'body{background:url(https://example.com/a.png)}</style>')],
    ['mixed srcset', valid.replace('</body>', '<img srcset="data:image/png;base64,AA 1x, https://example.com/a.png 2x"></body>')],
    ['slide outside deck', valid.replace('</body>', '<section data-slide="outside"></section></body>')],
    ['editable style', valid.replace('<h1 data-editable="title">Hello</h1>', '<style data-editable="title">h1{color:red}</style>')],
  ])('rejects %s', (_label, html) => {
    const result = parseDeck(html)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.length).toBeGreaterThan(0)
  })
})
