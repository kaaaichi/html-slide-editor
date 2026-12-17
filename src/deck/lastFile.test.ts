import { IDBFactory } from 'fake-indexeddb'
import { expect, it } from 'vitest'
import { clearLastFile, readLastFile, writeLastFile } from './lastFile'

it('keeps the most recently opened file across reads', async () => {
  const factory = new IDBFactory()
  expect(await readLastFile(factory)).toBeNull()
  await writeLastFile({ fileName: 'a.html', kind: 'static', source: '<html>a</html>', savedAt: 1 }, factory)
  await writeLastFile({ fileName: 'b.html', kind: 'playback', source: '<html>b</html>', savedAt: 2 }, factory)
  expect(await readLastFile(factory)).toEqual({ fileName: 'b.html', kind: 'playback', source: '<html>b</html>', savedAt: 2 })
  await clearLastFile(factory)
  expect(await readLastFile(factory)).toBeNull()
})

it('keeps a copy without the handle when the handle cannot be stored', async () => {
  const factory = new IDBFactory()
  const handle = { name: 'a.html', getFile: () => null } as unknown as FileSystemFileHandle
  await writeLastFile({ fileName: 'a.html', kind: 'static', source: 'x', handle, savedAt: 1 }, factory)
  expect(await readLastFile(factory)).toEqual({ fileName: 'a.html', kind: 'static', source: 'x', savedAt: 1 })
})

it('discards invalid entries and works without IndexedDB', async () => {
  const factory = new IDBFactory()
  await writeLastFile({ fileName: 1, kind: 'static', source: 'x', savedAt: 1 } as never, factory)
  expect(await readLastFile(factory)).toBeNull()
  expect(await readLastFile(null)).toBeNull()
  await expect(writeLastFile({ fileName: 'a.html', kind: 'static', source: 'x', savedAt: 1 }, null)).resolves.toBeUndefined()
})
