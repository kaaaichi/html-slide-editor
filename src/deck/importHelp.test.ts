import { describe, expect, it } from 'vitest'
import { aiRepairPrompt, repairWhitespaceIds } from './importHelp'
import { parseDeck } from './parseDeck'

const valid = `<!doctype html>
<html><head><style>section{width:1280px;height:720px}</style></head><body>
<main data-slide-deck>
  <section data-slide="one"><h1 data-editable="title">Hello</h1></section>
  <section data-slide="two"><p data-editable="body">World</p></section>
</main></body></html>`

describe('import diagnostics and repair', () => {
  it('reports the exact source line and attribute column for an invalid ID', () => {
    const result = parseDeck(valid.replace('data-slide="two"', 'data-slide=" one "'))
    expect(result.ok).toBe(false)
    if (result.ok) return
    const issue = result.diagnostics.find((item) => item.message.includes('前後に空白'))
    expect(issue).toMatchObject({ line: 5, column: 12, repairable: true })
    expect(issue?.location).toContain('section')
    expect(aiRepairPrompt(result.diagnostics)).toContain('5行12列')
    expect(aiRepairPrompt(result.diagnostics)).toContain('JavaScript、イベント属性、外部URL')
  })

  it('trims only ID attributes and yields a valid deck', () => {
    const source = valid.replace('data-slide="two"', 'data-slide = " two "').replace('data-editable="body"', "data-editable=' body '")
    const repaired = repairWhitespaceIds(source)
    expect(repaired).not.toBeNull()
    expect(repaired).toContain('data-slide="two"')
    expect(repaired).toContain('data-editable="body"')
    expect(repaired).toContain('<p data-editable="body">World</p>')
    expect(parseDeck(repaired ?? '').ok).toBe(true)
  })

  it('withholds repair when a trimmed ID collides or unsafe content is present', () => {
    expect(repairWhitespaceIds(valid.replace('data-slide="two"', 'data-slide=" one "'))).toBeNull()
    const unsafe = valid.replace('data-slide="two"', 'data-slide=" two "').replace('</body>', '<script>alert(1)</script></body>')
    expect(repairWhitespaceIds(unsafe)).toBeNull()
    const result = parseDeck(unsafe)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.diagnostics.find((item) => item.security)).toMatchObject({ line: 6 })
  })
})
