import { expect, it } from 'vitest'
import { mergeImageSource } from './imageSource'
import { preparePlayback } from './playback'
import { parseDeck } from './parseDeck'
import { setImageAlt, setImageCrop } from './insertContent'

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg=='
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const runtime = `<!doctype html><html><body><main data-slide-deck><section data-slide="one"><img data-editable-image="hero" src="${gif}" alt="old" style="object-fit:cover" onload="window.ready = true"></section></main><script>window.deckReady = true</script></body></html>`

it('saves image crop and alt in a JS deck while preserving its script', () => {
  const prepared = preparePlayback(runtime)
  const parsed = parseDeck(prepared.editableSource)
  if (!parsed.ok) throw new Error(parsed.errors.join(' / '))
  const cropped = setImageCrop(parsed.deck, 'hero', gif, png, { left: 10, top: 0, right: 0, bottom: 0 })
  const edited = setImageAlt(cropped, 'hero', 'new')
  const output = mergeImageSource(runtime, prepared.editableSource, edited.source)
  expect(output).toContain('window.deckReady = true')
  expect(output).toContain('onload="window.ready = true"')
  const reopened = preparePlayback(output)
  expect(reopened.editableSource).toContain('data-image-crop-original')
  expect(reopened.editableSource).toContain('alt="new"')
})

it('rejects unrelated structural edits in a JS deck', () => {
  const prepared = preparePlayback(runtime)
  expect(() => mergeImageSource(runtime, prepared.editableSource, prepared.editableSource.replace('</section>', '<p>new</p></section>'))).toThrow('画像以外')
})
