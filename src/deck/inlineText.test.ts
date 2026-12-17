import { describe, expect, it } from 'vitest'
import { editInlineSource, replaceInlineSourceText } from './inlineText'
import { parseDeck } from './parseDeck'
import { serializeDeck } from './editorModel'
import { setFormat } from './formatting'

const html = '<!doctype html><html><head></head><body><main data-slide-deck><section data-slide="s"><div data-editable-layer><div data-editable="t" data-layout-x="20" data-layout-y="20" data-layout-width="300" data-layout-height="90" style="font-size:36px">Hello\nWorld</div></div></section></main></body></html>'

describe('inline text format', () => {
  it('round trips a selected range and preserves it across plain text edits', () => {
    const rich = editInlineSource(html, 't', 1, 4, 'fontStyle', 'italic')!
    const parsed = parseDeck(rich)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const saved = serializeDeck(parsed.deck, { t: 'Hello!\nWorld' })
    const target = new DOMParser().parseFromString(saved, 'text/html').querySelector('[data-editable="t"]')!
    expect(target.textContent).toBe('Hello!\nWorld')
    expect(target.querySelector('span')?.textContent).toBe('ell')
    expect(target.querySelector('span')?.getAttribute('style')).toContain('font-style: italic')
    const reopened = parseDeck(saved)
    expect(reopened.ok).toBe(true)
    const changed = replaceInlineSourceText(saved, 't', 'Hello!!\nWorld')!
    expect(new DOMParser().parseFromString(changed, 'text/html').querySelector('[data-editable="t"]')?.textContent).toBe('Hello!!\nWorld')
  })

  it('rejects markup and CSS outside the inline allowlist', () => {
    expect(parseDeck(html.replace('Hello', '<span style="color:red;background:url(https://evil.test)">Hello</span>')).ok).toBe(false)
    expect(parseDeck(html.replace('Hello', '<img src="x">Hello')).ok).toBe(false)
    expect(parseDeck(html.replace('Hello', '<span onclick="alert(1)" style="font-style:italic">Hello</span>')).ok).toBe(false)
    expect(editInlineSource(html, 't', 0, 5, 'fontFamily', 'url(https://evil.test)')).toBeNull()
    const family = editInlineSource(html, 't', 0, 5, 'fontFamily', 'Times New Roman')!
    expect(parseDeck(family).ok).toBe(true)
    const colored = editInlineSource(html, 't', 0, 5, 'color', '#123abc')!
    expect(parseDeck(colored).ok).toBe(true)
  })

  it('exports list markers, spacing, padding and both fitting modes', () => {
    const parsed = parseDeck(html)
    if (!parsed.ok) throw new Error('fixture invalid')
    let formats = setFormat(parsed.deck, {}, 't', 'listStyle', 'bullet')
    formats = setFormat(parsed.deck, formats, 't', 'lineHeight', '1.5')
    formats = setFormat(parsed.deck, formats, 't', 'padding', '8px')
    formats = setFormat(parsed.deck, formats, 't', 'autofit', 'shrink')
    const output = serializeDeck(parsed.deck, {}, formats)
    const target = new DOMParser().parseFromString(output, 'text/html').querySelector<HTMLElement>('[data-editable="t"]')!
    expect(target.textContent).toBe('• Hello\n• World')
    expect(target.style.lineHeight).toBe('1.5')
    expect(target.style.padding).toBe('8px')
    expect(target.getAttribute('data-text-autofit')).toBe('shrink')
    expect(parseDeck(output).ok).toBe(true)
    formats = setFormat(parsed.deck, formats, 't', 'autofit', 'resize')
    const resized = new DOMParser().parseFromString(serializeDeck(parsed.deck, {}, formats), 'text/html').querySelector('[data-editable="t"]')!
    expect(Number(resized.getAttribute('data-layout-height'))).toBeGreaterThanOrEqual(90)
    formats = setFormat(parsed.deck, formats, 't', 'fontSize', '42px')
    formats = setFormat(parsed.deck, formats, 't', 'autofit', 'none')
    const reset = new DOMParser().parseFromString(serializeDeck(parsed.deck, {}, formats), 'text/html').querySelector<HTMLElement>('[data-editable="t"]')!
    expect(reset.style.fontSize).toBe('42px')
  })
})
