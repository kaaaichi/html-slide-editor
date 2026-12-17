import { afterEach, describe, expect, it } from 'vitest'
import { auditSlide, contrastRatio } from './accessibility'

afterEach(() => { document.body.innerHTML = '' })

describe('slide accessibility audit', () => {
  it('uses DOM reading order, including images without editor IDs, and identifies missing alt text', () => {
    document.body.innerHTML = `<main><section data-slide="one" style="background: white">
      <p data-editable="second" style="color:black">Second visually</p>
      <img src="data:image/png;base64,abc" alt="" data-editable-image="photo">
      <h1 data-editable="first" style="color:black">First visually</h1>
      <img src="data:image/png;base64,abc" alt="Chart">
    </section></main>`
    const audit = auditSlide(document, 'one')
    expect(audit.order.map((item) => item.label)).toEqual(['Second visually', '代替テキストなしの画像', 'First visually', 'Chart'])
    expect(audit.issues).toEqual([{ message: expect.stringContaining('photo'), key: 'image:photo' }])
  })

  it('flags low contrast with WCAG normal and large text thresholds', () => {
    document.body.innerHTML = `<section data-slide="one" style="background: white">
      <p data-editable="small" style="color: rgb(180, 180, 180); font-size:16px">Small text</p>
      <h1 data-editable="large" style="color: rgb(150, 150, 150); font-size:30px">Large text</h1>
      <p data-editable="safe" style="color: black; font-size:16px">Safe text</p>
    </section>`
    const audit = auditSlide(document, 'one')
    expect(audit.issues.map((issue) => issue.key)).toEqual(['text:small', 'text:large'])
    expect(audit.skippedContrast).toBe(0)
    expect(contrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)')).toBe(21)
  })
})
