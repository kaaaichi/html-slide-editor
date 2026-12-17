import { parseDeck } from './parseDeck'

export interface PlaybackDeck {
  title: string
  editableSource: string
  slides: { id: string; document: string }[]
}

// The editor's parser remains strict. This path only admits inline classic scripts
// for an opaque-origin, script-enabled playback iframe.
export function preparePlayback(source: string): PlaybackDeck {
  const doc = new DOMParser().parseFromString(source, 'text/html')
  for (const script of doc.querySelectorAll('script')) {
    const type = (script.getAttribute('type') ?? '').trim().toLowerCase()
    if (script.hasAttribute('src') || (type && type !== 'text/javascript' && type !== 'application/javascript')) {
      throw new Error('再生モードで使えるのはHTML内の通常のJavaScriptだけです。外部スクリプトとモジュールは使えません。')
    }
  }

  // Validate every other part with the same format and URL rules as editing.
  // Event handlers are executable only in the isolated document.
  const validation = new DOMParser().parseFromString(source, 'text/html')
  validation.querySelectorAll('script').forEach((script) => script.remove())
  validation.querySelectorAll('*').forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name.toLowerCase().startsWith('on')) element.removeAttribute(attribute.name)
    }
  })
  const result = parseDeck(`<!DOCTYPE html>\n${validation.documentElement.outerHTML}`)
  if (!result.ok) throw new Error(result.errors.join(' / '))

  // Keep authored links in the editable/exported source, but do not let a
  // playback click navigate the frame to an external destination.
  for (const link of doc.querySelectorAll('a[href]')) {
    if (!link.getAttribute('href')?.startsWith('#')) {
      link.removeAttribute('href')
      link.removeAttribute('target')
    }
  }

  const csp = doc.createElement('meta')
  csp.setAttribute('http-equiv', 'Content-Security-Policy')
  csp.setAttribute('content', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'")
  doc.head.prepend(csp)
  const style = doc.createElement('style')
  style.textContent = 'html,body{width:1280px!important;height:720px!important;margin:0!important;overflow:hidden!important}[data-slide-deck]{display:block!important;width:1280px!important;height:720px!important;margin:0!important;padding:0!important;gap:0!important}[data-slide]{margin:0!important;box-shadow:none!important}[data-playback-hidden]{display:none!important}'
  doc.head.append(style)

  return {
    title: result.deck.title,
    editableSource: `<!DOCTYPE html>\n${validation.documentElement.outerHTML}`,
    slides: result.deck.slides.map(({ id }) => {
      const page = doc.cloneNode(true) as Document
      page.querySelectorAll('[data-slide]').forEach((slide) => {
        if (slide.getAttribute('data-slide') !== id) slide.setAttribute('data-playback-hidden', '')
      })
      return { id, document: `<!DOCTYPE html>\n${page.documentElement.outerHTML}` }
    }),
  }
}
