import { parseDeck } from './parseDeck'
import { preparePlayback } from './playback'

export interface SourceFileHandle extends FileSystemFileHandle {
  queryPermission(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

export function validateOutput(html: string, animated: boolean) {
  const parsed = parseDeck(animated ? preparePlayback(html).editableSource : html)
  if (!parsed.ok) throw new Error(`保存するHTMLが無効です: ${parsed.errors.join(' / ')}`)
  return parsed.deck
}

export async function saveToSource(handle: SourceFileHandle, expectedSource: string, output: string, confirmOverwrite: (message: string) => boolean): Promise<void> {
  if (typeof handle.queryPermission !== 'function' || typeof handle.requestPermission !== 'function') {
    throw new Error('このブラウザでは元ファイルへの保存を利用できません。HTMLを書き出してください。')
  }
  const options = { mode: 'readwrite' as const }
  const permission = await handle.queryPermission(options)
  if (permission !== 'granted' && await handle.requestPermission(options) !== 'granted') {
    throw new Error('元ファイルへの書き込み権限がありません。HTMLを書き出してください。')
  }
  const actualSource = await (await handle.getFile()).text()
  if (actualSource !== expectedSource) throw new Error('元ファイルが別の場所で変更されています。上書きせず、HTMLを書き出してください。')
  if (!confirmOverwrite(`${handle.name} を上書き保存しますか？`)) throw new Error('上書き保存を中止しました。')
  const stream = await handle.createWritable()
  try {
    await stream.write(output)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

export async function saveToPickedFile(handle: SourceFileHandle, openedSource: string | null, output: string, confirmOverwrite: (message: string) => boolean): Promise<boolean> {
  if (!/\.html?$/i.test(handle.name)) throw new Error('保存先にはHTMLファイルを選んでください。')
  const current = await (await handle.getFile()).text()
  if (current && current !== openedSource) {
    throw new Error('選んだファイルの内容が読み込み時と異なります。別の保存先を選ぶか、HTMLを書き出してください。')
  }
  await saveToSource(handle, current, output, current ? confirmOverwrite : () => true)
  return current !== ''
}
