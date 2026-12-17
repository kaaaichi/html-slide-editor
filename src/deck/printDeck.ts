/** Make a separate, read-only document for the browser's Print / Save as PDF command. */
export function printDocument(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const csp = doc.createElement('meta')
  csp.setAttribute('http-equiv', 'Content-Security-Policy')
  csp.setAttribute('content', "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; form-action 'none'")
  doc.head.prepend(csp)
  const guide = doc.createElement('aside')
  guide.setAttribute('data-slide-editor-print-guide', '')
  guide.textContent = 'PDFに保存: ブラウザの印刷（⌘/Ctrl+P）を開き、PDFに保存を選んでください。背景のグラフィックを有効にし、ページ数・寸法・文字・画像をプレビューで確認してください。PDFの品質はブラウザの印刷処理に依存します。'
  doc.body.prepend(guide)
  const style = doc.createElement('style')
  style.setAttribute('data-slide-editor-print', '')
  style.textContent = `
    @page { size: 13.333333in 7.5in; margin: 0; }
    @media screen {
      html, body { margin: 0 !important; background: #e9edf1 !important; }
      [data-slide-editor-print-guide] { position: sticky; top: 0; z-index: 10; padding: 12px 20px; background: #18222e; color: white; font: 14px/1.5 sans-serif; text-align: center; }
      [data-slide-deck] { display: flex !important; flex-direction: column !important; align-items: center !important; gap: 24px !important; padding: 24px !important; }
    }
    @media print {
      [data-slide-editor-print-guide] { display: none !important; }
      html, body { width: 1280px !important; margin: 0 !important; padding: 0 !important; background: transparent !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      [data-slide-deck] { display: block !important; width: 1280px !important; margin: 0 !important; padding: 0 !important; gap: 0 !important; }
      [data-slide] { display: block !important; width: 1280px !important; height: 720px !important; margin: 0 !important; box-shadow: none !important; break-inside: avoid !important; break-after: page !important; page-break-after: always !important; }
      [data-slide]:last-child { break-after: auto !important; page-break-after: auto !important; }
    }
  `
  doc.head.append(style)
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}
