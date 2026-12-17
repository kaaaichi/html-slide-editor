import { describe, expect, it, vi } from 'vitest'
import { createHistory, recordChange, redo, undo } from './history'
import { croppedImageDataUri, imageFileDataUri, setImage, validImageCrop, validImageDataUri } from './images'
import { imageCropSource, resetImageCrop, setImageAlt, setImageCrop } from './insertContent'
import { repairWhitespaceIds } from './importHelp'
import { parseDeck } from './parseDeck'
import { renderSlideDocument } from './renderDeck'
import { readRecovery, writeRecovery } from './recovery'
import { serializeDeck } from './editorModel'
import { parsePartialProposal } from './aiPartialEdit'

const original = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const replacement = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg=='
// ffmpeg/libaom generated 2x2 red AVIF, including an ftyp avif box.
const avif = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAbAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAACAAAAAgAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAjbWRhdAoFGAA2wCAyEhgAAABQAABAA1Lt5xf080WmIA=='
const source = `<!doctype html><html><body><main data-slide-deck><section data-slide="s"><h1 data-editable="t">Title</h1><img data-editable-image="hero" src="${original}" alt="Photo" style="width:320px;height:180px;object-fit:cover"><img src="${original}" alt="Legacy"></section></main></body></html>`

function deck() {
  const result = parseDeck(source)
  if (!result.ok) throw new Error(result.errors.join(' / '))
  return result.deck
}

