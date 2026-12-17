import html2canvas from 'html2canvas'

function imageLoaded(image: HTMLImageElement): Promise<void> {
  if (image.complete) return image.naturalWidth ? Promise.resolve() : Promise.reject(new Error('画像を読み込めませんでした。'))
  return new Promise((resolve, reject) => {
    image.addEventListener('load', () => resolve(), { once: true })
    image.addEventListener('error', () => reject(new Error('画像を読み込めませんでした。')), { once: true })
  })
}

/** Capture the validated static preview only; the editor never executes source scripts here. */
export async function slidePng(doc: Document, slideId: string): Promise<{ blob: Blob; substitutedFonts: boolean }> {
  const slide = Array.from(doc.querySelectorAll<HTMLElement>('section[data-slide]')).find((item) => item.dataset.slide === slideId)
  if (!slide) throw new Error('現在のスライドを表示してから書き出してください。')
  await doc.fonts.ready
  await Promise.all(Array.from(slide.querySelectorAll('img')).map(imageLoaded))
  const embeddedFamilies = new Set(Array.from(doc.fonts, (font) => font.family.replace(/^['"]|['"]$/g, '').toLowerCase()))
  let substitutedFonts = false
  const canvas = await html2canvas(slide, {
    backgroundColor: '#ffffff',
    scale: 2,
    width: 1280,
    height: 720,
    useCORS: false,
    allowTaint: false,
    logging: false,
    onclone: (clone) => {
      clone.querySelectorAll('.slide-editor-selected,.slide-editor-guide,[aria-label="選択要素のサイズ変更"]').forEach((element) => {
        element.classList.remove('slide-editor-selected')
        if (element.matches('.slide-editor-guide,[aria-label="選択要素のサイズ変更"]')) element.remove()
      })
      const selected = Array.from(clone.querySelectorAll<HTMLElement>('section[data-slide]')).find((item) => item.dataset.slide === slideId)
      if (selected) {
        selected.style.outline = 'none'
        selected.style.boxShadow = 'none'
        for (const element of [selected, ...Array.from(selected.querySelectorAll<HTMLElement>('*'))]) {
          const family = clone.defaultView?.getComputedStyle(element).fontFamily ?? ''
          const options = family.split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
          if (options.some((part) => embeddedFamilies.has(part.toLowerCase()))) {
            element.style.setProperty('font-family', options.filter((part) => !embeddedFamilies.has(part.toLowerCase())).join(', ') || 'sans-serif', 'important')
            substitutedFonts = true
          }
        }
      }
    },
  })
  const blob = await new Promise<Blob>((resolve, reject) => {
    try { canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNGを作成できませんでした。')), 'image/png') }
    catch { reject(new Error('このブラウザではPNG画像を書き出せません。HTML書き出しまたはPDF印刷を利用してください。')) }
  })
  return { blob, substitutedFonts }
}
