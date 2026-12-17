import type { Deck, ImageEdits } from './types'

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export interface ImageCrop { left: number; top: number; right: number; bottom: number }

export function validImageCrop(crop: ImageCrop): boolean {
  return [crop.left, crop.top, crop.right, crop.bottom].every((value) => Number.isInteger(value) && value >= 0 && value <= 99) && crop.left + crop.right < 100 && crop.top + crop.bottom < 100
}

export async function croppedImageDataUri(src: string, crop: ImageCrop): Promise<string> {
  if (!validImageDataUri(src) || !validImageCrop(crop)) throw new Error('切り抜きの範囲が無効です。')
  const image = new Image()
  image.src = src
  try { await image.decode() } catch { throw new Error('画像を読み込めませんでした。') }
  const x = Math.round(image.naturalWidth * crop.left / 100)
  const y = Math.round(image.naturalHeight * crop.top / 100)
  const width = Math.round(image.naturalWidth * (100 - crop.left - crop.right) / 100)
  const height = Math.round(image.naturalHeight * (100 - crop.top - crop.bottom) / 100)
  if (width < 1 || height < 1) throw new Error('切り抜き後の画像が小さすぎます。')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('このブラウザーでは画像を切り抜けません。')
  context.drawImage(image, x, y, width, height, 0, 0, width, height)
  const result = canvas.toDataURL('image/png')
  if (!validImageDataUri(result)) throw new Error('切り抜き後の画像が5 MiBを超えています。切り抜き結果はPNGで保存するため元画像より大きくなることがあります。残す範囲を狭めるか、元画像を圧縮してください。')
  return result
}
const types = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'] as const
type ImageType = typeof types[number]

function detectedType(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (bytes.length >= 6 && String.fromCharCode(...bytes.slice(0, 6)).match(/^GIF8[79]a$/)) return 'image/gif'
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp'
  if (bytes.length >= 16 && String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp') {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0)
    if (size >= 16 && size <= bytes.length && size % 4 === 0) {
      for (let offset = 8; offset + 4 <= size; offset += 4) {
        if (offset === 12) continue // minor version
        const brand = String.fromCharCode(...bytes.slice(offset, offset + 4))
        if (brand === 'avif' || brand === 'avis') return 'image/avif'
      }
    }
  }
  return null
}

export function imageDataUriError(value: string): string {
  const match = /^data:([^;,]+);base64,(.*)$/is.exec(value)
  if (!match) return '画像は外部URLを使わず、PNG・JPEG・GIF・WebP・AVIFのbase64データURIにしてください。対応形式へ変換して再度お試しください。'
  const type = match[1].toLowerCase()
  if (!types.includes(type as ImageType)) return '未対応の画像形式です。PNG・JPEG・GIF・WebP・AVIFへ変換して再度お試しください。'
  const base64 = match[2]
  const length = Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
  if (length > MAX_IMAGE_BYTES) return '画像が5 MiBを超えています。画像を縮小または圧縮して再度お試しください。'
  return '画像のbase64データまたは宣言した形式と実データが一致しません。PNG・JPEG・GIF・WebP・AVIFへ変換して再度お試しください。'
}

export function validImageDataUri(value: string): boolean {
  const match = /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value)
  if (!match) return false
  const base64 = match[2]
  const length = Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
  if (length <= 0 || length > MAX_IMAGE_BYTES) return false
  try {
    const binary = atob(base64)
    if (binary.length !== length || btoa(binary) !== base64) return false
    const signature = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return detectedType(signature) === match[1].toLowerCase()
  } catch { return false }
}

export async function imageFileDataUri(file: File): Promise<string> {
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) throw new Error('画像は5 MiB以下にしてください。')
  const declaredType = file.type.toLowerCase()
  if (!types.includes(declaredType as ImageType)) throw new Error('PNG・JPEG・GIF・WebP・AVIF画像を選んでください。')
  const buffer = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('画像を読み取れませんでした。'))
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(file)
  })
  const bytes = new Uint8Array(buffer)
  if (detectedType(bytes) !== declaredType) throw new Error('画像の内容と形式が一致しません。')
  let binary = ''
  // Keep each conversion chunk below the argument limit of String.fromCharCode.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${declaredType};base64,${btoa(binary)}`
}

export function originalImage(deck: Deck, id: string): string | undefined {
  return deck.slides.flatMap((slide) => slide.images).find((image) => image.id === id)?.src
}

export function setImage(deck: Deck, edits: ImageEdits, id: string, src: string | null): ImageEdits {
  const original = originalImage(deck, id)
  if (original === undefined || (src !== null && !validImageDataUri(src))) return edits
  const next: ImageEdits = Object.assign(Object.create(null), edits)
  if (src === null || src === original) delete next[id]
  else next[id] = src
  return next
}

export function validImageEdits(deck: Deck, value: unknown): value is ImageEdits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const ids = new Set(deck.slides.flatMap((slide) => slide.images.map((image) => image.id)))
  return Object.entries(value).every(([id, src]) => ids.has(id) && typeof src === 'string' && validImageDataUri(src))
}

export function applyImages(doc: Document, images: ImageEdits): void {
  for (const target of doc.querySelectorAll('img[data-editable-image]')) {
    const id = target.getAttribute('data-editable-image') ?? ''
    if (!Object.hasOwn(images, id)) continue
    target.setAttribute('src', images[id])
    const style = target.getAttribute('style') ?? ''
    target.setAttribute('style', `${style}${style.trim() && !style.trimEnd().endsWith(';') ? ';' : ''} object-fit: contain !important;`)
  }
}
