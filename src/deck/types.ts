export interface EditableText {
  id: string
  text: string
  tagName: string
}

export interface EditableImage {
  id: string
  src: string
  alt: string
}

export interface Slide {
  id: string
  notes?: string
  transition?: 'fade'
  editables: EditableText[]
  images: EditableImage[]
  elements: { id: string; tagName: string; shape?: ShapeAppearance; dataObject?: import('./dataObjects').DataObject }[]
  layouts: Record<string, Geometry>
  background?: string
  backgroundImage?: string
  layout?: 'blank' | 'title' | 'title-body' | 'two-columns'
}

export interface ShapeAppearance {
  kind: 'rectangle' | 'ellipse' | 'line'
  fill: string
  stroke: string
  strokeWidth: number
}

export interface Geometry { x: number; y: number; width: number; height: number }
export type GeometryEdits = Record<string, Geometry>

export interface SlideComment {
  slideId: string
  kind: 'slide' | 'text' | 'image' | 'element'
  targetId?: string
  text: string
  replies?: (string | { author: 'user' | 'ai'; text: string })[]
  resolved?: boolean
}

export interface Deck {
  source: string
  title: string
  slides: Slide[]
  comments: SlideComment[]
}

export interface Diagnostic {
  message: string
  location: string
  line?: number
  column?: number
  repairable?: boolean
  security?: boolean
}

export type ParseResult =
  | { ok: true; deck: Deck }
  | { ok: false; errors: string[]; diagnostics: Diagnostic[] }

export type Edits = Record<string, string>

export interface TextFormat {
  fontSize?: string
  color?: string
  fontWeight?: 'normal' | 'bold'
  textAlign?: 'left' | 'center' | 'right' | 'justify'
  fontFamily?: string
  fontStyle?: 'normal' | 'italic'
  textDecoration?: 'none' | 'underline'
  lineHeight?: string
  padding?: string
  autofit?: 'none' | 'shrink' | 'resize'
  listStyle?: 'none' | 'bullet' | 'number'
}

export type FormatEdits = Record<string, TextFormat>
export type ImageEdits = Record<string, string>
export type LinkEdits = Record<string, string | null>

export interface EditorChanges {
  source: string
  texts: Edits
  formats: FormatEdits
  images: ImageEdits
  links: LinkEdits
  geometry: GeometryEdits
  comments: SlideComment[]
}
