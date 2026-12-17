import { describe, expect, it, vi } from 'vitest'
import sampleDeck from '../../examples/sample-deck.html?raw'
import { saveToPickedFile, saveToSource, validateOutput, type SourceFileHandle } from './directSave'

function handle(contents: string, permission: PermissionState = 'granted') {
  let current = contents
  const write = vi.fn(async (value: string) => { current = value })
  const close = vi.fn(async () => {})
  const fileHandle = {
    name: 'slides.html',
    getFile: vi.fn(async () => ({ text: async () => current })),
    queryPermission: vi.fn(async () => permission),
    requestPermission: vi.fn(async () => permission),
    createWritable: vi.fn(async () => ({ write, close })),
  } as unknown as SourceFileHandle
  return { fileHandle, write, close, contents: () => current }
}

describe('direct save', () => {
  it('validates exported HTML before writing and preserves animated runtime source', () => {
    expect(validateOutput(sampleDeck, false).source).toBe(sampleDeck)
    expect(() => validateOutput('<html><script>bad()</script></html>', false)).toThrow()
  })

  it('writes the original file only after permission, unchanged disk content, and confirmation', async () => {
    const target = handle(sampleDeck)
    const confirm = vi.fn(() => true)
    await saveToSource(target.fileHandle, sampleDeck, sampleDeck.replace('Sample', 'Changed'), confirm)
    expect(confirm).toHaveBeenCalledOnce()
    expect(target.write).toHaveBeenCalledOnce()
    expect(target.close).toHaveBeenCalledOnce()
  })

  it('rejects external changes, denied permission, and canceled overwrite', async () => {
    const changed = handle('external')
    await expect(saveToSource(changed.fileHandle, sampleDeck, sampleDeck, () => true)).rejects.toThrow('別の場所で変更')
    expect(changed.write).not.toHaveBeenCalled()
    const denied = handle(sampleDeck, 'denied')
    await expect(saveToSource(denied.fileHandle, sampleDeck, sampleDeck, () => true)).rejects.toThrow('書き込み権限')
    expect(denied.write).not.toHaveBeenCalled()
    const canceled = handle(sampleDeck)
    await expect(saveToSource(canceled.fileHandle, sampleDeck, sampleDeck, () => false)).rejects.toThrow('中止')
    expect(canceled.write).not.toHaveBeenCalled()
  })

  it('saves to the opened file or a new empty file without replacing unrelated content', async () => {
    const opened = handle(sampleDeck)
    const confirm = vi.fn(() => true)
    expect(await saveToPickedFile(opened.fileHandle, sampleDeck, 'updated', confirm)).toBe(true)
    expect(opened.contents()).toBe('updated')
    expect(confirm).toHaveBeenCalledOnce()

    const fresh = handle('')
    expect(await saveToPickedFile(fresh.fileHandle, null, 'new', confirm)).toBe(false)
    expect(fresh.contents()).toBe('new')
    expect(confirm).toHaveBeenCalledOnce()

    const unrelated = handle('another presentation')
    await expect(saveToPickedFile(unrelated.fileHandle, sampleDeck, 'unsafe', confirm)).rejects.toThrow('読み込み時と異なります')
    expect(unrelated.write).not.toHaveBeenCalled()
  })
})
