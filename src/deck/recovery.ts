import { parseDeck } from './parseDeck'
import type { Deck, Edits, FormatEdits, GeometryEdits, ImageEdits, LinkEdits, SlideComment } from './types'
import { validFormatEdits } from './formatting'
import { validImageEdits } from './images'
import { validComments } from './comments'
import { validLinkEdits } from './links'
import { validGeometryEdits } from './geometry'
import { preparePlayback } from './playback'

const KEY = 'html-slide-editor-recovery-v1'

export interface Recovery {
  fileName: string
  source: string
  baseSource?: string
  runtimeSource?: string
  edits: Edits
  formats?: FormatEdits
  images?: ImageEdits
  links?: LinkEdits
  geometry?: GeometryEdits
  comments?: SlideComment[]
  savedAt: number
}

function validEdits(deck: Deck, value: unknown): value is Edits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const ids = new Set(deck.slides.flatMap((slide) => slide.editables.map((item) => item.id)))
  return Object.entries(value).every(([id, text]) => ids.has(id) && typeof text === 'string')
}

export function readRecovery(storage: Pick<Storage, 'getItem' | 'removeItem'>): Recovery | null {
  try {
    const raw = storage.getItem(KEY)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') throw new Error('Invalid recovery')
    const item = value as Record<string, unknown>
    if (typeof item.fileName !== 'string' || typeof item.source !== 'string' || typeof item.savedAt !== 'number' || !Number.isFinite(item.savedAt)) throw new Error('Invalid recovery')
    const result = parseDeck(item.source)
    if (item.runtimeSource !== undefined && (typeof item.runtimeSource !== 'string' || preparePlayback(item.runtimeSource).editableSource !== item.baseSource)) throw new Error('Invalid recovery')
    if (item.baseSource !== undefined && (typeof item.baseSource !== 'string' || !parseDeck(item.baseSource).ok)) throw new Error('Invalid recovery')
    if (!result.ok || !validEdits(result.deck, item.edits) || (item.formats !== undefined && !validFormatEdits(result.deck, item.formats)) || (item.images !== undefined && !validImageEdits(result.deck, item.images)) || (item.links !== undefined && !validLinkEdits(result.deck, item.links)) || (item.geometry !== undefined && !validGeometryEdits(result.deck, item.geometry)) || (item.comments !== undefined && !validComments(result.deck, item.comments))) throw new Error('Invalid recovery')
    return item as unknown as Recovery
  } catch {
    storage.removeItem(KEY)
    return null
  }
}

export function writeRecovery(storage: Pick<Storage, 'setItem' | 'removeItem'>, recovery: Recovery | null): void {
  if (recovery) storage.setItem(KEY, JSON.stringify(recovery))
  else storage.removeItem(KEY)
}