describe('image replacement', () => {
  it('keeps the original image and alt through crop, HTML export, history, recovery, and reset', () => {
    const originalDeck = deck()
    const crop = { left: 20, top: 10, right: 15, bottom: 5 }
    const cropped = setImageCrop(originalDeck, 'hero', original, replacement, crop)
    expect(cropped.slides[0].images[0]).toEqual({ id: 'hero', src: replacement, alt: 'Photo' })
    expect(imageCropSource(cropped, 'hero')).toBe(original)
    const exported = serializeDeck(setImageAlt(cropped, 'hero', '新しい説明'), {})
    const reopened = parseDeck(exported)
    expect(reopened.ok).toBe(true)
    if (!reopened.ok) return
    expect(reopened.deck.slides[0].images[0].alt).toBe('新しい説明')
    expect(imageCropSource(reopened.deck, 'hero')).toBe(original)
    let history = createHistory({ source: originalDeck.source })
    history = recordChange(history, { source: exported }, '画像を切り抜き', (a, b) => a.source === b.source)
    expect(undo(history).present.source).toBe(originalDeck.source)
    expect(redo(undo(history)).present.source).toBe(exported)
    let stored: string | null = null
    const storage = { getItem: () => stored, setItem: (_key: string, value: string) => { stored = value }, removeItem: () => { stored = null } }
    writeRecovery(storage, { fileName: 's.html', source: exported, edits: {}, savedAt: 1 })
    expect(readRecovery(storage)?.source).toBe(exported)
    const restored = resetImageCrop(reopened.deck, 'hero')
    expect(restored.slides[0].images[0].src).toBe(original)
    expect(imageCropSource(restored, 'hero')).toBeNull()
    const restoredImage = new DOMParser().parseFromString(restored.source, 'text/html').querySelector<HTMLElement>('img[data-editable-image]')!
    expect(restoredImage.style.objectFit).toBe('cover')
    expect(restoredImage.getAttribute('data-image-crop')).toBeNull()
  })

  it('rejects unsafe crop metadata and invalid crop bounds', () => {
    expect(validImageCrop({ left: 50, right: 50, top: 0, bottom: 0 })).toBe(false)
    expect(validImageCrop({ left: -1, right: 0, top: 0, bottom: 0 })).toBe(false)
    expect(() => setImageCrop(deck(), 'hero', 'https://example.com/a.png', replacement, { left: 1, right: 0, top: 0, bottom: 0 })).toThrow()
    const cropped = setImageCrop(deck(), 'hero', original, replacement, { left: 1, right: 0, top: 0, bottom: 0 })
    expect(parseDeck(cropped.source.replace('data-image-crop="1,0,0,0"', 'data-image-crop="99,0,1,0"')).ok).toBe(false)
    expect(parseDeck(cropped.source.replace(original, 'https://example.com/a.png')).ok).toBe(false)
  })

  it('crops the original pixels and validates the output before committing', async () => {
    const draw = vi.fn()
    const realImage = globalThis.Image
    const getContext = HTMLCanvasElement.prototype.getContext
    const toDataURL = HTMLCanvasElement.prototype.toDataURL
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 200; naturalHeight = 100; decode = async () => {} })
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: draw })) as unknown as typeof getContext
    HTMLCanvasElement.prototype.toDataURL = () => replacement
    try {
      expect(await croppedImageDataUri(original, { left: 10, top: 20, right: 30, bottom: 10 })).toBe(replacement)
      expect(draw).toHaveBeenCalledWith(expect.anything(), 20, 20, 120, 70, 0, 0, 120, 70)
      HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AAAA'
      await expect(croppedImageDataUri(original, { left: 10, top: 20, right: 30, bottom: 10 })).rejects.toThrow('5 MiBを超えています。切り抜き結果はPNGで保存するため元画像より大きくなることがあります。残す範囲を狭めるか')
    } finally {
      vi.stubGlobal('Image', realImage)
      HTMLCanvasElement.prototype.getContext = getContext
      HTMLCanvasElement.prototype.toDataURL = toDataURL
    }
  })
  it('imports, replaces, exports and reopens a real AVIF image', async () => {
    const bytes = Uint8Array.from(atob(avif.split(',')[1]), (char) => char.charCodeAt(0))
    expect(validImageDataUri(avif)).toBe(true)
    expect(await imageFileDataUri(new File([bytes], 'red.avif', { type: 'image/avif' }))).toBe(avif)
    const imported = parseDeck(source.replaceAll(original, avif))
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    const changed = setImage(imported.deck, {}, 'hero', replacement)
    const exported = serializeDeck(imported.deck, {}, {}, changed)
    expect(parseDeck(exported).ok).toBe(true)
    expect(exported).toContain(replacement)
    const replacedWithAvif = serializeDeck(deck(), {}, {}, { hero: avif })
    expect(parseDeck(replacedWithAvif).ok).toBe(true)
    expect(replacedWithAvif).toContain(avif)
  })

  it('rejects spoofed MIME, malformed brands, oversized data and external URLs', async () => {
    const bytes = Uint8Array.from(atob(avif.split(',')[1]), (char) => char.charCodeAt(0))
    expect(validImageDataUri(avif.replace('image/avif', 'image/png'))).toBe(false)
    await expect(imageFileDataUri(new File([bytes], 'fake.png', { type: 'image/png' }))).rejects.toThrow('一致')
    const malformed = bytes.slice()
    malformed.set([0, 0, 0, 8], 0)
    expect(validImageDataUri('data:image/avif;base64,' + btoa(String.fromCharCode(...malformed)))).toBe(false)
    expect(validImageDataUri(avif.slice(0, -2) + '??')).toBe(false)
    const tooLarge = 'data:image/avif;base64,' + 'A'.repeat(7_000_000)
    const largeResult = parseDeck(source.replaceAll(original, tooLarge))
    expect(largeResult.ok).toBe(false)
    if (!largeResult.ok) expect(largeResult.errors.join(' ')).toContain('5 MiBを超え')
    expect(parseDeck(source.replaceAll(original, 'https://example.com/image.avif')).ok).toBe(false)
  })

  it('validates AVIF in recovery and AI proposals', () => {
    let stored: string | null = null
    const storage = { getItem: () => stored, setItem: (_key: string, value: string) => { stored = value }, removeItem: () => { stored = null } }
    writeRecovery(storage, { fileName: 's.html', source, edits: {}, images: { hero: avif }, savedAt: 1 })
    expect(readRecovery(storage)?.images?.hero).toBe(avif)
    const request = { target: { slideId: 's', kind: 'image' as const, targetId: 'hero', field: 'image' as const }, before: original, prompt: '' }
    expect(parsePartialProposal(JSON.stringify({ ...request.target, value: avif }), request).value).toBe(avif)
    expect(() => parsePartialProposal(JSON.stringify({ ...request.target, value: avif.replace('image/avif', 'image/png') }), request)).toThrow()
  })
  it('recognizes editable images and keeps untagged legacy images', () => {
    expect(deck().slides[0].images).toEqual([{ id: 'hero', src: original, alt: 'Photo' }])
    const html = serializeDeck(deck(), {}, {}, { hero: replacement })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector('img[data-editable-image]')?.getAttribute('src')).toBe(replacement)
    expect((doc.querySelector('img[data-editable-image]') as HTMLElement).style.objectFit).toBe('contain')
    expect((doc.querySelector('img[data-editable-image]') as HTMLElement).style.width).toBe('320px')
    expect(doc.querySelector('img:not([data-editable-image])')?.getAttribute('src')).toBe(original)
    expect(parseDeck(html).ok).toBe(true)
    expect(renderSlideDocument(deck(), {}, 's', {}, { hero: replacement })).toContain(replacement)
  })

  it('tracks replacement, undo, redo, and returning to the original', () => {
    const parsed = deck()
    const changed = setImage(parsed, {}, 'hero', replacement)
    const history = recordChange(createHistory({ images: {} }), { images: changed }, '画像を差し替え', (a, b) => JSON.stringify(a) === JSON.stringify(b))
    expect(undo(history).present.images).toEqual({})
    expect(redo(undo(history)).present.images).toEqual(changed)
    expect(Object.keys(setImage(parsed, changed, 'hero', null))).toHaveLength(0)
    expect(setImage(parsed, changed, 'unknown', replacement)).toBe(changed)
  })

  it('overrides important object-fit while replaced and restores the original priority', () => {
    const important = source.replace('object-fit:cover', 'object-fit:cover !important')
    const parsed = parseDeck(important)
    if (!parsed.ok) throw new Error(parsed.errors.join(', '))
    const changed = setImage(parsed.deck, {}, 'hero', replacement)
    const output = new DOMParser().parseFromString(serializeDeck(parsed.deck, {}, {}, changed), 'text/html')
    const image = output.querySelector('img[data-editable-image]') as HTMLElement
    expect(image.style.getPropertyValue('object-fit')).toBe('contain')
    expect(image.style.getPropertyPriority('object-fit')).toBe('important')
    const restored = new DOMParser().parseFromString(serializeDeck(parsed.deck, {}, {}, setImage(parsed.deck, changed, 'hero', null)), 'text/html')
    const originalImage = restored.querySelector('img[data-editable-image]') as HTMLElement
    expect(originalImage.style.getPropertyValue('object-fit')).toBe('cover')
    expect(originalImage.style.getPropertyPriority('object-fit')).toBe('important')
    expect(originalImage.getAttribute('src')).toBe(original)
  })

  it('rejects duplicate and misplaced image IDs and unsafe image sources', () => {
    expect(parseDeck(source.replace('alt="Legacy"', 'data-editable-image="hero" alt="Legacy"')).ok).toBe(false)
    expect(parseDeck(source.replace('data-editable-image="hero"', 'data-editable-image=" hero "')).ok).toBe(false)
    const repaired = repairWhitespaceIds(source.replace('data-editable-image="hero"', 'data-editable-image=" hero "'))
    expect(repaired).toContain('data-editable-image="hero"')
    expect(parseDeck(source.replace('data-editable-image="hero"', 'data-editable-image=""')).ok).toBe(false)
    expect(parseDeck(source.replace('data-editable-image="hero"', 'data-editable-image="hero" data-editable="t2"')).ok).toBe(false)
    expect(parseDeck(source.replace(original, 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).ok).toBe(false)
    expect(parseDeck(source.replace(original, 'https://example.com/a.png')).ok).toBe(false)
    expect(validImageDataUri('data:image/png;base64,' + 'A'.repeat(7_000_000))).toBe(false)
  })

  it('validates uploaded bytes and recovery data', async () => {
    const gifBytes = Uint8Array.from(atob(original.split(',')[1]), (char) => char.charCodeAt(0))
    expect(await imageFileDataUri(new File([gifBytes], 'image.gif', { type: 'image/gif' }))).toBe(original)
    await expect(imageFileDataUri(new File([gifBytes], 'fake.png', { type: 'image/png' }))).rejects.toThrow()
    let stored: string | null = null
    const storage = { getItem: () => stored, setItem: (_key: string, value: string) => { stored = value }, removeItem: () => { stored = null } }
    writeRecovery(storage, { fileName: 's.html', source, edits: {}, images: { hero: replacement }, savedAt: 1 })
    expect(readRecovery(storage)?.images?.hero).toBe(replacement)
    writeRecovery(storage, { fileName: 's.html', source, edits: {}, images: { other: replacement }, savedAt: 1 })
    expect(readRecovery(storage)).toBeNull()
    writeRecovery(storage, { fileName: 's.html', source, edits: {}, images: { hero: 'data:text/html;base64,PHNjcmlwdD4=' }, savedAt: 1 })
    expect(readRecovery(storage)).toBeNull()
  })
})
