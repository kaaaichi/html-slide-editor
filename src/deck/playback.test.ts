import { describe, expect, it } from 'vitest'
import { parseDeck } from './parseDeck'
import { preparePlayback } from './playback'
import { serializeDeck, setEdit } from './editorModel'
import animatedDeck from '../../examples/animated-deck.html?raw'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PlaybackFrame from '../components/PlaybackFrame'

const base = '<!doctype html><html><head><title>Demo</title><style>section{width:1280px;height:720px}</style></head><body><main data-slide-deck><section data-slide="one"><h1 data-editable="heading">Hello</h1></section><section data-slide="two">Next</section></main></body></html>'

describe('isolated playback preparation', () => {
  it('keeps executable content out of the editor while preparing a script-only sandbox document', () => {
    const source = base.replace('Hello', 'Hello').replace('</body>', '<script>document.body.dataset.ran = "yes"</script></body>')
    expect(parseDeck(source).ok).toBe(false)
    const prepared = preparePlayback(source)
    expect(prepared.slides.map((slide) => slide.id)).toEqual(['one', 'two'])
    expect(prepared.slides[0].document).toContain('document.body.dataset.ran')
    expect(prepared.slides[0].document).toContain("connect-src 'none'")
    expect(prepared.slides[0].document).not.toContain('navigate-to')
    expect(prepared.slides[1].document).toContain('data-playback-hidden=""')
  })

  it.each([
    ['external script', '<script src="https://example.com/a.js"></script>'],
    ['module script', '<script type="module">import x from "x"</script>'],
    ['external image', '<img src="https://example.com/a.png">'],
    ['javascript URL', '<a href="javascript:alert(1)">Go</a>'],
    ['nested frame', '<iframe srcdoc="Hello"></iframe>'],
    ['refresh', '<meta http-equiv="refresh" content="0;url=https://example.com">'],
  ])('rejects %s', (_label, fragment) => {
    expect(() => preparePlayback(base.replace('</body>', `${fragment}</body>`))).toThrow()
  })

  it('disables external links only in the playback document', () => {
    const source = base.replace('</body>', '<a href="https://example.com" target="_blank">Go</a></body>')
    const prepared = preparePlayback(source)
    expect(prepared.editableSource).toContain('href="https://example.com"')
    expect(prepared.slides[0].document).not.toContain('href="https://example.com"')
  })

  it('allows inline handlers only in playback', () => {
    const source = base.replace('<h1 data-editable="heading"', '<h1 onanimationend="this.dataset.done=1" data-editable="heading"')
    expect(parseDeck(source).ok).toBe(false)
    expect(preparePlayback(source).slides[0].document).toContain('onanimationend=')
  })

  it('round trips an animated deck through static text editing and executable export', () => {
    const prepared = preparePlayback(animatedDeck)
    const edit = parseDeck(prepared.editableSource)
    expect(edit.ok).toBe(true)
    if (!edit.ok) return
    const edits = setEdit(edit.deck, {}, 'intro-title', '編集後のタイトル')
    const output = serializeDeck({ ...edit.deck, source: animatedDeck }, edits)
    const reopened = preparePlayback(output)
    expect(reopened.slides[0].document).toContain('編集後のタイトル')
    expect(reopened.slides[0].document).toContain('count.textContent')
    expect(parseDeck(reopened.editableSource).ok).toBe(true)
    expect(parseDeck(base).ok).toBe(true)
  })

  it('renders executable HTML in an opaque-origin iframe without parent access tokens', () => {
    const markup = renderToStaticMarkup(createElement(PlaybackFrame, { source: '<script>1</script>', slideId: 'one', onNavigation: () => {} }))
    const frame = new DOMParser().parseFromString(markup, 'text/html').querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.hasAttribute('allow')).toBe(false)
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
  })
})
