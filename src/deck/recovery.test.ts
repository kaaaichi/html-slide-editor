import { describe, expect, it } from 'vitest'
import { readRecovery, writeRecovery } from './recovery'
import { preparePlayback } from './playback'

const source = '<!doctype html><html><body><main data-slide-deck><section data-slide="s"><h1 data-editable="title">Original</h1></section></main></body></html>'

function memoryStorage() {
  let data: string | null = null
  return {
    getItem: () => data,
    setItem: (_key: string, value: string) => { data = value },
    removeItem: () => { data = null },
  }
}

describe('recovery', () => {
  it('restores edits only with their validated source document', () => {
    const storage = memoryStorage()
    writeRecovery(storage, { fileName: 'slides.html', source, edits: { title: 'Changed' }, savedAt: 1 })
    expect(readRecovery(storage)?.edits.title).toBe('Changed')
    writeRecovery(storage, { fileName: 'another.html', source: source.replace('data-editable="title"', 'data-editable="other"'), edits: { title: 'Changed' }, savedAt: 2 })
    expect(readRecovery(storage)).toBeNull()
    expect(storage.getItem()).toBeNull()
  })

  it('rejects corrupt and unsafe HTML instead of applying stored text', () => {
    const storage = memoryStorage()
    storage.setItem('', '{broken')
    expect(readRecovery(storage)).toBeNull()
    writeRecovery(storage, { fileName: 'unsafe.html', source: source.replace('</body>', '<script>alert(1)</script></body>'), edits: { title: 'Changed' }, savedAt: 3 })
    expect(readRecovery(storage)).toBeNull()
  })

  it('restores safe format changes and rejects injected CSS settings', () => {
    const storage = memoryStorage()
    writeRecovery(storage, { fileName: 'slides.html', source, edits: {}, formats: { title: { fontSize: '60px', color: '#123abc', fontWeight: 'bold', textAlign: 'right' } }, savedAt: 4 })
    expect(readRecovery(storage)?.formats?.title).toEqual({ fontSize: '60px', color: '#123abc', fontWeight: 'bold', textAlign: 'right' })
    writeRecovery(storage, { fileName: 'slides.html', source, edits: {}, formats: { title: { color: 'red; background:url(https://evil.test)' } }, savedAt: 5 })
    expect(readRecovery(storage)).toBeNull()
  })

  it('validates the changed page document and its original source', () => {
    const storage = memoryStorage()
    const changed = source.replace('</main>', '<section data-slide="copy"><h1 data-editable="title-copy">Original</h1></section></main>')
    writeRecovery(storage, { fileName: 'slides.html', source: changed, baseSource: source, edits: { 'title-copy': 'Updated' }, savedAt: 6 })
    expect(readRecovery(storage)?.source).toBe(changed)
    writeRecovery(storage, { fileName: 'slides.html', source: changed, baseSource: source.replace('</body>', '<script>bad()</script></body>'), edits: {}, savedAt: 7 })
    expect(readRecovery(storage)).toBeNull()
  })

  it('keeps a JS source only when it matches the static editing copy', () => {
    const storage = memoryStorage()
    const runtimeSource = source.replace('</body>', '<script>document.body.dataset.ready = "yes"</script></body>')
    const editableSource = preparePlayback(runtimeSource).editableSource
    writeRecovery(storage, { fileName: 'animated.html', source: editableSource, baseSource: editableSource, runtimeSource, edits: { title: 'Changed' }, savedAt: 8 })
    expect(readRecovery(storage)?.runtimeSource).toBe(runtimeSource)
    writeRecovery(storage, { fileName: 'animated.html', source: editableSource, baseSource: editableSource, runtimeSource: runtimeSource.replace('Original', 'Different'), edits: {}, savedAt: 9 })
    expect(readRecovery(storage)).toBeNull()
  })

  it('restores local comment replies and resolution, rejecting invalid replies', () => {
    const storage = memoryStorage()
    const comments = [{ slideId: 's', kind: 'text' as const, targetId: 'title', text: '確認', replies: ['了解'], resolved: true }]
    writeRecovery(storage, { fileName: 'slides.html', source, edits: {}, comments, savedAt: 10 })
    expect(readRecovery(storage)?.comments).toEqual(comments)
    writeRecovery(storage, { fileName: 'slides.html', source, edits: {}, comments: [{ ...comments[0], replies: [''] }], savedAt: 11 })
    expect(readRecovery(storage)).toBeNull()
  })
})
