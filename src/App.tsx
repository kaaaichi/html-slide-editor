import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import sampleDeck from '../examples/sample-deck.html?raw'
import SlideFrame from './components/SlideFrame'
import CropEditor from './components/CropEditor'
import CommentCard from './components/CommentCard'
import PlaybackFrame from './components/PlaybackFrame'
import Presentation from './components/Presentation'
import FileLoadingOverlay from './components/FileLoadingOverlay'
import { getText, isDirty, outputFileName, serializeDeck, setEdit } from './deck/editorModel'
import { parseDeck } from './deck/parseDeck'
import { aiRepairPrompt, repairWhitespaceIds } from './deck/importHelp'
import { createHistory, recordChange, redo, undo } from './deck/history'
import { readRecovery, writeRecovery } from './deck/recovery'
import { setFormat, sourceFormat, type FormatProperty } from './deck/formatting'
import { editInlineSource, inlineRangeValue, replaceInlineSourceText, type InlineProperty } from './deck/inlineText'
import { croppedImageDataUri, imageFileDataUri, setImage, validImageCrop, type ImageCrop } from './deck/images'
import { imageCropSource, insertImage, insertTextBox, resetImageCrop, setImageAlt, setImageCrop } from './deck/insertContent'
import { insertDataObject, updateDataObject, type DataObject } from './deck/dataObjects'
import { mergeImageSource } from './deck/imageSource'
import { addPage, duplicatePage, movePage, removePage } from './deck/pages'
import { addCommentReply, aiCommentPrompt, removeComment, setComment, setCommentResolved, type CommentTarget } from './deck/comments'
import { getLink, safeLink, setLink, type LinkKind } from './deck/links'
import { getGeometry, setGeometry } from './deck/geometry'
import { arrange, type ArrangeAction } from './deck/arrangement'
import { addShape, setShape, setSlideBackground, setSlideBackgroundImage } from './deck/appearance'
import { canApplySlideLayout, setSlideLayout, type SlideLayout } from './deck/slideLayout'
import { printDocument } from './deck/printDeck'
import { slidePng } from './deck/pngExport'
import { auditSlide, type SlideAudit } from './deck/accessibility'
import { preparePlayback, type PlaybackDeck } from './deck/playback'
import { setSlidePresentation } from './deck/presentation'
import { convertLegacyImport, detectLegacyImport, type LegacyImport } from './deck/legacyImport'
import { renderSlideDocument } from './deck/renderDeck'
import { clearLastFile, readLastFile, writeLastFile, type LastFile, type LastFileKind } from './deck/lastFile'
import { saveToPickedFile, saveToSource, validateOutput, type SourceFileHandle } from './deck/directSave'
import { createPartialRequest, currentPartialValue, parsePartialProposal, proposalSummary, type PartialField, type PartialProposal, type PartialRequest } from './deck/aiPartialEdit'
import type { Deck, Diagnostic, EditorChanges, Edits, Geometry, ShapeAppearance, SlideComment, TextFormat } from './deck/types'

const initialDeck = (() => {
  const result = parseDeck(sampleDeck)
  if (!result.ok) throw new Error(`サンプルHTMLが無効です: ${result.errors.join(' / ')}`)
  return result.deck
})()

function slideTitle(slide: Deck['slides'][number], deck: Deck, edits: Edits): string {
  const heading = slide.editables.find((item) => item.tagName === 'H1' || item.tagName === 'H2') ?? slide.editables[0]
  return heading ? getText(deck, edits, heading.id).split('\n')[0].slice(0, 32) : slide.id
}

function sameTexts(a: Edits, b: Edits): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
}

function sameChanges(a: EditorChanges, b: EditorChanges): boolean {
  if (a.source !== b.source) return false
  if (!sameTexts(a.texts, b.texts)) return false
  if (!sameTexts(a.images, b.images)) return false
  if (JSON.stringify(a.links) !== JSON.stringify(b.links)) return false
  if (JSON.stringify(a.geometry) !== JSON.stringify(b.geometry)) return false
  if (JSON.stringify(a.comments) !== JSON.stringify(b.comments)) return false
  const keys = Object.keys(a.formats)
  return keys.length === Object.keys(b.formats).length && keys.every((id) => {
    if (!Object.hasOwn(b.formats, id)) return false
    const left = a.formats[id]
    const right = b.formats[id]
    return (Object.keys(left) as (keyof typeof left)[]).length === Object.keys(right).length &&
      (Object.keys(left) as (keyof typeof left)[]).every((key) => left[key] === right[key])
  })
}

function imageScreenFrame(id: string) {
  const iframe = document.querySelector<HTMLIFrameElement>('.main-frame iframe')
  const image = Array.from(iframe?.contentDocument?.querySelectorAll<HTMLImageElement>('img[data-editable-image]') ?? []).find((item) => item.getAttribute('data-editable-image') === id)
  if (!iframe || !image) return null
  const frame = iframe.getBoundingClientRect()
  const rect = image.getBoundingClientRect()
  const scaleX = frame.width / iframe.clientWidth
  const scaleY = frame.height / iframe.clientHeight
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || rect.width * scaleX < 1 || rect.height * scaleY < 1) return null
  return { left: frame.left + rect.left * scaleX, top: frame.top + rect.top * scaleY, width: rect.width * scaleX, height: rect.height * scaleY }
}

export default function App() {
  const fileInput = useRef<HTMLInputElement>(null)
  const playbackInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const insertImageInput = useRef<HTMLInputElement>(null)
  const backgroundImageInput = useRef<HTMLInputElement>(null)
  const backgroundDialogRef = useRef<HTMLElement>(null)
  const menuBar = useRef<HTMLElement>(null)
  const [openMenu, setOpenMenu] = useState<'file' | 'edit' | 'view' | 'insert' | 'slide' | 'layout' | 'arrange' | 'format' | 'accessibility' | null>(null)
  const [slideAudit, setSlideAudit] = useState<SlideAudit | null>(null)
  const [auditSlideId, setAuditSlideId] = useState<string | null>(null)
  const [pngBusy, setPngBusy] = useState(false)
  const [backgroundDialog, setBackgroundDialog] = useState(false)
  const [tableDialog, setTableDialog] = useState(false)
  const [tableSize, setTableSize] = useState({ rows: 3, columns: 3 })
  const [insertionMode, setInsertionMode] = useState<'text' | 'image' | null>(null)
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [focusTextId, setFocusTextId] = useState<string | null>(null)
  const [contextSlide, setContextSlide] = useState<{ id: string; x: number; y: number } | null>(null)
  const contextRef = useRef<HTMLDivElement>(null)
  const [objectContext, setObjectContext] = useState<{ x: number; y: number } | null>(null)
  const objectContextRef = useRef<HTMLDivElement>(null)
  const objectContextFocus = useRef<HTMLElement | null>(null)
  const sourceHandle = useRef<SourceFileHandle | null>(null)
  const fileOpened = useRef(false)
  const startupChecked = useRef(false)
  const [lastFile, setLastFile] = useState<LastFile | null>(null)
  const sourceSnapshot = useRef<string | null>(null)
  const saving = useRef(false)
  const [loadingFile, setLoadingFile] = useState<string | null>(null)
  const loadingStarted = useRef<number | null>(null)
  const loadingFocus = useRef<HTMLElement | null>(null)
  const [canSaveSource, setCanSaveSource] = useState(false)
  const [baseDeck, setBaseDeck] = useState<Deck>(initialDeck)
  const [history, setHistory] = useState(() => createHistory<EditorChanges>({ source: initialDeck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: initialDeck.comments }))
  const historyRef = useRef(history)
  const initialHistory = useRef(history)
  historyRef.current = history
  const deck = useMemo(() => {
    if (history.present.source === baseDeck.source) return baseDeck
    const result = parseDeck(history.present.source)
    if (!result.ok) throw new Error(result.errors.join(' / '))
    return result.deck
  }, [baseDeck, history.present.source])
  const currentDeck = useRef(deck)
  currentDeck.current = deck
  const [fileName, setFileName] = useState('sample-deck.html')
  const { texts: edits, formats, images, links, geometry, comments } = history.present
  const [pendingRecovery, setPendingRecovery] = useState(() => {
    try { return readRecovery(localStorage) } catch { return null }
  })
  // Until the last file is reopened (or found missing), the sample deck stays hidden behind the loading screen.
  const [startupLoading, setStartupLoading] = useState(() => !pendingRecovery)
  const editGroup = useRef<string | null>(null)
  const nextGroup = useRef(0)
  const [activeSlide, setActiveSlide] = useState(initialDeck.slides[0].id)
  const draggingSlide = useRef<string | null>(null)
  const [draggingSlideId, setDraggingSlideId] = useState<string | null>(null)
  const [dropPosition, setDropPosition] = useState<{ id: string; after: boolean } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>('cover-title')
  const [textSelection, setTextSelection] = useState<{ id: string; start: number; end: number } | null>(null)
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null)
  const [cropTarget, setCropTarget] = useState<string | null>(null)
  const [cropBounds, setCropBounds] = useState<ImageCrop>({ left: 0, top: 0, right: 0, bottom: 0 })
  const [cropBusy, setCropBusy] = useState(false)
  const [cropFrame, setCropFrame] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const [cropError, setCropError] = useState('')
  const cropReturnFocus = useRef<HTMLElement | null>(null)
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null)
  const [commentMode, setCommentMode] = useState(false)
  const [commentCardOpen, setCommentCardOpen] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [legacyImport, setLegacyImport] = useState<{ fileName: string; analysis: LegacyImport } | null>(null)
  const [legacySlides, setLegacySlides] = useState<string[]>([])
  const [legacyTexts, setLegacyTexts] = useState<string[]>([])
  const [legacyPreviewSlide, setLegacyPreviewSlide] = useState('')
  const [importIssue, setImportIssue] = useState<{ fileName: string; diagnostics: Diagnostic[]; repaired: string | null } | null>(null)
  const [copyMessage, setCopyMessage] = useState('')
  const [commentReply, setCommentReply] = useState('')
  const [showResolvedComments, setShowResolvedComments] = useState(false)
  const [partialInstruction, setPartialInstruction] = useState('')
  const [partialRequest, setPartialRequest] = useState<PartialRequest | null>(null)
  const partialOrigin = useRef<{ source: string; fileName: string; runtimeSource: string | null } | null>(null)
  const [partialInput, setPartialInput] = useState('')
  const [partialProposal, setPartialProposal] = useState<PartialProposal | null>(null)
  const [partialMessage, setPartialMessage] = useState('')
  const [partialField, setPartialField] = useState<PartialField>('text')
  const [status, setStatus] = useState('サンプルHTMLを表示しています')
  const [overflow, setOverflow] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [presentationOpen, setPresentationOpen] = useState(false)
  const [presentationPlayback, setPresentationPlayback] = useState<PlaybackDeck | null>(null)
  const presentationFullscreen = useRef(false)
  const presentationRequested = useRef(false)
  const [previewIndex, setPreviewIndex] = useState(0)
  const [playback, setPlayback] = useState<PlaybackDeck | null>(null)
  const [playbackIndex, setPlaybackIndex] = useState(0)
  const [runtimeSource, setRuntimeSource] = useState<string | null>(null)
  const legacyConversion = useMemo(() => {
    if (!legacyImport || legacySlides.length === 0) return null
    try { return { html: convertLegacyImport(legacyImport.analysis, legacySlides, legacyTexts), error: '' } }
    catch (error) { return { html: '', error: error instanceof Error ? error.message : '変換できませんでした。' } }
  }, [legacyImport, legacySlides, legacyTexts])
  const legacyPreview = useMemo(() => {
    if (!legacyConversion?.html) return ''
    const result = parseDeck(legacyConversion.html)
    if (!result.ok) return ''
    const slideId = result.deck.slides.some((slide) => slide.id === legacyPreviewSlide) ? legacyPreviewSlide : result.deck.slides[0].id
    return renderSlideDocument(result.deck, {}, slideId)
  }, [legacyConversion, legacyPreviewSlide])
  const dirty = history.present.source !== baseDeck.source || isDirty(edits, formats, images, links, geometry) || JSON.stringify(comments) !== JSON.stringify(baseDeck.comments)
  const active = deck.slides.find((slide) => slide.id === activeSlide) ?? deck.slides[0]
  const visibleSlideId = active.id
  const selectedLayoutKeys = selectedKeys.filter((key) => !!active.layouts[key])
  const arrangeReady = !runtimeSource && selectedKeys.length > 0 && selectedLayoutKeys.length === selectedKeys.length
  const selected = active.editables.find((item) => item.id === selectedId)
  const selectedImage = active.images.find((item) => item.id === selectedImageId)
  const croppedOriginal = selectedImage ? imageCropSource(deck, selectedImage.id) : null
  const cropPreview = cropTarget ? deck.slides.flatMap((slide) => slide.images).find((item) => item.id === cropTarget) : null
  const cropPreviewSource = cropTarget ? imageCropSource(deck, cropTarget) ?? images[cropTarget] ?? cropPreview?.src : null
  const selectedElement = active.elements.find((item) => item.id === selectedElementId)
  const selectedShape = selectedElement?.shape
  const selectedDataObject = selectedElement?.dataObject
  const partialKind = selected ? 'text' : selectedImage ? 'image' : selectedElement ? 'element' : null
  const partialTargetId = selected?.id ?? selectedImage?.id ?? selectedElement?.id
  const commentTarget: CommentTarget = selected ? { slideId: visibleSlideId, kind: 'text', targetId: selected.id } : selectedImage ? { slideId: visibleSlideId, kind: 'image', targetId: selectedImage.id } : selectedElement ? { slideId: visibleSlideId, kind: 'element', targetId: selectedElement.id } : { slideId: visibleSlideId, kind: 'slide' }
  const linkTarget = selected ? { kind: 'text' as LinkKind, id: selected.id } : selectedImage ? { kind: 'image' as LinkKind, id: selectedImage.id } : selectedElement ? { kind: 'element' as LinkKind, id: selectedElement.id } : null
  const currentLink = linkTarget ? getLink(deck, links, linkTarget.kind, linkTarget.id) : null
  const selectedGeometryKey = linkTarget ? `${linkTarget.kind}:${linkTarget.id}` : null
  const selectedGeometry = selectedGeometryKey ? getGeometry(deck, geometry, selectedGeometryKey) : null
  const partialFields: PartialField[] = selected ? ['text', 'format', ...(selectedGeometry ? ['geometry' as const] : [])] : selectedImage ? ['image', ...(selectedGeometry ? ['geometry' as const] : [])] : selectedShape ? ['shape', ...(selectedGeometry ? ['geometry' as const] : [])] : selectedGeometry ? ['geometry'] : []
  const [linkInput, setLinkInput] = useState('')
  useEffect(() => { setLinkInput(currentLink ?? '') }, [currentLink, linkTarget?.kind, linkTarget?.id])
  const currentComment = comments.find((item) => item.slideId === commentTarget.slideId && item.kind === commentTarget.kind && item.targetId === commentTarget.targetId)
  useEffect(() => { setCopyMessage('') }, [commentTarget.slideId, commentTarget.kind, commentTarget.targetId])
  const listedComments = comments.filter((item) => showResolvedComments || !item.resolved)
  useEffect(() => { setCommentReply('') }, [commentTarget.slideId, commentTarget.kind, commentTarget.targetId])
  const selectedFormat = selected ? formats[selected.id] ?? {} : {}
  const originalFormat = selected ? sourceFormat(deck, selected.id) : {}
  const currentList = selectedFormat.listStyle ?? originalFormat.listStyle ?? 'none'
  const rangeValue = (property: InlineProperty) => textSelection && selected && textSelection.id === selected.id ? inlineRangeValue(deck.source, textSelection.id, textSelection.start, textSelection.end, property) : null

  useEffect(() => {
    if (pendingRecovery) return
    try {
      writeRecovery(localStorage, dirty ? { fileName, source: history.present.source, baseSource: baseDeck.source, runtimeSource: runtimeSource ?? undefined, edits, formats, images, links, geometry, comments, savedAt: Date.now() } : null)
    } catch {
      setStatus('作業をローカルに保存できませんでした。HTMLを書き出してください')
    }
  }, [history.present.source, baseDeck.source, fileName, runtimeSource, edits, formats, images, links, geometry, comments, dirty, pendingRecovery])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (loadingStarted.current !== null || presentationOpen || cropTarget || !(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      editGroup.current = null
      setHistory((current) => key === 'y' || event.shiftKey ? redo(current) : undo(current))
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [presentationOpen, cropTarget])

  useEffect(() => {
    if (!cropTarget) return
    if (selectedImageId !== cropTarget || !active.images.some((item) => item.id === cropTarget)) { setCropTarget(null); return }
    const update = () => { const frame = imageScreenFrame(cropTarget); if (frame) setCropFrame(frame) }
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [cropTarget, selectedImageId, activeSlide, deck.source])

  useEffect(() => {
    if (cropTarget || !cropReturnFocus.current) return
    const target = cropReturnFocus.current
    cropReturnFocus.current = null
    if (target.isConnected) target.focus()
    else Array.from(document.querySelectorAll<HTMLButtonElement>('.toolbar button')).find((item) => item.textContent === '切り抜き')?.focus()
  }, [cropTarget])

  useEffect(() => {
    if (!openMenu) return
    const onPointerDown = (event: PointerEvent) => {
      if (!menuBar.current?.contains(event.target as Node)) setOpenMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpenMenu(null)
      menuBar.current?.querySelector<HTMLButtonElement>(`[aria-controls="${openMenu}-menu"]`)?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [openMenu])

  function focusInspector(id: 'details' | 'format' | 'geometry' | 'shape' | 'image-alt' | 'ai' | 'comments') {
    setOpenMenu(null)
    setInspectorOpen(true)
    requestAnimationFrame(() => document.getElementById(id === 'image-alt' ? 'image-alt' : `inspector-${id}`)?.focus())
  }

  useEffect(() => { setSelectedKeys([]); setObjectContext(null) }, [visibleSlideId])

  useEffect(() => {
    if (!objectContext) return
    const close = (event: PointerEvent) => { if (!objectContextRef.current?.contains(event.target as Node)) setObjectContext(null) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setObjectContext(null); objectContextFocus.current?.focus() } }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape) }
  }, [objectContext])

  useEffect(() => { if (objectContext) objectContextRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus() }, [objectContext])

  useEffect(() => {
    if (!contextSlide) return
    const onPointerDown = (event: PointerEvent) => {
      if (!contextRef.current?.contains(event.target as Node)) setContextSlide(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setContextSlide(null)
      Array.from(document.querySelectorAll<HTMLButtonElement>('.slide-item')).find((item) => item.dataset.slideId === contextSlide.id)?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown) }
  }, [contextSlide])

  useEffect(() => {
    if (contextSlide) contextRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [contextSlide])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || commentMode || previewOpen || playback || presentationOpen || openMenu || contextSlide || event.altKey || event.shiftKey) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]')) return
      const modifier = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      const thumbnail = target?.closest<HTMLButtonElement>('.slide-item')
      if (modifier && (key === 'm' || key === 'd')) {
        event.preventDefault()
        if (runtimeSource) { setStatus('JS資料ではスライドの構造を変更できません'); return }
        changePage(key === 'm' ? 'add' : 'duplicate', visibleSlideId)
      } else if (!modifier && (event.key === 'Delete' || event.key === 'Backspace') && thumbnail) {
        event.preventDefault()
        if (runtimeSource) { setStatus('JS資料ではスライドの構造を変更できません'); return }
        changePage('delete', thumbnail.dataset.slideId ?? visibleSlideId)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  useEffect(() => {
    if (!previewOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewOpen(false)
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        setPreviewIndex((index) => Math.max(0, Math.min(deck.slides.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1))))
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [previewOpen, deck.slides.length])

  useEffect(() => {
    if (!playback) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPlayback(null)
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        setPlaybackIndex((index) => Math.max(0, Math.min(playback.slides.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1))))
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [playback])

  function rememberFile(name: string, kind: LastFileKind, source: string, handle: SourceFileHandle | null) {
    fileOpened.current = true
    setLastFile(null)
    void writeLastFile({ fileName: name, kind, source, savedAt: Date.now(), ...(handle ? { handle } : {}) })
  }

  async function openLastFile(entry: LastFile, file: File, handle: SourceFileHandle | null) {
    const opened = entry.kind === 'playback' ? await loadPlayback(file, handle) : await loadFile(file, handle)
    if (opened && !handle) setStatus(`前回開いた ${entry.fileName} の内容を表示しています。元ファイルとは結び付いていないため、保存先を選んで保存してください。元ファイルを別の場所で更新した場合は読み込み直してください`)
    else if (opened) setStatus(`前回開いた ${entry.fileName} を元ファイルから開きました`)
  }

  async function reopenLastFile() {
    const entry = lastFile
    const handle = entry?.handle as SourceFileHandle | undefined
    if (!entry || !handle) return
    try {
      if (await handle.queryPermission({ mode: 'read' }) !== 'granted' && await handle.requestPermission({ mode: 'read' }) !== 'granted') {
        setStatus(`${entry.fileName} を開く権限がありません。「元ファイルを開く」から選び直してください`)
        return
      }
      await openLastFile(entry, await handle.getFile(), handle)
    } catch {
      setLastFile(null)
      void clearLastFile()
      setErrors([`前回の ${entry.fileName} を開けませんでした。移動・削除された可能性があります。「元ファイルを開く」から選び直してください。`])
    }
  }

  useEffect(() => {
    if (startupChecked.current) return
    startupChecked.current = true
    if (pendingRecovery) { setStartupLoading(false); return }
    const untouched = () => !fileOpened.current && historyRef.current === initialHistory.current
    void readLastFile().then(async (entry) => {
      if (!entry || !untouched()) return
      const handle = entry.handle as SourceFileHandle | undefined
      if (!handle) { await openLastFile(entry, new File([entry.source], entry.fileName, { type: 'text/html' }), null); return }
      let permission: PermissionState = 'prompt'
      try { permission = typeof handle.queryPermission === 'function' ? await handle.queryPermission({ mode: 'read' }) : 'prompt' } catch { /* Ask with a button. */ }
      if (!untouched()) return
      if (permission !== 'granted') { setLastFile(entry); return }
      try { await openLastFile(entry, await handle.getFile(), handle) }
      catch { setLastFile(entry) }
    }).finally(() => setStartupLoading(false))
  }, [])

  function bindSource(handle: SourceFileHandle | null, source: string | null = null) {
    sourceHandle.current = handle
    sourceSnapshot.current = source
    setCanSaveSource(!!handle)
  }

  async function pickHtml(animated: boolean) {
    const picker = (window as Window & { showOpenFilePicker?: (options: { types: { description: string; accept: Record<string, string[]> }[] }) => Promise<SourceFileHandle[]> }).showOpenFilePicker
    if (!picker) return
    try {
      const [handle] = await picker.call(window, { types: [{ description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } }] })
      if (!handle) return
      const file = await handle.getFile()
      if (animated) await loadPlayback(file, handle)
      else await loadFile(file, handle)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setErrors(['ファイルピッカーで開けませんでした。「ファイル選択で読み込む」をお試しください。'])
    }
  }

  // The editor locks at once; the overlay fades in after this delay so quick loads do not flash.
  const LOADING_SHOW_DELAY = 200
  const LOADING_MIN_VISIBLE = 500

  function beginFileLoading(name: string) {
    loadingStarted.current = performance.now()
    loadingFocus.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    // Commit the overlay before the synchronous parse blocks the main thread.
    flushSync(() => setLoadingFile(name))
  }

  function endFileLoading() {
    const elapsed = performance.now() - (loadingStarted.current ?? 0)
    const finish = () => {
      flushSync(() => setLoadingFile(null))
      loadingStarted.current = null
      const target = loadingFocus.current
      loadingFocus.current = null
      if (target?.isConnected) target.focus()
    }
    const hideAt = LOADING_SHOW_DELAY + LOADING_MIN_VISIBLE
    if (elapsed >= LOADING_SHOW_DELAY && elapsed < hideAt) window.setTimeout(finish, hideAt - elapsed)
    else finish()
  }

  async function loadPlayback(file: File, handle: SourceFileHandle | null = null): Promise<boolean> {
    if (saving.current || loadingStarted.current !== null) return false
    if (dirty && !window.confirm('未保存の変更を破棄して、別のHTMLを読み込みますか？')) return false
    if (pendingRecovery && !window.confirm('前回の未書き出し作業を破棄して、このHTMLを読み込みますか？')) return false
    beginFileLoading(file.name)
    try {
      const source = await file.text()
      const prepared = preparePlayback(source)
      const result = parseDeck(prepared.editableSource)
      if (!result.ok) throw new Error(result.errors.join(' / '))
      setBaseDeck(result.deck)
      setHistory(createHistory({ source: result.deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: result.deck.comments }))
      setRuntimeSource(source)
      bindSource(handle, source)
      setFileName(file.name)
      setActiveSlide(result.deck.slides[0].id)
      setSelectedId(null)
      setSelectedImageId(null)
      setSelectedElementId(null)
      setPendingRecovery(null)
      setImportIssue(null)
      setPlayback(null)
      setErrors([])
      setStatus(`${file.name} を静的な編集画面へ読み込みました。再生モードを選ぶとJavaScriptが実行されます`)
      rememberFile(file.name, 'playback', source, handle)
      return true
    } catch (error) {
      setErrors([error instanceof Error ? error.message : '再生用HTMLを開けませんでした。'])
      return false
    } finally {
      endFileLoading()
    }
  }

  function outputDocument(): string {
    const source = runtimeSource && history.present.source !== baseDeck.source ? mergeImageSource(runtimeSource, baseDeck.source, history.present.source) : runtimeSource ?? deck.source
    return serializeDeck({ ...deck, source }, edits, formats, images, comments, links, geometry)
  }

  function openPlayback() {
    try {
      const prepared = preparePlayback(outputDocument())
      setPlaybackIndex(Math.max(0, prepared.slides.findIndex((slide) => slide.id === visibleSlideId)))
      setPlayback(prepared)
      setErrors([])
    } catch (error) { setErrors([error instanceof Error ? error.message : '再生できませんでした。']) }
  }

  function openPreview() {
    setPreviewIndex(Math.max(0, deck.slides.findIndex((slide) => slide.id === visibleSlideId)))
    setPreviewOpen(true)
  }

  function closePresentation() {
    presentationRequested.current = false
    setPresentationOpen(false)
    setPresentationPlayback(null)
    if (presentationFullscreen.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    presentationFullscreen.current = false
  }

  function openPresentation() {
    try {
      const prepared = runtimeSource ? preparePlayback(outputDocument()) : null
      presentationRequested.current = true
      setPresentationPlayback(prepared)
      setPresentationOpen(true)
      setErrors([])
      if (document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().then(() => {
          if (presentationRequested.current) presentationFullscreen.current = true
          else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
        }).catch(() => {
          if (presentationRequested.current) setStatus('全画面表示はブラウザに許可されませんでした。画面内で発表しています')
        })
      }
    } catch (error) { setErrors([error instanceof Error ? error.message : '発表を開始できませんでした。']) }
  }

  useEffect(() => {
    if (!presentationOpen) return
    const onFullscreenChange = () => { if (presentationFullscreen.current && !document.fullscreenElement) { presentationRequested.current = false; presentationFullscreen.current = false; setPresentationOpen(false); setPresentationPlayback(null) } }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [presentationOpen])

  function openPrintView() {
    try {
      const html = serializeDeck(deck, edits, formats, images, comments, links, geometry)
      const output = printDocument(html)
      const url = URL.createObjectURL(new Blob([output], { type: 'text/html;charset=utf-8' }))
      const tab = window.open(url, '_blank')
      if (!tab) {
        URL.revokeObjectURL(url)
        throw new Error('印刷用タブを開けませんでした。ポップアップの設定を確認してください。')
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setErrors([])
      setStatus('印刷用タブを開きました。ブラウザの印刷からPDFに保存してください')
    } catch (error) {
      setErrors([error instanceof Error ? error.message : '印刷用ページを開けませんでした。'])
    }
  }

  async function exportPng() {
    if (pngBusy) return
    setPngBusy(true)
    try {
      if (runtimeSource) throw new Error('JS資料のPNG書き出しは、動的な表示を安全に固定できないため利用できません。')
      const doc = document.querySelector<HTMLIFrameElement>('.main-frame iframe')?.contentDocument
      if (!doc) throw new Error('スライドの表示が完了してからお試しください。')
      const { blob, substitutedFonts } = await slidePng(doc, visibleSlideId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${fileName.replace(/\.html?$/i, '').replace(/[^\w\-\u3040-\u30ff\u3400-\u9fff]/g, '_')}-slide-${deck.slides.findIndex((item) => item.id === visibleSlideId) + 1}.png`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setErrors([])
      setStatus(substitutedFonts ? 'PNGを書き出しました（2560×1440）。埋め込みフォントは文字間隔を保つため代替フォントで出力しました' : '現在のスライドをPNGで書き出しました（2560×1440）')
    } catch (error) { setErrors([error instanceof Error ? error.message : 'PNGを書き出せませんでした。']) }
    finally { setPngBusy(false) }
  }

  function inspectAccessibility() {
    setOpenMenu(null)
    if (runtimeSource) { setErrors(['JS資料の読み上げ順とコントラストは動的表示を検査できないため利用できません。']); return }
    const doc = document.querySelector<HTMLIFrameElement>('.main-frame iframe')?.contentDocument
    if (!doc) { setErrors(['スライドの表示が完了してからお試しください。']); return }
    setSlideAudit(auditSlide(doc, visibleSlideId))
    setAuditSlideId(visibleSlideId)
    requestAnimationFrame(() => document.getElementById('slide-accessibility-audit')?.focus())
  }

  function restoreWork() {
    if (!pendingRecovery) return
    const result = parseDeck(pendingRecovery.source)
    if (!result.ok) return
    const original = pendingRecovery.baseSource ? parseDeck(pendingRecovery.baseSource) : result
    setBaseDeck(original.ok ? original.deck : result.deck)
    setRuntimeSource(pendingRecovery.runtimeSource ?? null)
    bindSource(null, pendingRecovery.runtimeSource ?? pendingRecovery.baseSource ?? null)
    setFileName(pendingRecovery.fileName)
    setHistory(createHistory({ source: result.deck.source, texts: pendingRecovery.edits, formats: pendingRecovery.formats ?? {}, images: pendingRecovery.images ?? {}, links: pendingRecovery.links ?? {}, geometry: pendingRecovery.geometry ?? {}, comments: pendingRecovery.comments ?? result.deck.comments }))
    setActiveSlide(result.deck.slides[0].id)
    setSelectedId(null)
    setSelectedImageId(null)
    setSelectedElementId(null)
    setPendingRecovery(null)
    setStatus(`${pendingRecovery.fileName} の作業を復元しました。保存先を選んで保存してください`)
  }

  function discardRecovery() {
    setPendingRecovery(null)
    try { writeRecovery(localStorage, null) } catch { /* Storage may be unavailable. */ }
  }

  function saveDirectDraft(id: string, value: string) {
    if (pendingRecovery) return
    try {
      const draft = setEdit(deck, edits, id, value)
      writeRecovery(localStorage, history.present.source !== baseDeck.source || isDirty(draft, formats, images, links, geometry) || JSON.stringify(comments) !== JSON.stringify(baseDeck.comments) ? { fileName, source: history.present.source, baseSource: baseDeck.source, runtimeSource: runtimeSource ?? undefined, edits: draft, formats, images, links, geometry, comments, savedAt: Date.now() } : null)
    } catch {
      setStatus('作業をローカルに保存できませんでした。HTMLを書き出してください')
    }
  }

  async function loadFile(file: File, handle: SourceFileHandle | null = null): Promise<boolean> {
    if (saving.current || loadingStarted.current !== null) return false
    if (dirty && !window.confirm('未保存の変更を破棄して、別のHTMLを読み込みますか？')) return false
    beginFileLoading(file.name)
    try {
      const html = await file.text()
      const result = parseDeck(html)
      if (!result.ok) {
        if (!new DOMParser().parseFromString(html, 'text/html').querySelector('[data-slide-deck],[data-slide],[data-editable]')) {
          const analysis = detectLegacyImport(html)
          if (analysis.slides.length) {
            setLegacyImport({ fileName: file.name, analysis })
            setLegacySlides(analysis.slides.filter((slide) => slide.suggested).map((slide) => slide.id))
            setLegacyTexts(analysis.slides.flatMap((slide) => slide.texts.map((text) => text.id)))
            setLegacyPreviewSlide(analysis.slides[0].id)
            setImportIssue(null)
            setErrors([])
            setStatus('ページと文字の候補を確認してください')
            return false
          }
        }
        setImportIssue({ fileName: file.name, diagnostics: result.diagnostics, repaired: repairWhitespaceIds(html) })
        setCopyMessage('')
        setErrors([])
        setStatus('HTMLを読み込めませんでした')
        return false
      }
      if (pendingRecovery && !window.confirm('前回の未書き出し作業を破棄して、このHTMLを読み込みますか？')) return false
      setBaseDeck(result.deck)
      setRuntimeSource(null)
      bindSource(handle, html)
      setFileName(file.name)
      setHistory(createHistory({ source: result.deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: result.deck.comments }))
      setPendingRecovery(null)
      editGroup.current = null
      setActiveSlide(result.deck.slides[0].id)
      setSelectedId(null)
      setSelectedImageId(null)
      setSelectedElementId(null)
      setOverflow(false)
      setInspectorOpen(false)
      setErrors([])
      setImportIssue(null)
      setLegacyImport(null)
      setStatus(`${file.name} を読み込みました`)
      rememberFile(file.name, 'static', html, handle)
      return true
    } catch {
      setErrors(['ファイルを読み取れませんでした。もう一度お試しください。'])
      setStatus('ファイルの読み取りに失敗しました')
      return false
    } finally {
      endFileLoading()
    }
  }

  function applyLegacyImport() {
    if (!legacyImport || !legacyConversion?.html || legacyConversion.error) return
    if (pendingRecovery && !window.confirm('前回の未書き出し作業を破棄して、このHTMLを読み込みますか？')) return
    const result = parseDeck(legacyConversion.html)
    if (!result.ok) { setErrors(result.errors); return }
    setBaseDeck(result.deck)
    setRuntimeSource(null)
    bindSource(null)
    setFileName(legacyImport.fileName)
    setHistory(createHistory({ source: result.deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: result.deck.comments }))
    setPendingRecovery(null)
    editGroup.current = null
    setActiveSlide(result.deck.slides[0].id)
    setSelectedId(null)
    setSelectedImageId(null)
    setSelectedElementId(null)
    setOverflow(false)
    setInspectorOpen(false)
    setErrors([])
    setLegacyImport(null)
    setStatus(`${legacyImport.fileName} を変換して読み込みました。HTMLを書き出して保存してください`)
    rememberFile(legacyImport.fileName, 'static', result.deck.source, null)
  }

  function applyRepair() {
    if (!importIssue?.repaired) return
    const result = parseDeck(importIssue.repaired)
    if (!result.ok) return
    if (pendingRecovery && !window.confirm('前回の未書き出し作業を破棄して、このHTMLを読み込みますか？')) return
    setBaseDeck(result.deck)
    setRuntimeSource(null)
    bindSource(null)
    setFileName(importIssue.fileName)
    setHistory(createHistory({ source: result.deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: result.deck.comments }))
    setPendingRecovery(null)
    editGroup.current = null
    setActiveSlide(result.deck.slides[0].id)
    setSelectedId(null)
    setSelectedImageId(null)
    setSelectedElementId(null)
    setOverflow(false)
    setInspectorOpen(false)
    setImportIssue(null)
    setStatus(`${importIssue.fileName} のID前後の空白を修正して読み込みました。書き出して保存してください`)
    rememberFile(importIssue.fileName, 'static', result.deck.source, null)
  }

  async function copyRepairPrompt() {
    if (!importIssue) return
    try {
      await navigator.clipboard.writeText(aiRepairPrompt(importIssue.diagnostics))
      setCopyMessage('修正指示をコピーしました。元のHTMLファイルもAIに添付してください。')
    } catch {
      setCopyMessage('コピーできませんでした。下の文章を選択してコピーしてください。')
    }
  }

  function exportHtml() {
    try {
      const html = outputDocument()
      const reloaded = validateOutput(html, !!runtimeSource)
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const nextName = outputFileName(fileName)
      link.href = url
      link.download = nextName
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setBaseDeck(reloaded)
      setRuntimeSource(runtimeSource ? html : null)
      setHistory(createHistory({ source: reloaded.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: reloaded.comments }))
      bindSource(null, html)
      editGroup.current = null
      setFileName(nextName)
      setErrors([])
      setStatus(`${nextName} のダウンロードを開始しました`)
      rememberFile(nextName, runtimeSource ? 'playback' : 'static', html, null)
    } catch {
      setErrors(['HTMLを書き出せませんでした。もう一度お試しください。'])
    }
  }

  async function saveSource() {
    const handle = sourceHandle.current
    const snapshot = sourceSnapshot.current
    if (!handle || snapshot === null || saving.current) return
    saving.current = true
    try {
      const savedChanges = history.present
      const html = outputDocument()
      const reloaded = validateOutput(html, !!runtimeSource)
      await saveToSource(handle, snapshot, html, window.confirm)
      sourceSnapshot.current = html
      rememberFile(handle.name, runtimeSource ? 'playback' : 'static', html, handle)
      const unchangedWhileSaving = sameChanges(historyRef.current.present, savedChanges)
      if (unchangedWhileSaving) {
        setHistory(createHistory({ source: reloaded.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: reloaded.comments }))
        setBaseDeck(reloaded)
        setRuntimeSource(runtimeSource ? html : null)
      }
      editGroup.current = null
      setErrors([])
      setStatus(unchangedWhileSaving ? `${handle.name} を上書き保存しました` : `${handle.name} を保存しました。保存中に加えた変更は未保存です`)
    } catch (error) {
      setErrors([error instanceof Error ? error.message : '元ファイルへ保存できませんでした。HTMLを書き出してください。'])
    } finally {
      saving.current = false
    }
  }

  async function saveAs() {
    if (saving.current) return
    const picker = (window as Window & { showSaveFilePicker?: (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<SourceFileHandle> }).showSaveFilePicker
    if (!picker) {
      setErrors(['このブラウザでは保存先を選べません。HTMLを書き出してください。'])
      return
    }
    saving.current = true
    try {
      // Call the picker directly from the click or keyboard event to keep user activation.
      const handle = await picker.call(window, { suggestedName: fileName, types: [{ description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } }] })
      const savedChanges = history.present
      const html = outputDocument()
      const reloaded = validateOutput(html, !!runtimeSource)
      const overwrote = await saveToPickedFile(handle, sourceSnapshot.current, html, window.confirm)
      const unchangedWhileSaving = sameChanges(historyRef.current.present, savedChanges)
      bindSource(handle, html)
      setFileName(handle.name)
      rememberFile(handle.name, runtimeSource ? 'playback' : 'static', html, handle)
      if (unchangedWhileSaving) {
        setHistory(createHistory({ source: reloaded.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: reloaded.comments }))
        setBaseDeck(reloaded)
        setRuntimeSource(runtimeSource ? html : null)
      }
      editGroup.current = null
      setErrors([])
      setStatus(`${handle.name} を${overwrote ? '上書き保存' : '保存'}しました${unchangedWhileSaving ? '' : '。保存中に加えた変更は未保存です'}`)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setErrors([error instanceof Error ? error.message : '保存できませんでした。HTMLを書き出してください。'])
    } finally {
      saving.current = false
    }
  }

  function saveDocument() {
    if (canSaveSource) void saveSource()
    else void saveAs()
  }

  function updateText(id: string, value: string, group?: string) {
    const rendered = serializeDeck(deck, edits, formats, images, comments, links, geometry)
    const displayed = Array.from(new DOMParser().parseFromString(rendered, 'text/html').querySelectorAll('[data-editable]')).find((item) => item.getAttribute('data-editable') === id)?.textContent
    if (displayed === value) return
    if (!runtimeSource) {
      const rich = replaceInlineSourceText(rendered, id, value)
      if (rich) {
        setHistory((previous) => recordChange(previous, { ...previous.present, source: rich, texts: {}, formats: {}, images: {}, links: {}, geometry: {} }, '文字を編集', sameChanges, group))
        setTextSelection(null)
        setStatus('変更はまだ書き出されていません')
        return
      }
    }
    setHistory((previous) => recordChange(previous, { ...previous.present, texts: setEdit(deck, previous.present.texts, id, value) }, '文字を編集', sameChanges, group))
    setStatus('変更はまだ書き出されていません')
  }

  function updateFormat(id: string, property: FormatProperty, value: string | null) {
    editGroup.current = null
    if (runtimeSource && textSelection?.id === id) {
      setStatus('JS資料では選択した文字だけの書式変更に対応していません')
      return
    }
    if (!runtimeSource && textSelection?.id === id && ['fontFamily', 'fontSize', 'color', 'fontWeight', 'fontStyle', 'textDecoration'].includes(property)) {
      const rendered = serializeDeck(deck, edits, formats, images, comments, links, geometry)
      const rich = editInlineSource(rendered, id, textSelection.start, textSelection.end, property as InlineProperty, value)
      if (rich) {
        setHistory((previous) => recordChange(previous, { ...previous.present, source: rich, texts: {}, formats: {}, images: {}, links: {}, geometry: {} }, '選択文字の書式を変更', sameChanges))
        setStatus('選択した文字の書式を変更しました。変更はまだ書き出されていません')
        return
      }
      setTextSelection(null)
      setStatus('文字の選択範囲が変わりました。もう一度選択してください')
      return
    }
    let measuredSize: string | null = null
    if (property === 'autofit' && (value === 'shrink' || value === 'resize') && !selectedFormat.fontSize && !originalFormat.fontSize) {
      const liveDocument = document.querySelector<HTMLIFrameElement>('.main-frame iframe')?.contentDocument
      const liveTarget = Array.from(liveDocument?.querySelectorAll<HTMLElement>('[data-editable]') ?? []).find((item) => item.getAttribute('data-editable') === id)
      const size = liveTarget ? Number.parseFloat(liveDocument?.defaultView?.getComputedStyle(liveTarget).fontSize ?? '') : NaN
      if (Number.isFinite(size) && size >= 1 && size <= 300) measuredSize = `${Math.round(size)}px`
      else { setStatus('自動調整には計測できる文字サイズが必要です。先に文字サイズを指定してください'); return }
    }
    setHistory((previous) => {
      let nextFormats = setFormat(deck, previous.present.formats, id, property, value)
      if (measuredSize) nextFormats = setFormat(deck, nextFormats, id, 'fontSize', measuredSize)
      return recordChange(previous, { ...previous.present, formats: nextFormats }, '書式を変更', sameChanges)
    })
    setStatus('変更はまだ書き出されていません')
  }

  async function replaceImage(file: File, id: string) {
    try {
      const src = await imageFileDataUri(file)
      if (currentDeck.current !== deck) return
      editGroup.current = null
      setHistory((previous) => {
        if (imageCropSource(deck, id)) {
          const next = resetImageCrop(deck, id, src)
          const nextImages = { ...previous.present.images }
          delete nextImages[id]
          return recordChange(previous, { ...previous.present, source: next.source, images: nextImages }, '画像を差し替え', sameChanges)
        }
        return recordChange(previous, { ...previous.present, images: setImage(deck, previous.present.images, id, src) }, '画像を差し替え', sameChanges)
      })
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) {
      setErrors([error instanceof Error ? error.message : '画像を読み取れませんでした。'])
    }
  }

  function restoreImage(id: string) {
    editGroup.current = null
    setHistory((previous) => recordChange(previous, { ...previous.present, images: setImage(deck, previous.present.images, id, null) }, '画像を元に戻す', sameChanges))
    setStatus('変更はまだ書き出されていません')
  }

  function openCrop(id: string) {
    const frame = imageScreenFrame(id)
    if (!frame) { setErrors(['画像の表示領域を取得できませんでした。']); return }
    setCropFrame(frame)
    cropReturnFocus.current = document.activeElement as HTMLElement | null
    const doc = new DOMParser().parseFromString(deck.source, 'text/html')
    const target = Array.from(doc.querySelectorAll('img[data-editable-image]')).find((item) => item.getAttribute('data-editable-image') === id)
    const values = target?.getAttribute('data-image-crop')?.split(',').map(Number)
    setCropBounds(values?.length === 4 ? { left: values[0], top: values[1], right: values[2], bottom: values[3] } : { left: 0, top: 0, right: 0, bottom: 0 })
    setCropTarget(id)
    setCropError('')
    setObjectContext(null)
  }

  async function applyCrop() {
    if (!cropTarget || !cropPreviewSource || !validImageCrop(cropBounds)) return
    if (!Object.values(cropBounds).some((value) => value > 0)) { setCropTarget(null); return }
    const id = cropTarget
    const sourceAtStart = deck.source
    setCropBusy(true)
    try {
      const cropped = await croppedImageDataUri(cropPreviewSource, cropBounds)
      if (currentDeck.current.source !== sourceAtStart) throw new Error('編集中に資料が変わりました。切り抜きをやり直してください。')
      const next = setImageCrop(deck, id, cropPreviewSource, cropped, cropBounds)
      setHistory((previous) => {
        const nextImages = { ...previous.present.images }
        delete nextImages[id]
        return recordChange(previous, { ...previous.present, source: next.source, images: nextImages }, '画像を切り抜き', sameChanges)
      })
      setCropTarget(null)
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setCropError(error instanceof Error ? error.message : '画像を切り抜けませんでした。') }
    finally { setCropBusy(false) }
  }

  function undoCrop(id: string) {
    const next = resetImageCrop(deck, id)
    setHistory((previous) => recordChange(previous, { ...previous.present, source: next.source }, '画像の切り抜きを解除', sameChanges))
    setCropTarget(null)
    setStatus('変更はまだ書き出されていません')
  }

  function updateLink(value: string | null) {
    if (!linkTarget) return
    try {
      editGroup.current = null
      const next = setLink(deck, links, linkTarget.kind, linkTarget.id, value)
      // Validate the resulting HTML before recording it in history.
      serializeDeck(deck, edits, formats, images, comments, next, geometry)
      setHistory((previous) => recordChange(previous, { ...previous.present, links: next }, value === null ? 'リンクを削除' : 'リンクを変更', sameChanges))
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setErrors([error instanceof Error ? error.message : 'リンクを変更できませんでした。']) }
  }

  function updateGeometry(key: string, value: Geometry) {
    try {
      editGroup.current = null
      setHistory((previous) => recordChange(previous, { ...previous.present, geometry: setGeometry(deck, previous.present.geometry, key, value) }, '位置・大きさを変更', sameChanges))
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setErrors([error instanceof Error ? error.message : '位置・大きさを変更できませんでした。']) }
  }

  function changeAppearance(change: (current: Deck) => Deck, label: string, group?: string) {
    try {
      if (runtimeSource) throw new Error('JS資料ではスライドの見た目と構造を変更できません。')
      const current = parseDeck(serializeDeck(deck, edits, formats, images, comments, links, geometry))
      if (!current.ok) throw new Error(current.errors.join(' / '))
      const next = change(current.deck)
      if (!group) editGroup.current = null
      setHistory((previous) => recordChange(previous, { source: next.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: next.comments }, label, sameChanges, group))
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setErrors([error instanceof Error ? error.message : '図形・背景を変更できませんでした。']) }
  }

  function closeBackgroundDialog() {
    setBackgroundDialog(false)
    requestAnimationFrame(() => menuBar.current?.querySelector<HTMLButtonElement>('[aria-controls="slide-menu"]')?.focus())
  }

  function insertShape(kind: ShapeAppearance['kind']) {
    let addedId: string | null = null
    changeAppearance((current) => {
      const added = addShape(current, visibleSlideId, kind)
      addedId = added.id
      return added.deck
    }, '図形を追加')
    if (addedId) {
      setSelectedId(null)
      setSelectedImageId(null)
      setSelectedElementId(addedId)
      setInspectorOpen(true)
    }
  }

  function addDataObject(value: DataObject) {
    let addedId: string | null = null
    changeAppearance((current) => {
      const added = insertDataObject(current, visibleSlideId, value.kind === 'table' ? { x: 260, y: 170, width: 760, height: 350 } : { x: 290, y: 170, width: 700, height: 360 }, value)
      addedId = added.id
      return added.deck
    }, value.kind === 'table' ? '表を挿入' : 'グラフを挿入')
    if (addedId) {
      setSelectedId(null); setSelectedImageId(null); setSelectedElementId(addedId)
      setSelectedKeys([`element:${addedId}`]); setInspectorOpen(true)
    }
  }

  function changeDataObject(value: DataObject) {
    if (selectedElementId) changeAppearance((current) => updateDataObject(current, selectedElementId, value), value.kind === 'table' ? '表を編集' : 'グラフを編集', editGroup.current ?? undefined)
  }

  function beginTextInsert() {
    if (runtimeSource) return
    setOpenMenu(null)
    setFocusTextId(null)
    setPendingImage(null)
    setInsertionMode('text')
    setStatus('キャンバスをドラッグしてテキストボックスを配置します。Enterで中央に配置できます')
  }

  function cancelInsert() {
    setInsertionMode(null)
    setPendingImage(null)
    setStatus('挿入を中止しました')
  }

  async function chooseImage(file: File) {
    try {
      const src = await imageFileDataUri(file)
      setErrors([])
      setPendingImage(src)
      setInsertionMode('image')
      setStatus('キャンバスをドラッグして画像を配置します。Enterで中央に配置できます')
    } catch (error) {
      setPendingImage(null)
      setInsertionMode(null)
      setErrors([error instanceof Error ? error.message : '画像を読み込めませんでした。'])
    }
  }

  function insertOnCanvas(position: Geometry) {
    if (!insertionMode || (insertionMode === 'image' && !pendingImage)) return
    try {
      if (runtimeSource) throw new Error('JS資料では要素を挿入できません。')
      const current = parseDeck(serializeDeck(deck, edits, formats, images, comments, links, geometry))
      if (!current.ok) throw new Error(current.errors.join(' / '))
      const mode = insertionMode
      const added = mode === 'text' ? insertTextBox(current.deck, visibleSlideId, position) : insertImage(current.deck, visibleSlideId, position, pendingImage!)
      editGroup.current = null
      setHistory((previous) => recordChange(previous, { source: added.deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: added.deck.comments }, mode === 'text' ? 'テキストボックスを挿入' : '画像を挿入', sameChanges))
      setErrors([])
      setStatus('変更はまだ書き出されていません')
      setInsertionMode(null)
      setPendingImage(null)
      setSelectedId(mode === 'text' ? added.id : null)
      setSelectedImageId(mode === 'image' ? added.id : null)
      setFocusTextId(mode === 'text' ? added.id : null)
      setSelectedElementId(null)
      setInspectorOpen(true)
    } catch (error) { setErrors([error instanceof Error ? error.message : '要素を挿入できませんでした。']) }
  }

  function updateShape(shape: ShapeAppearance) {
    if (selectedElementId) changeAppearance((current) => setShape(current, selectedElementId, shape), '図形を変更', editGroup.current ?? undefined)
  }

  function updateImageAlt(id: string, value: string) {
    try {
      const next = setImageAlt(deck, id, value)
      setHistory((previous) => recordChange(previous, { ...previous.present, source: next.source }, '代替テキストを変更', sameChanges, `alt-${id}`))
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setErrors([error instanceof Error ? error.message : '代替テキストを変更できませんでした。']) }
  }

  function updateComment(target: CommentTarget, value: string, group?: string) {
    setHistory((previous) => recordChange(previous, { ...previous.present, comments: setComment(deck, previous.present.comments, target, value) },
      value.trim() || currentComment?.replies?.length ? 'コメントを編集' : 'コメントを削除', sameChanges, group))
    setStatus('変更はまだ書き出されていません')
  }

  function deleteComment(target: CommentTarget) {
    setHistory((previous) => recordChange(previous, { ...previous.present, comments: removeComment(previous.present.comments, target) }, 'コメントを削除', sameChanges))
    setStatus('変更はまだ書き出されていません')
  }

  function submitCommentCard(text: string, author: 'user' | 'ai') {
    setHistory((previous) => recordChange(previous, {
      ...previous.present,
      comments: currentComment
        ? addCommentReply(deck, previous.present.comments, commentTarget, author, text)
        : setComment(deck, previous.present.comments, commentTarget, text),
    }, currentComment ? 'コメントに返信' : 'コメントを追加', sameChanges))
    setStatus('変更はまだ書き出されていません')
  }

  function resolveComment(target: CommentTarget, resolved: boolean) {
    setHistory((previous) => recordChange(previous, {
      ...previous.present,
      comments: setCommentResolved(deck, previous.present.comments, target, resolved),
    }, resolved ? 'コメントを解決' : 'コメントを再開', sameChanges))
    setCommentCardOpen(!resolved)
    setStatus(resolved ? 'コメントをアーカイブしました' : 'コメントを再開しました')
  }

  function selectComment(item: SlideComment) {
    setActiveSlide(item.slideId)
    setSelectedId(item.kind === 'text' ? item.targetId ?? null : null)
    setSelectedImageId(item.kind === 'image' ? item.targetId ?? null : null)
    setSelectedElementId(item.kind === 'element' ? item.targetId ?? null : null)
    setSelectedKeys(item.kind === 'slide' ? [] : [`${item.kind}:${item.targetId}`])
    setInspectorOpen(true)
  }

  function replyToComment() {
    if (!currentComment || currentComment.resolved || !commentReply.trim()) return
    setHistory((previous) => recordChange(previous, { ...previous.present, comments: addCommentReply(deck, previous.present.comments, commentTarget, commentReply) }, 'コメントに返信', sameChanges))
    setCommentReply('')
    setStatus('変更はまだ書き出されていません')
  }

  function toggleCommentResolved(item: SlideComment) {
    const target: CommentTarget = { slideId: item.slideId, kind: item.kind, targetId: item.targetId }
    setHistory((previous) => recordChange(previous, { ...previous.present, comments: setCommentResolved(deck, previous.present.comments, target, !item.resolved) }, item.resolved ? 'コメントを再開' : 'コメントを解決', sameChanges))
    setStatus('変更はまだ書き出されていません')
  }

  async function copyCommentPrompt() {
    try {
      await navigator.clipboard.writeText(aiCommentPrompt(deck, comments))
      setCopyMessage('コメントの修正依頼をコピーしました。HTMLファイルもAIに添付してください。')
    } catch {
      setCopyMessage('コピーできませんでした。下の文章を選択してコピーしてください。')
    }
  }

  async function makePartialRequest() {
    if (!partialKind || !partialTargetId) return
    try {
      const field = partialFields.includes(partialField) ? partialField : partialFields[0]
      const request = createPartialRequest(deck, history.present, { slideId: visibleSlideId, kind: partialKind, targetId: partialTargetId, field }, partialInstruction, comments)
      partialOrigin.current = { source: history.present.source, fileName, runtimeSource }
      setPartialRequest(request)
      setPartialProposal(null)
      setPartialInput('')
      setPartialMessage('依頼を作成しました。AIの回答を下に貼り付けてください。')
      try { await navigator.clipboard.writeText(request.prompt); setPartialMessage('修正依頼をコピーしました。AIの回答を下に貼り付けてください。') }
      catch { setPartialMessage('コピーできませんでした。表示した依頼文を手動でコピーしてください。') }
    } catch (error) { setPartialMessage(error instanceof Error ? error.message : '依頼を作成できませんでした。') }
  }

  function inspectPartialProposal() {
    if (!partialRequest) return
    try {
      const proposal = parsePartialProposal(partialInput, partialRequest)
      if (!partialOrigin.current || partialOrigin.current.source !== history.present.source || partialOrigin.current.fileName !== fileName || partialOrigin.current.runtimeSource !== runtimeSource) throw new Error('依頼後に資料が変更されました。依頼を作り直してください。')
      if (currentPartialValue(deck, history.present, partialRequest.target) !== partialRequest.before) throw new Error('依頼後に対象が変更されました。依頼を作り直してください。')
      setPartialProposal(proposal)
      setPartialMessage('現在値と変更案を比較し、採用する場合はボタンを押してください。')
    } catch (error) { setPartialProposal(null); setPartialMessage(error instanceof Error ? error.message : '変更案を確認できませんでした。') }
  }

  function adoptPartialProposal() {
    if (!partialRequest || !partialProposal) return
    try {
      if (!partialOrigin.current || partialOrigin.current.source !== history.present.source || partialOrigin.current.fileName !== fileName || partialOrigin.current.runtimeSource !== runtimeSource) throw new Error('依頼後に資料が変更されました。依頼を作り直してください。')
      if (currentPartialValue(deck, history.present, partialRequest.target) !== partialRequest.before) throw new Error('依頼後に対象が変更されました。依頼を作り直してください。')
      let next: EditorChanges = history.present
      const { field, kind, targetId, value } = partialProposal
      if (field === 'text') next = { ...next, texts: setEdit(deck, next.texts, targetId, value as string) }
      else if (field === 'format') {
        let updated = next.formats
        for (const [property, setting] of Object.entries(value as TextFormat)) updated = setFormat(deck, updated, targetId, property as FormatProperty, setting)
        next = { ...next, formats: updated }
      }
      else if (field === 'image') next = { ...next, images: setImage(deck, next.images, targetId, value as string) }
      else if (field === 'geometry') next = { ...next, geometry: setGeometry(deck, next.geometry, `${kind}:${targetId}`, value as Geometry) }
      else {
        if (runtimeSource) throw new Error('JS資料の図形変更には対応していません。')
        const current = parseDeck(serializeDeck(deck, edits, formats, images, comments, links, geometry))
        if (!current.ok) throw new Error(current.errors.join(' / '))
        const changed = setShape(current.deck, targetId, value as ShapeAppearance)
        next = { source: changed.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: changed.comments }
      }
      const output = serializeDeck(field === 'shape' ? { ...deck, source: next.source } : runtimeSource ? { ...deck, source: runtimeSource } : deck, next.texts, next.formats, next.images, next.comments, next.links, next.geometry)
      validateOutput(output, !!runtimeSource)
      editGroup.current = null
      setHistory((previous) => recordChange(previous, next, 'AIの部分修正案を採用', sameChanges))
      setPartialProposal(null)
      setPartialRequest(null)
      partialOrigin.current = null
      setPartialInput('')
      setPartialMessage('変更案を採用しました。元に戻す操作ができます。')
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setPartialMessage(error instanceof Error ? error.message : '変更案を採用できませんでした。') }
  }

  function selectObject(kind: 'text' | 'image' | 'element', id: string, extend = false) {
    const key = `${kind}:${id}`
    const next = extend ? selectedKeys.includes(key) ? selectedKeys.filter((item) => item !== key) : [...selectedKeys, key] : [key]
    setSelectedKeys(next)
    const primary = next.at(-1)
    setSelectedId(primary?.startsWith('text:') ? primary.slice(5) : null)
    setSelectedImageId(primary?.startsWith('image:') ? primary.slice(6) : null)
    setSelectedElementId(primary?.startsWith('element:') ? primary.slice(8) : null)
    setTextSelection(null)
    setOverflow(false)
    setInspectorOpen(true)
  }

  function runArrange(action: ArrangeAction) {
    setOpenMenu(null)
    setObjectContext(null)
    try {
      if (!arrangeReady) throw new Error('座標付きの編集可能な要素を選択してください。')
      const current = parseDeck(serializeDeck(deck, edits, formats, images, comments, links, geometry))
      if (!current.ok) throw new Error(current.errors.join(' / '))
      const next = arrange(current.deck, visibleSlideId, selectedKeys, action)
      editGroup.current = null
      setHistory((previous) => recordChange(previous, { source: next.deck.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: next.deck.comments }, '要素を配置', sameChanges))
      setSelectedKeys(next.selectedKeys)
      if (action === 'delete') { setSelectedId(null); setSelectedImageId(null); setSelectedElementId(null) }
      if (action === 'duplicate') {
        const last = next.selectedKeys.at(-1)
        setSelectedId(last?.startsWith('text:') ? last.slice(5) : null)
        setSelectedImageId(last?.startsWith('image:') ? last.slice(6) : null)
        setSelectedElementId(last?.startsWith('element:') ? last.slice(8) : null)
      }
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) { setErrors([error instanceof Error ? error.message : '要素を配置できませんでした。']) }
  }

  function arrangeButtons(context = false) {
    const items: { action: ArrangeAction; label: string; minimum?: number }[] = [
      { action: 'front', label: '最前面へ' }, { action: 'forward', label: '前面へ' },
      { action: 'backward', label: '背面へ' }, { action: 'back', label: '最背面へ' },
      { action: 'left', label: '左揃え', minimum: 2 }, { action: 'hcenter', label: '左右中央揃え', minimum: 2 }, { action: 'right', label: '右揃え', minimum: 2 },
      { action: 'top', label: '上揃え', minimum: 2 }, { action: 'vcenter', label: '上下中央揃え', minimum: 2 }, { action: 'bottom', label: '下揃え', minimum: 2 },
      { action: 'distribute-h', label: '横方向に等間隔', minimum: 3 }, { action: 'distribute-v', label: '縦方向に等間隔', minimum: 3 },
      { action: 'page-hcenter', label: 'ページの左右中央に配置' }, { action: 'page-vcenter', label: 'ページの上下中央に配置' },
      { action: 'duplicate', label: '複製　⌘/Ctrl+D' }, { action: 'delete', label: '削除　Delete' },
    ]
    return <>{items.map(({ action, label, minimum }) => <button key={action} type="button" role={context ? 'menuitem' : undefined} disabled={!arrangeReady || selectedKeys.length < (minimum ?? 1)} onClick={() => runArrange(action)}>{label}</button>)}
      {!arrangeReady && <p className="menu-disabled-reason">座標付き編集レイヤーの要素を選択してください。JS資料では構造変更できません。</p>}</>
  }

  function changePage(kind: 'add' | 'reorder' | 'duplicate' | 'delete', id: string, destination?: number) {
    try {
      if (runtimeSource) throw new Error('JS資料ではページ操作に対応していません。')
      const index = deck.slides.findIndex((slide) => slide.id === id)
      if (index < 0) return
      if (kind === 'reorder' && destination === index) return
      const current = parseDeck(serializeDeck(deck, edits, formats, images, comments, links, geometry))
      if (!current.ok) throw new Error(current.errors.join(' / '))
      const next = kind === 'reorder'
        ? movePage(current.deck, id, destination ?? -1)
        : kind === 'add' ? addPage(current.deck, id) : kind === 'duplicate' ? duplicatePage(current.deck, id) : removePage(current.deck, id)
      editGroup.current = null
      setHistory((previous) => recordChange(previous, { source: next.source, texts: {}, formats: {}, images: {}, links: {}, geometry: {}, comments: next.comments },
        kind === 'add' ? '新しいスライド' : kind === 'duplicate' ? 'ページを複製' : kind === 'delete' ? 'ページを削除' : 'ページを並べ替え', sameChanges))
      if (kind === 'add' || kind === 'duplicate') setActiveSlide(next.slides[index + 1].id)
      else if (kind === 'delete') setActiveSlide(next.slides[Math.min(index, next.slides.length - 1)].id)
      else setActiveSlide(id)
      setSelectedId(null)
      setSelectedImageId(null)
      setSelectedElementId(null)
      setOverflow(false)
      setErrors([])
      setStatus('変更はまだ書き出されていません')
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'ページを変更できませんでした。'])
    }
  }

  function slideActionButtons(id: string, context = false) {
    const index = deck.slides.findIndex((slide) => slide.id === id)
    const disabledReason = runtimeSource ? 'JS資料ではスライドの構造を変更できません' : undefined
    const run = (kind: 'add' | 'duplicate' | 'delete' | 'reorder', destination?: number) => {
      setOpenMenu(null)
      setContextSlide(null)
      changePage(kind, id, destination)
    }
    return <>
      <button type="button" role={context ? 'menuitem' : undefined} disabled={!!runtimeSource} title={disabledReason} onClick={() => run('add')}>新しいスライド　⌘/Ctrl+M</button>
      <button type="button" role={context ? 'menuitem' : undefined} disabled={!!runtimeSource} title={disabledReason} onClick={() => run('duplicate')}>スライドを複製　⌘/Ctrl+D</button>
      <button type="button" role={context ? 'menuitem' : undefined} disabled={!!runtimeSource || index <= 0} title={disabledReason} onClick={() => run('reorder', index - 1)}>前へ移動</button>
      <button type="button" role={context ? 'menuitem' : undefined} disabled={!!runtimeSource || index >= deck.slides.length - 1} title={disabledReason} onClick={() => run('reorder', index + 1)}>次へ移動</button>
      <button type="button" role={context ? 'menuitem' : undefined} disabled={!!runtimeSource || deck.slides.length <= 1} title={disabledReason ?? (deck.slides.length <= 1 ? '最後のスライドは削除できません' : undefined)} onClick={() => run('delete')}>スライドを削除　Delete</button>
      {!context && <><span className="menu-separator" role="separator" /><button type="button" disabled={!!runtimeSource} title={disabledReason} onClick={() => { setOpenMenu(null); setBackgroundDialog(true) }}>背景を変更</button></>}
      {runtimeSource && <p className="menu-disabled-reason">JS資料ではスライドの構造を変更できません。</p>}
    </>
  }

  function finishSlideDrag() {
    draggingSlide.current = null
    setDraggingSlideId(null)
    setDropPosition(null)
  }

  function dropSlide(event: React.DragEvent<HTMLDivElement>, targetIndex: number) {
    const sourceId = draggingSlide.current
    if (!sourceId || runtimeSource) return
    event.preventDefault()
    const target = event.currentTarget.getBoundingClientRect()
    const after = event.clientY >= target.top + target.height / 2
    const sourceIndex = deck.slides.findIndex((slide) => slide.id === sourceId)
    finishSlideDrag()
    if (sourceIndex < 0) return
    const insertionIndex = targetIndex + (after ? 1 : 0)
    changePage('reorder', sourceId, insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex)
  }

  return (
    <>
    <div className="app-shell" inert={startupLoading || loadingFile !== null} aria-busy={startupLoading || loadingFile !== null}>
      <header className="app-header">
        <div className="document-icon" aria-hidden="true"><span /></div>
        <div className="header-title-group">
          <div className="document-title" title={fileName}>{deck.title}</div>
          <nav className="menu-row" aria-label="メニュー" ref={menuBar} onKeyDown={(event) => {
            const triggers = Array.from(menuBar.current?.querySelectorAll<HTMLButtonElement>('.menu-trigger') ?? [])
            const trigger = (event.target as HTMLElement).closest('.menu-group')?.querySelector<HTMLButtonElement>('.menu-trigger')
            const index = trigger ? triggers.indexOf(trigger) : -1
            if (index < 0) return
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault()
              const next = triggers[(index + (event.key === 'ArrowRight' ? 1 : -1) + triggers.length) % triggers.length]
              next.focus()
              if (openMenu) setOpenMenu(next.getAttribute('aria-controls')?.replace('-menu', '') as typeof openMenu)
            } else if (event.key === 'ArrowDown' && event.target === trigger) {
              event.preventDefault()
              setOpenMenu(trigger.getAttribute('aria-controls')?.replace('-menu', '') as typeof openMenu)
              requestAnimationFrame(() => trigger.parentElement?.querySelector<HTMLButtonElement>('.menu-panel button:not(:disabled)')?.focus())
            }
          }}>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="file-menu" aria-expanded={openMenu === 'file'} onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}>ファイル</button>
              {openMenu === 'file' && <div className="menu-panel" id="file-menu">
                {'showOpenFilePicker' in window && <button type="button" onClick={() => { setOpenMenu(null); void pickHtml(false) }}>元ファイルを開く</button>}
                <button type="button" onClick={() => { setOpenMenu(null); fileInput.current?.click() }}>{'showOpenFilePicker' in window ? 'ファイル選択で読み込む' : '読み込む'}</button>
                {'showOpenFilePicker' in window && <button type="button" onClick={() => { setOpenMenu(null); void pickHtml(true) }}>JS資料を元ファイルから開く</button>}
                <button type="button" onClick={() => { setOpenMenu(null); playbackInput.current?.click() }}>JS資料を読み込む</button>
                <span className="menu-separator" role="separator" />
                <button type="button" disabled={!canSaveSource && !('showSaveFilePicker' in window)} title={!canSaveSource && !('showSaveFilePicker' in window) ? 'このブラウザでは直接保存できません。HTMLを書き出してください。' : undefined} onClick={() => { setOpenMenu(null); saveDocument() }}>保存</button>
                {'showSaveFilePicker' in window && <button type="button" onClick={() => { setOpenMenu(null); void saveAs() }}>保存先を選んで保存</button>}
                <button type="button" onClick={() => { setOpenMenu(null); exportHtml() }}>HTMLを書き出す</button>
                <button type="button" disabled={!!runtimeSource || pngBusy} title={runtimeSource ? 'JS資料の動的表示はPNGに固定できません' : undefined} onClick={() => { setOpenMenu(null); void exportPng() }}>{pngBusy ? 'PNGを作成中…' : '現在のスライドをPNGでダウンロード'}</button>
                <button type="button" onClick={() => { setOpenMenu(null); openPrintView() }}>PDF用に開く</button>
                {runtimeSource && <p className="menu-disabled-reason">JS資料のPNGは動的表示を安全に固定できません。</p>}
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="edit-menu" aria-expanded={openMenu === 'edit'} onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}>編集</button>
              {openMenu === 'edit' && <div className="menu-panel" id="edit-menu">
                <button type="button" disabled={history.past.length === 0} onClick={() => { editGroup.current = null; setHistory(undo); setOpenMenu(null) }}>元に戻す　⌘/Ctrl+Z</button>
                <button type="button" disabled={history.future.length === 0} onClick={() => { editGroup.current = null; setHistory(redo); setOpenMenu(null) }}>やり直す　⌘/Ctrl+Shift+Z</button>
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="view-menu" aria-expanded={openMenu === 'view'} onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}>表示</button>
              {openMenu === 'view' && <div className="menu-panel" id="view-menu">
                <button type="button" onClick={() => { setOpenMenu(null); openPreview() }}>全画面プレビュー</button>
                <button type="button" onClick={() => { setOpenMenu(null); openPlayback() }}>再生モードを開く</button>
                <button type="button" onClick={() => focusInspector('details')}>詳細設定パネルを表示</button>
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="insert-menu" aria-expanded={openMenu === 'insert'} onClick={() => setOpenMenu(openMenu === 'insert' ? null : 'insert')}>挿入</button>
              {openMenu === 'insert' && <div className="menu-panel" id="insert-menu">
                <button type="button" disabled={!!runtimeSource} title={runtimeSource ? 'JS資料では要素を挿入できません' : undefined} onClick={beginTextInsert}>テキストボックス</button>
                <button type="button" disabled={!!runtimeSource} title={runtimeSource ? 'JS資料では要素を挿入できません' : undefined} onClick={() => { setOpenMenu(null); insertImageInput.current?.click() }}>画像 → パソコンからアップロード</button>
                <button type="button" disabled={!!runtimeSource} title={runtimeSource ? 'JS資料では要素を挿入できません' : undefined} onClick={() => { setOpenMenu(null); setTableDialog(true) }}>表</button>
                <button type="button" disabled={!!runtimeSource} title={runtimeSource ? 'JS資料では要素を挿入できません' : undefined} onClick={() => { setOpenMenu(null); addDataObject({ kind: 'chart', title: 'グラフ', points: [{ label: '項目 1', value: 10 }, { label: '項目 2', value: 20 }, { label: '項目 3', value: 15 }] }) }}>グラフ → 横棒</button>
                <span className="menu-separator" role="separator" />
                {(['rectangle', 'ellipse', 'line'] as const).map((kind) => <button key={kind} type="button" disabled={!!runtimeSource} title={runtimeSource ? 'JS資料では要素を挿入できません' : undefined} onClick={() => { setOpenMenu(null); insertShape(kind) }}>{({ rectangle: '図形 → 四角形', ellipse: '図形 → 楕円', line: '線' })[kind]}</button>)}
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="slide-menu" aria-expanded={openMenu === 'slide'} onClick={() => setOpenMenu(openMenu === 'slide' ? null : 'slide')}>スライド</button>
              {openMenu === 'slide' && <div className="menu-panel" id="slide-menu">{slideActionButtons(visibleSlideId)}<button type="button" disabled={!!runtimeSource} onClick={() => { setOpenMenu(null); document.getElementById('slide-transition')?.focus() }}>切り替え効果</button></div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="layout-menu" aria-expanded={openMenu === 'layout'} onClick={() => setOpenMenu(openMenu === 'layout' ? null : 'layout')}>レイアウト</button>
              {openMenu === 'layout' && <div className="menu-panel" id="layout-menu">
                {([['blank', '空白'], ['title', 'タイトルのみ'], ['title-body', 'タイトルと本文'], ['two-columns', '2列']] as [SlideLayout, string][]).map(([value, label]) => <button key={value} type="button" disabled={!!runtimeSource || !canApplySlideLayout(deck, visibleSlideId)} aria-current={active.layout === value ? 'true' : undefined} onClick={() => { setOpenMenu(null); changeAppearance((current) => setSlideLayout(current, visibleSlideId, value), 'レイアウトを変更') }}>{label}</button>)}
                {!canApplySlideLayout(deck, visibleSlideId) && <p className="menu-disabled-reason">既存の独自HTMLは配置を保護します。空白スライドで使ってください。</p>}
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="arrange-menu" aria-expanded={openMenu === 'arrange'} onClick={() => setOpenMenu(openMenu === 'arrange' ? null : 'arrange')}>配置</button>
              {openMenu === 'arrange' && <div className="menu-panel arrange-menu" id="arrange-menu">
                <button type="button" disabled={!selectedGeometry} onClick={() => focusInspector('geometry')}>位置と大きさを設定</button>
                <span className="menu-separator" role="separator" />
                {arrangeButtons()}
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="format-menu" aria-expanded={openMenu === 'format'} onClick={() => setOpenMenu(openMenu === 'format' ? null : 'format')}>表示形式</button>
              {openMenu === 'format' && <div className="menu-panel" id="format-menu">
                <button type="button" disabled={!selected} onClick={() => { if (selected) updateFormat(selected.id, 'fontWeight', (rangeValue('fontWeight') ?? selectedFormat.fontWeight) === 'bold' ? 'normal' : 'bold'); setOpenMenu(null) }}>太字</button>
                <button type="button" disabled={!selected} onClick={() => { if (selected) updateFormat(selected.id, 'fontStyle', (rangeValue('fontStyle') ?? selectedFormat.fontStyle) === 'italic' ? 'normal' : 'italic'); setOpenMenu(null) }}>斜体　⌘/Ctrl+I</button>
                <button type="button" disabled={!selected} onClick={() => { if (selected) updateFormat(selected.id, 'textDecoration', (rangeValue('textDecoration') ?? selectedFormat.textDecoration) === 'underline' ? 'none' : 'underline'); setOpenMenu(null) }}>下線　⌘/Ctrl+U</button>
                <button type="button" disabled={!selected} onClick={() => { if (selected) updateFormat(selected.id, 'listStyle', currentList === 'bullet' ? 'none' : 'bullet'); setOpenMenu(null) }}>箇条書き　⌘/Ctrl+Shift+8</button>
                <button type="button" disabled={!selected} onClick={() => focusInspector('format')}>文字色・サイズ・行揃え</button>
                <button type="button" disabled={!selectedShape && !selectedImage} onClick={() => focusInspector(selectedShape ? 'shape' : 'image-alt')}>{selectedShape ? '図形の設定' : '画像の設定'}</button>
              </div>}
            </div>
            <div className="menu-group">
              <button className="menu-trigger" type="button" aria-controls="accessibility-menu" aria-expanded={openMenu === 'accessibility'} onClick={() => setOpenMenu(openMenu === 'accessibility' ? null : 'accessibility')}>アクセシビリティ</button>
              {openMenu === 'accessibility' && <div className="menu-panel" id="accessibility-menu">
                <button type="button" disabled={!!runtimeSource} onClick={inspectAccessibility}>現在のスライドを確認</button>
                {runtimeSource && <p className="menu-disabled-reason">JS資料の動的表示は検査できません。</p>}
              </div>}
            </div>
          </nav>
        </div>
        <button className={`comment-mode-button ${commentMode ? 'active' : ''}`} type="button" aria-label={commentMode ? 'コメントモードを終了' : 'コメントモードを開始'} title={commentMode ? 'コメントモードを終了' : 'コメントモードを開始'} aria-pressed={commentMode} onClick={() => { setCommentMode((value) => !value); setCommentCardOpen(false); setInsertionMode(null); setPendingImage(null); setSelectedKeys([]); setSelectedId(null); setSelectedImageId(null); setSelectedElementId(null); setObjectContext(null); setContextSlide(null); setOpenMenu(null) }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z" /><path d="M8 9h8M8 12h5" /></svg></button>
        <button className="slideshow-button" type="button" onClick={openPresentation}>スライドショー</button>
          <input ref={fileInput} type="file" accept=".html,.htm,text/html" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            if (file) void loadFile(file)
            event.currentTarget.value = ''
          }} />
          <input ref={playbackInput} type="file" accept=".html,.htm,text/html" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            if (file) void loadPlayback(file)
            event.currentTarget.value = ''
          }} />
          <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            if (file && selectedImageId) void replaceImage(file, selectedImageId)
            event.currentTarget.value = ''
          }} />
          <input ref={insertImageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            if (file) void chooseImage(file)
            event.currentTarget.value = ''
          }} />
          <input ref={backgroundImageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            if (file) void imageFileDataUri(file).then((src) => changeAppearance((current) => setSlideBackgroundImage(current, visibleSlideId, src), '背景画像を変更')).catch((error) => setErrors([error instanceof Error ? error.message : '背景画像を読み込めませんでした。']))
            event.currentTarget.value = ''
          }} />
      </header>
      <div className="toolbar" role="toolbar" aria-label="編集ツール">
        <button className="tool-button" type="button" aria-label="元に戻す" title="元に戻す (⌘/Ctrl+Z)" disabled={history.past.length === 0} onClick={() => { editGroup.current = null; setHistory(undo) }}>↶</button>
        <button className="tool-button" type="button" aria-label="やり直す" title="やり直す (⌘/Ctrl+Shift+Z)" disabled={history.future.length === 0} onClick={() => { editGroup.current = null; setHistory(redo) }}>↷</button>
        <span className="tool-divider" />
        {commentMode ? <>
        <span className="active-tool">スライドや要素を選んでコメント</span>
        <div className={`save-indicator ${dirty ? 'dirty' : ''}`} aria-live="polite">● {dirty ? '未保存の変更' : '変更なし'}</div>
        </> : <>
        <button className={`tool-button ${insertionMode ? '' : 'selected-tool'}`} type="button" aria-label="選択ツール" title="選択ツール" aria-pressed={!insertionMode} onClick={cancelInsert}>↖</button>
        <span className="tool-divider" />
        <button className="tool-button" type="button" disabled={!!runtimeSource} title={runtimeSource ? 'JS資料ではスライドの構造を変更できません' : '新しいスライド (⌘/Ctrl+M)'} onClick={() => changePage('add', visibleSlideId)}>＋ 新しいスライド</button>
        <span className="tool-divider" />
        <button className={`tool-button ${insertionMode === 'text' ? 'selected-tool' : ''}`} type="button" disabled={!!runtimeSource} aria-pressed={insertionMode === 'text'} onClick={beginTextInsert}>Aa テキストボックス</button>
        <select className="shape-insert" aria-label="図形を挿入" value="" disabled={!!runtimeSource} onChange={(event) => { if (event.target.value) insertShape(event.target.value as ShapeAppearance['kind']) }}><option value="">▢ 図形を追加</option><option value="rectangle">四角形</option><option value="ellipse">楕円</option><option value="line">線</option></select>
        <button className={`tool-button ${insertionMode === 'image' ? 'selected-tool' : ''}`} type="button" disabled={!!runtimeSource} aria-pressed={insertionMode === 'image'} onClick={() => insertImageInput.current?.click()}>▧ 画像</button>
        {insertionMode && <button className="tool-button" type="button" onClick={() => insertOnCanvas({ x: 440, y: 280, width: 400, height: 160 })}>中央に配置</button>}
        {insertionMode && <button className="tool-button" type="button" onClick={cancelInsert}>挿入を中止</button>}
        <span className="tool-divider" />
        {selected ? <>
          <span className="active-tool">テキスト</span>
          {textSelection?.id === selected.id && <span className="active-tool" role="status">{textSelection.end - textSelection.start}文字を選択中</span>}
          <button className="tool-button" type="button" aria-label="太字" aria-pressed={(rangeValue('fontWeight') ?? selectedFormat.fontWeight) === 'bold'} onClick={() => updateFormat(selected.id, 'fontWeight', (rangeValue('fontWeight') ?? selectedFormat.fontWeight) === 'bold' ? 'normal' : 'bold')}>B</button>
          <button className="tool-button" type="button" aria-label="斜体" aria-pressed={(rangeValue('fontStyle') ?? selectedFormat.fontStyle) === 'italic'} onClick={() => updateFormat(selected.id, 'fontStyle', (rangeValue('fontStyle') ?? selectedFormat.fontStyle) === 'italic' ? 'normal' : 'italic')}><i>I</i></button>
          <button className="tool-button" type="button" aria-label="下線" aria-pressed={(rangeValue('textDecoration') ?? selectedFormat.textDecoration) === 'underline'} onClick={() => updateFormat(selected.id, 'textDecoration', (rangeValue('textDecoration') ?? selectedFormat.textDecoration) === 'underline' ? 'none' : 'underline')}><u>U</u></button>
          <select className="toolbar-select" aria-label="フォント" value={rangeValue('fontFamily') ?? selectedFormat.fontFamily ?? originalFormat.fontFamily ?? ''} onChange={(event) => updateFormat(selected.id, 'fontFamily', event.target.value || null)}><option value="">元のフォント</option>{['Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Tahoma', 'Courier New', 'sans-serif', 'serif', 'monospace'].map((font) => <option key={font} value={font}>{font}</option>)}</select>
          <label className="toolbar-label">文字サイズ <input type="number" min="1" max="300" aria-label="文字サイズ" value={(rangeValue('fontSize') ?? selectedFormat.fontSize)?.replace('px', '') ?? ''} placeholder={originalFormat.fontSize?.replace('px', '') ?? 'CSS'} onChange={(event) => { const value = event.target.value; if (value === '') updateFormat(selected.id, 'fontSize', null); else if (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 300) updateFormat(selected.id, 'fontSize', `${Number(value)}px`) }} /></label>
          <label className="toolbar-label">文字色 <input type="color" aria-label="文字色" value={rangeValue('color') ?? selectedFormat.color ?? originalFormat.color ?? '#263238'} onChange={(event) => updateFormat(selected.id, 'color', event.target.value)} /></label>
          <select className="toolbar-select" aria-label="行揃え" value={selectedFormat.textAlign ?? ''} onChange={(event) => updateFormat(selected.id, 'textAlign', event.target.value || null)}><option value="">元の行揃え</option><option value="left">左揃え</option><option value="center">中央揃え</option><option value="right">右揃え</option><option value="justify">両端揃え</option></select>
          <button className="tool-button" type="button" aria-label="箇条書き" aria-pressed={currentList === 'bullet'} onClick={() => updateFormat(selected.id, 'listStyle', currentList === 'bullet' ? 'none' : 'bullet')}>• 箇条書き</button>
          <select className="toolbar-select" aria-label="行間" value={selectedFormat.lineHeight ?? originalFormat.lineHeight ?? ''} onChange={(event) => updateFormat(selected.id, 'lineHeight', event.target.value || null)}><option value="">元の行間</option><option value="1">1</option><option value="1.15">1.15</option><option value="1.5">1.5</option><option value="2">2</option></select>
        </> : selectedImage ? <><span className="active-tool">画像</span><button className="tool-button" type="button" onClick={() => imageInput.current?.click()}>画像を差し替え</button><button className="tool-button" type="button" onClick={() => openCrop(selectedImage.id)}>切り抜き</button><button className="tool-button" type="button" onClick={() => focusInspector('image-alt')}>代替テキスト</button></> : selectedShape ? <><span className="active-tool">図形</span><button className="tool-button" type="button" onClick={() => focusInspector('shape')}>塗り・枠線</button></> : selectedDataObject ? <><span className="active-tool">{selectedDataObject.kind === 'table' ? '表' : 'グラフ'}</span><button className="tool-button" type="button" onClick={() => focusInspector('details')}>データを編集</button></> : selectedElement ? <><span className="active-tool">要素</span><button className="tool-button" type="button" disabled={!selectedGeometry} onClick={() => focusInspector('geometry')}>位置と大きさ</button></> : <span className="active-tool">スライド</span>}
        <button className="tool-button" type="button" onClick={() => focusInspector('details')}>詳細設定</button>
        <button className="tool-button" type="button" onClick={() => focusInspector('ai')}>AI</button>
        <button className="tool-button" type="button" onClick={() => focusInspector('comments')}>コメント</button>
        <div className={`save-indicator ${dirty ? 'dirty' : ''}`} role="status">● {dirty ? '未保存の変更（書き出しまたは保存が必要）' : canSaveSource ? '元ファイルと同じ状態' : '未変更（元ファイルへの自動保存なし）'}</div>
        </>}
      </div>
      {runtimeSource && !playback && <p className="playback-warning">JS資料は静的な編集画面で開いています。スライドの追加・複製・削除・移動は構造変更の安全性を確認するまで利用できません。「スライドショー」または「再生モードを開く」を押すと資料内のコードを隔離して実行します。資料自身の外部ページ移動による通信は完全には防げないため、信頼できる資料だけ再生してください。</p>}
      {slideAudit && auditSlideId === visibleSlideId && <section className="accessibility-audit" id="slide-accessibility-audit" tabIndex={-1} aria-label="現在のスライドのアクセシビリティ確認">
        <div className="diagnostic-heading"><h2>スライドのアクセシビリティ</h2><button type="button" onClick={() => setSlideAudit(null)} aria-label="確認を閉じる">×</button></div>
        <p>読み上げ順はHTML内の順番です。見た目の位置と異なる場合があります。</p>
        <h3>読み上げ順</h3>
        <ol>{slideAudit.order.map((item, index) => <li key={`${index}-${item.label}`}>{item.key ? <button type="button" onClick={() => selectObject(item.kind, item.key!.slice(item.key!.indexOf(':') + 1))}>{item.label}</button> : item.label}</li>)}</ol>
        {slideAudit.order.length === 0 && <p>読み上げる内容が見つかりませんでした。</p>}
        <h3>確認が必要な項目（{slideAudit.issues.length}件）</h3>
        {slideAudit.issues.length ? <ul>{slideAudit.issues.map((issue, index) => <li key={index}>{issue.key ? <button type="button" onClick={() => { const [kind, id] = issue.key!.split(':'); selectObject(kind as 'text' | 'image' | 'element', id); if (kind === 'image') focusInspector('image-alt') }}>{issue.message}</button> : issue.message}</li>)}</ul> : <p>検査できた範囲では指摘がありません。</p>}
        <p className="help-text">単色の背景と文字だけを判定します。背景画像・透過・重なりなど {slideAudit.skippedContrast} 箇所は自動判定できません。空の alt が装飾画像に適切かは人が確認してください。編集後は「再確認」を押してください。結果はWCAG適合の保証ではありません。</p>
        <button type="button" onClick={inspectAccessibility}>再確認</button>
      </section>}
      {errors.length > 0 && <div className="error-panel" role="alert"><strong>読み込み・書き出しを確認してください</strong><ul>{errors.map((error, index) => <li key={`${index}-${error}`}>{error}</li>)}</ul><button type="button" onClick={() => setErrors([])} aria-label="エラーを閉じる">×</button></div>}
      {pendingRecovery && <section className="recovery-panel" aria-label="作業の復元">
        <strong>前回の作業が残っています</strong>
        <p>{pendingRecovery.fileName} の未書き出しの文字・書式・画像・リンク・位置・図形・背景・ページ・コメント変更を復元できます。復元するまで現在の資料には適用されません。</p>
        <button type="button" onClick={restoreWork}>作業を復元</button>
        <button type="button" onClick={discardRecovery}>破棄</button>
      </section>}
      {lastFile && !pendingRecovery && <section className="recovery-panel" aria-label="前回のファイル">
        <strong>前回のファイルを開けます</strong>
        <p>{lastFile.fileName} を元ファイルから開きます。ブラウザがファイルへのアクセス許可を確認する場合があります。</p>
        <button type="button" onClick={() => void reopenLastFile()}>{lastFile.fileName} を開く</button>
        <button type="button" onClick={() => setLastFile(null)}>閉じる</button>
      </section>}
      {legacyImport && <section className="legacy-import-panel" role="dialog" aria-modal="true" aria-label="既存HTMLの取り込み確認">
        <div className="diagnostic-heading"><h2>{legacyImport.fileName} の取り込み候補</h2><button type="button" onClick={() => setLegacyImport(null)} aria-label="取り込みを中止">×</button></div>
        <p>候補を確認し、ページと編集する文字を選んでください。変換後の表示を確認してから読み込みます。</p>
        {legacyImport.analysis.warnings.map((warning, index) => <p className="legacy-warning" key={index}>{warning}</p>)}
        <div className="legacy-candidates">{legacyImport.analysis.slides.map((slide, index) => <div className="legacy-candidate" key={slide.id}>
          <label><input type="checkbox" checked={legacySlides.includes(slide.id)} onChange={(event) => setLegacySlides((current) => event.target.checked ? [...current, slide.id] : current.filter((id) => id !== slide.id))} /> ページ候補 {index + 1}{slide.suggested ? '' : '（代替）'}: {slide.label}</label>
          {legacySlides.includes(slide.id) && <div className="legacy-texts">{slide.texts.length ? slide.texts.map((item) => <label key={item.id}><input type="checkbox" checked={legacyTexts.includes(item.id)} onChange={(event) => setLegacyTexts((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /> {item.label}</label>) : <span>文字候補はありません</span>}</div>}
        </div>)}</div>
        {legacyConversion?.error && <p role="alert">{legacyConversion.error}</p>}
        {legacyConversion?.html && <><h3>変換結果の確認</h3><p>{legacySlides.length}ページ、編集する文字 {legacyTexts.filter((id) => legacyImport.analysis.slides.some((slide) => legacySlides.includes(slide.id) && slide.texts.some((text) => text.id === id))).length}件</p><label className="legacy-preview-picker">確認するページ <select value={legacySlides.includes(legacyPreviewSlide) ? legacyPreviewSlide : legacySlides[0]} onChange={(event) => setLegacyPreviewSlide(event.target.value)}>{legacyImport.analysis.slides.filter((slide) => legacySlides.includes(slide.id)).map((slide) => <option key={slide.id} value={slide.id}>{slide.label}</option>)}</select></label><div className="legacy-preview-viewport"><iframe className="legacy-preview" title="変換後のHTML" sandbox="" srcDoc={legacyPreview} /></div></>}
        <div className="legacy-actions"><button type="button" disabled={!legacyConversion?.html} onClick={applyLegacyImport}>この結果を読み込む</button><button type="button" onClick={() => setLegacyImport(null)}>中止</button></div>
      </section>}
      {importIssue && <section className="diagnostic-panel" role="alert" aria-label="読み込み診断">
        <div className="diagnostic-heading"><h2>{importIssue.fileName} の読み込み診断</h2><button type="button" onClick={() => setImportIssue(null)} aria-label="診断を閉じる">×</button></div>
        <p>元の資料は読み込まれていません。次の箇所を修正してください。</p>
        <ol>{importIssue.diagnostics.map((item, index) => <li key={index}><strong>{item.line ? `${item.line}行${item.column ? `${item.column}列` : ''}` : '位置を特定できません'}</strong> · {item.location}<br />{item.message}</li>)}</ol>
        {importIssue.repaired && <div className="repair-suggestion"><strong>安全な修正案</strong><p>スライド・文字・画像IDの前後の空白だけを除去します。適用後もHTMLを書き出して保存してください。</p><button type="button" onClick={applyRepair}>修正案を適用して読み込む</button></div>}
        <div className="ai-repair"><button type="button" onClick={() => void copyRepairPrompt()}>AIへの修正指示をコピー</button><p role="status">{copyMessage || 'コピー後、元のHTMLファイルもAIに添付してください。'}</p><details><summary>修正指示を表示</summary><textarea readOnly value={aiRepairPrompt(importIssue.diagnostics)} aria-label="AIへの修正指示" /></details></div>
      </section>}
      <div className={`workspace ${commentMode ? 'commenting-workspace' : ''}`}>
        <aside className="slide-sidebar" aria-label="スライド一覧">
          <h2>スライド</h2>
          <div className="slide-list">
            {deck.slides.map((slide, index) => <div key={slide.id} className={`slide-entry ${draggingSlideId === slide.id ? 'dragging' : ''} ${dropPosition?.id === slide.id ? dropPosition.after ? 'drop-after' : 'drop-before' : ''}`}
              onDragOver={(event) => {
                if (!draggingSlide.current || commentMode || runtimeSource) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const bounds = event.currentTarget.getBoundingClientRect()
                setDropPosition({ id: slide.id, after: event.clientY >= bounds.top + bounds.height / 2 })
              }}
              onDrop={(event) => dropSlide(event, index)}
            ><button type="button" data-slide-id={slide.id} className={`slide-item ${slide.id === visibleSlideId ? 'active' : ''}`} draggable={!commentMode && !runtimeSource && deck.slides.length > 1}
              onContextMenu={(event) => {
                if (commentMode) return
                event.preventDefault()
                setActiveSlide(slide.id)
                setSelectedId(null)
                setSelectedImageId(null)
                setSelectedElementId(null)
                setOpenMenu(null)
                setContextSlide({ id: slide.id, x: Math.min(event.clientX, window.innerWidth - 250), y: Math.min(event.clientY, window.innerHeight - 260) })
              }}
              onDragStart={(event) => {
                draggingSlide.current = slide.id
                setDraggingSlideId(slide.id)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', slide.id)
              }}
              onDragEnd={finishSlideDrag}
              onKeyDown={(event) => {
                if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
                  event.preventDefault()
                  const next = deck.slides[index + (event.key === 'ArrowUp' ? -1 : 1)]
                  if (!next) return
                  const target = Array.from(event.currentTarget.closest('aside')?.querySelectorAll<HTMLButtonElement>('.slide-item') ?? []).find((item) => item.dataset.slideId === next.id)
                  target?.click()
                  target?.focus()
                  return
                }
                if (commentMode) return
                if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
                  event.preventDefault()
                  setActiveSlide(slide.id)
                  setContextSlide({ id: slide.id, x: 24, y: 90 })
                  return
                }
                if (runtimeSource || !(event.metaKey || event.ctrlKey) || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
                event.preventDefault()
                const destination = index + (event.key === 'ArrowUp' ? -1 : 1)
                if (destination >= 0 && destination < deck.slides.length) changePage('reorder', slide.id, destination)
              }}
              title={runtimeSource ? 'JS資料では並べ替えできません' : '↑・↓で前後のスライドへ移動／ドラッグして並べ替え（⌘/Ctrl+↑・↓）'}
              onClick={() => { setActiveSlide(slide.id); setSelectedId(null); setSelectedImageId(null); setSelectedElementId(null); setOverflow(false); setInspectorOpen(false); setCommentCardOpen(commentMode) }} aria-current={slide.id === visibleSlideId ? 'page' : undefined}>
              <span className="slide-number">{index + 1}</span>
              <span className="thumbnail-shell"><SlideFrame deck={deck} edits={edits} formats={formats} images={images} links={links} geometry={geometry} slideId={slide.id} thumbnail /></span>
              <span className="visually-hidden">スライド {index + 1}: {slideTitle(slide, deck, edits)}</span>
            </button></div>)}
          </div>
          {contextSlide && <div ref={contextRef} className="menu-panel slide-context-menu" role="menu" aria-label="スライド操作" style={{ left: Math.max(0, contextSlide.x), top: Math.max(0, contextSlide.y) }}>
            {slideActionButtons(contextSlide.id, true)}
          </div>}
        </aside>
        <main className="stage-area" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void loadFile(file) }}>
          {commentMode ? <>
          <div className="stage-top"><span>スライド {deck.slides.findIndex((slide) => slide.id === visibleSlideId) + 1} / {deck.slides.length}</span><span>{commentMode ? 'スライドや要素を選んでコメント' : '表示倍率は画面に合わせて調整'}</span>{!commentMode && <button className="inspector-toggle" type="button" onClick={() => setInspectorOpen((value) => !value)} aria-expanded={inspectorOpen}>編集パネル</button>}</div>
          <div className={`stage-viewport ${commentMode && commentCardOpen ? 'with-comment-card' : ''} ${commentMode && commentCardOpen && commentTarget.kind === 'slide' ? 'with-slide-comment' : ''}`}>
            <SlideFrame deck={deck} edits={edits} formats={formats} images={images} links={links} geometry={geometry} slideId={visibleSlideId} commentMode={commentMode} onSelectSlide={() => { setSelectedId(null); setSelectedImageId(null); setSelectedElementId(null); setCommentCardOpen(true) }} selectedId={selectedId} selectedImageId={selectedImageId} selectedElementId={selectedElementId}
              onSelect={(id) => { setSelectedId(id); setSelectedImageId(null); setSelectedElementId(null); setOverflow(false); setInspectorOpen(!commentMode); setCommentCardOpen(commentMode) }}
              onSelectImage={(id) => { setSelectedId(null); setSelectedImageId(id); setSelectedElementId(null); setOverflow(false); setInspectorOpen(!commentMode); setCommentCardOpen(commentMode) }}
              onSelectElement={(id) => { setSelectedId(null); setSelectedImageId(null); setSelectedElementId(id); setOverflow(false); setInspectorOpen(!commentMode); setCommentCardOpen(commentMode) }}
              onGeometryChange={updateGeometry} onCommit={updateText} onDraft={saveDirectDraft} onOverflow={setOverflow} onUndo={() => setHistory(undo)} onRedo={() => setHistory(redo)} />
            {commentMode && commentCardOpen && <CommentCard target={commentTarget} comment={currentComment} onSubmit={submitCommentCard} onClose={() => setCommentCardOpen(false)} onCopyAi={() => void copyCommentPrompt()} copyMessage={copyMessage} onResolve={(resolved) => resolveComment(commentTarget, resolved)} />}
          </div>
          <div className="stage-hint">{commentMode ? 'スライドの余白、文字、画像、要素をクリックするとコメント欄が開きます。' : '文字をクリックして直接編集。改行・貼り付けもできます。別の場所をクリックすると確定します。Tabで文字を選び、Enterで編集を開始できます。'}</div>
          </> : <>
          <div className="stage-top"><span>スライド {deck.slides.findIndex((slide) => slide.id === visibleSlideId) + 1} / {deck.slides.length}</span><span>表示倍率は画面に合わせて調整</span><button className="inspector-toggle" type="button" onClick={() => setInspectorOpen((value) => !value)} aria-expanded={inspectorOpen}>編集パネル</button></div>
          <div className="stage-viewport"><SlideFrame deck={deck} edits={edits} formats={formats} images={images} links={links} geometry={geometry} slideId={visibleSlideId} selectedId={selectedId} selectedImageId={selectedImageId} selectedElementId={selectedElementId} selectedKeys={selectedKeys} onClearSelection={() => { setSelectedKeys([]); setSelectedId(null); setSelectedImageId(null); setSelectedElementId(null); setTextSelection(null) }} insertionMode={insertionMode} focusTextId={focusTextId} onCanvasInsert={insertOnCanvas} onCancelInsert={cancelInsert} onSelect={(id, extend) => selectObject('text', id, extend)} onTextSelection={(id, start, end) => setTextSelection(end > start ? { id, start, end } : null)} onFormatShortcut={(id, property) => updateFormat(id, property, property === 'fontStyle' ? selectedFormat.fontStyle === 'italic' ? 'normal' : 'italic' : property === 'textDecoration' ? selectedFormat.textDecoration === 'underline' ? 'none' : 'underline' : selectedFormat.listStyle === 'bullet' ? 'none' : 'bullet')} onSelectImage={(id, extend) => selectObject('image', id, extend)} onSelectElement={(id, extend) => selectObject('element', id, extend)} onObjectContextMenu={(key, x, y) => { if (!selectedKeys.includes(key)) selectObject(key.split(':')[0] as 'text' | 'image' | 'element', key.slice(key.indexOf(':') + 1)); objectContextFocus.current = document.activeElement as HTMLElement; setObjectContext({ x, y }); setOpenMenu(null) }} onObjectAction={(kind) => runArrange(kind)} onGeometryChange={updateGeometry} onCommit={updateText} onDraft={saveDirectDraft} onOverflow={setOverflow} onUndo={() => setHistory(undo)} onRedo={() => setHistory(redo)} onSlideAction={(kind) => { if (runtimeSource) setStatus('JS資料ではスライドの構造を変更できません'); else changePage(kind, visibleSlideId) }} />
          {objectContext && <div ref={objectContextRef} className="menu-panel slide-context-menu arrange-menu" role="menu" aria-label="要素の操作" style={{ left: Math.max(0, Math.min(objectContext.x, window.innerWidth - 250)), top: Math.max(0, Math.min(objectContext.y, Math.max(8, window.innerHeight - 570))) }}>{selectedImage && <><button type="button" role="menuitem" onClick={() => { setObjectContext(null); imageInput.current?.click() }}>画像を差し替え</button><button type="button" role="menuitem" onClick={() => openCrop(selectedImage.id)}>切り抜き</button><button type="button" role="menuitem" onClick={() => { setObjectContext(null); focusInspector('image-alt') }}>代替テキスト</button><span className="menu-separator" /></>}{arrangeButtons(true)}</div>}</div>
          <div className="stage-hint">文字をクリックして直接編集。Shift+クリックで要素を複数選択し、「配置」または右クリックで整列できます。文字の一部を選ぶと上部の書式を適用できます。</div>
          <div className="speaker-notes-editor"><label htmlFor="speaker-notes">発表者ノート</label><textarea id="speaker-notes" aria-label="発表者ノート" value={active.notes ?? ''} maxLength={5000} disabled={!!runtimeSource} placeholder={runtimeSource ? 'JS資料のノートは編集できません' : '発表中に参照するメモを入力'} onChange={(event) => changeAppearance((current) => setSlidePresentation(current, visibleSlideId, 'notes', event.target.value), '発表者ノートを編集', `notes-${visibleSlideId}`)} /></div>
          <label className="transition-editor" htmlFor="slide-transition">切り替え効果 <select id="slide-transition" value={active.transition ?? ''} disabled={!!runtimeSource} onChange={(event) => changeAppearance((current) => setSlidePresentation(current, visibleSlideId, 'transition', event.target.value), '切り替え効果を変更')}><option value="">なし</option><option value="fade">フェード</option></select></label>
          </>}
        </main>
        <aside className={`inspector ${inspectorOpen ? 'inspector-open' : ''}`} aria-label="編集パネル" hidden={commentMode}>
          <h2 id="inspector-details" tabIndex={-1}>{selectedImage ? '画像' : selectedElement ? '要素' : selected ? 'テキスト' : 'スライド'}の詳細設定</h2>
          {selected ? <div className="inspector-content">
            <label className="field-label">選択中の要素</label>
            <div className="field-readonly">{selected.id}</div>
            <p className="help-text">文字の内容は中央のスライド上で編集します。クリックして入力し、別の場所をクリックするか Esc で確定します。</p>
            {overflow && <p className="overflow-warning" role="status">文字が枠からはみ出している可能性があります</p>}
            <div className="format-fields" id="inspector-format" tabIndex={-1}>
              <h3>書式設定</h3>
              <label className="field-label" htmlFor="format-size">文字サイズ（px）</label>
              <input id="format-size" type="number" min="1" max="300" step="1" value={selectedFormat.fontSize?.replace('px', '') ?? ''} placeholder={originalFormat.fontSize?.replace('px', '') ?? '元のCSS'} onChange={(event) => {
                const raw = event.target.value
                if (raw === '') updateFormat(selected.id, 'fontSize', null)
                else if (/^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 300) updateFormat(selected.id, 'fontSize', `${Number(raw)}px`)
              }} />
              <label className="field-label" htmlFor="format-color">文字色</label>
              <div className="color-row"><input id="format-color" type="color" value={selectedFormat.color ?? originalFormat.color ?? '#263238'} onChange={(event) => updateFormat(selected.id, 'color', event.target.value)} /><span>{selectedFormat.color ?? '元のCSS'}</span><button type="button" disabled={!selectedFormat.color} onClick={() => updateFormat(selected.id, 'color', null)}>戻す</button></div>
              <label className="field-label" htmlFor="format-weight">太さ</label>
              <select id="format-weight" value={selectedFormat.fontWeight ?? ''} onChange={(event) => updateFormat(selected.id, 'fontWeight', event.target.value || null)}><option value="">元のCSS</option><option value="normal">標準</option><option value="bold">太字</option></select>
              <label className="field-label" htmlFor="format-align">行揃え</label>
              <select id="format-align" value={selectedFormat.textAlign ?? ''} onChange={(event) => updateFormat(selected.id, 'textAlign', event.target.value || null)}><option value="">元のCSS</option><option value="left">左揃え</option><option value="center">中央揃え</option><option value="right">右揃え</option><option value="justify">両端揃え</option></select>
              <label className="field-label" htmlFor="format-padding">内余白（px）</label>
              <input id="format-padding" type="number" min="0" max="99" value={selectedFormat.padding?.replace('px', '') ?? ''} placeholder={originalFormat.padding?.replace('px', '') ?? '元のCSS'} onChange={(event) => { const value = event.target.value; if (value === '') updateFormat(selected.id, 'padding', null); else if (/^\d+$/.test(value) && Number(value) <= 99) updateFormat(selected.id, 'padding', `${Number(value)}px`) }} />
              <label className="field-label" htmlFor="format-autofit">自動調整</label>
              <select id="format-autofit" disabled={!selectedGeometry} title={!selectedGeometry ? '座標付きのテキストボックスで利用できます' : undefined} value={selectedFormat.autofit ?? originalFormat.autofit ?? 'none'} onChange={(event) => updateFormat(selected.id, 'autofit', event.target.value)}><option value="none">調整しない</option><option value="shrink">はみ出す時に文字を縮小</option><option value="resize">文字に合わせて枠を拡大</option></select>
              <p className="help-text">空欄・「元のCSS」を選ぶと、今回の上書きを解除します。</p>
            </div>
          </div> : selectedImage ? <div className="inspector-content">
            <label className="field-label">選択中の画像</label>
            <div className="field-readonly">{selectedImage.id}</div>
            <label className="field-label" htmlFor="image-alt">代替テキスト</label><input id="image-alt" type="text" value={selectedImage.alt} onChange={(event) => updateImageAlt(selectedImage.id, event.target.value)} />
            <button className="image-action" type="button" onClick={() => imageInput.current?.click()}>ローカル画像に差し替え</button>
            <button className="image-action" type="button" onClick={() => openCrop(selectedImage.id)}>切り抜き</button>
            <button className="image-action" type="button" disabled={!croppedOriginal} onClick={() => undoCrop(selectedImage.id)}>切り抜きを解除</button>
            <button className="image-action" type="button" disabled={!Object.hasOwn(images, selectedImage.id)} onClick={() => restoreImage(selectedImage.id)}>元の画像に戻す</button>
            <p className="help-text">PNG・JPEG・GIF・WebP・AVIF、5 MiB以下。画像枠の大きさを保ち、縦横比を維持して表示します。</p>
          </div> : selectedElement ? <div className="inspector-content"><label className="field-label">選択中の要素</label><div className="field-readonly">{selectedElement.tagName.toLowerCase()} · {selectedElement.id}</div>
            {selectedDataObject?.kind === 'table' && <section className="data-object-editor" aria-label="表のセルを編集" onFocusCapture={() => { editGroup.current ??= `table-${++nextGroup.current}` }} onBlurCapture={() => { editGroup.current = null }}><h3>表のセル</h3><div className="data-table-fields">{selectedDataObject.cells.map((row, rowIndex) => <div className="data-table-row" key={rowIndex}>{row.map((cell, columnIndex) => <input key={columnIndex} aria-label={`${rowIndex + 1}行 ${columnIndex + 1}列`} value={cell} maxLength={200} onChange={(event) => { const cells = selectedDataObject.cells.map((item) => [...item]); cells[rowIndex][columnIndex] = event.target.value; changeDataObject({ kind: 'table', cells }) }} />)}</div>)}</div><div className="data-object-actions"><button type="button" disabled={selectedDataObject.cells.length >= 20} onClick={() => changeDataObject({ kind: 'table', cells: [...selectedDataObject.cells, Array(selectedDataObject.cells[0].length).fill('')] })}>行を追加</button><button type="button" disabled={selectedDataObject.cells.length <= 1} onClick={() => changeDataObject({ kind: 'table', cells: selectedDataObject.cells.slice(0, -1) })}>最終行を削除</button><button type="button" disabled={selectedDataObject.cells[0].length >= 20} onClick={() => changeDataObject({ kind: 'table', cells: selectedDataObject.cells.map((row) => [...row, '']) })}>列を追加</button><button type="button" disabled={selectedDataObject.cells[0].length <= 1} onClick={() => changeDataObject({ kind: 'table', cells: selectedDataObject.cells.map((row) => row.slice(0, -1)) })}>最終列を削除</button></div></section>}
            {selectedDataObject?.kind === 'chart' && <section className="data-object-editor" aria-label="グラフのデータを編集" onFocusCapture={() => { editGroup.current ??= `chart-${++nextGroup.current}` }} onBlurCapture={() => { editGroup.current = null }}><h3>横棒グラフ</h3><label>タイトル<input value={selectedDataObject.title} maxLength={200} onChange={(event) => changeDataObject({ ...selectedDataObject, title: event.target.value })} /></label>{selectedDataObject.points.map((point, index) => <div className="chart-data-row" key={index}><input aria-label={`${index + 1}番目の項目名`} value={point.label} maxLength={200} onChange={(event) => changeDataObject({ ...selectedDataObject, points: selectedDataObject.points.map((item, i) => i === index ? { ...item, label: event.target.value } : item) })} /><input aria-label={`${index + 1}番目の値`} type="number" min="0" max="1000000" step="0.01" value={point.value} onChange={(event) => { const value = Number(event.target.value); if (event.target.value !== '' && Number.isFinite(value) && value >= 0 && value <= 1_000_000) changeDataObject({ ...selectedDataObject, points: selectedDataObject.points.map((item, i) => i === index ? { ...item, value } : item) }) }} /></div>)}<div className="data-object-actions"><button type="button" disabled={selectedDataObject.points.length >= 20} onClick={() => changeDataObject({ ...selectedDataObject, points: [...selectedDataObject.points, { label: `項目 ${selectedDataObject.points.length + 1}`, value: 0 }] })}>項目を追加</button><button type="button" disabled={selectedDataObject.points.length <= 1} onClick={() => changeDataObject({ ...selectedDataObject, points: selectedDataObject.points.slice(0, -1) })}>最終項目を削除</button></div></section>}
          </div> : <div className="inspector-empty">スライド全体を選択中。文字・画像・ID付き要素をクリックすると対象を切り替えられます。</div>}
          {linkTarget && <section className="geometry-panel" id="inspector-geometry" tabIndex={-1} aria-label="位置と大きさ">
            <h3>位置と大きさ</h3>
            {selectedGeometry && selectedGeometryKey ? <><p className="help-text">ドラッグで移動し、右下のハンドルでサイズ変更できます。単位はスライド内のpxです。</p>
              <div className="geometry-fields">{(['x', 'y', 'width', 'height'] as const).map((field) => <label key={field}>{({ x: 'X', y: 'Y', width: '幅', height: '高さ' })[field]}<input type="number" min={field === 'width' || field === 'height' ? 1 : 0} max={field === 'x' || field === 'width' ? 1280 : 720} step="1" value={selectedGeometry[field]} onChange={(event) => { const value = Number(event.target.value); if (event.target.value !== '' && Number.isFinite(value)) updateGeometry(selectedGeometryKey, { ...selectedGeometry, [field]: value }) }} /></label>)}</div>
            </> : <p className="help-text">この要素は元のCSSで配置されています。位置・大きさの編集には AI向け形式の data-editable-layer と4つの座標属性が必要です。</p>}
          </section>}
          {selectedShape && <section className="appearance-panel" id="inspector-shape" tabIndex={-1} aria-label="図形の設定" onFocusCapture={() => { editGroup.current ??= `shape-${++nextGroup.current}` }} onBlurCapture={() => { editGroup.current = null }}>
            <h3>図形の設定</h3>
            <label className="field-label" htmlFor="shape-kind">種類</label>
            <select id="shape-kind" value={selectedShape.kind} onChange={(event) => updateShape({ ...selectedShape, kind: event.target.value as ShapeAppearance['kind'], strokeWidth: selectedShape.strokeWidth || 1 })}><option value="rectangle">四角形</option><option value="ellipse">楕円</option><option value="line">線</option></select>
            {selectedShape.kind !== 'line' && <label className="field-label" htmlFor="shape-fill">塗り色<input id="shape-fill" type="color" value={selectedShape.fill} onChange={(event) => updateShape({ ...selectedShape, fill: event.target.value })} /></label>}
            <label className="field-label" htmlFor="shape-stroke">{selectedShape.kind === 'line' ? '線の色' : '枠線の色'}<input id="shape-stroke" type="color" value={selectedShape.stroke} onChange={(event) => updateShape({ ...selectedShape, stroke: event.target.value })} /></label>
            <label className="field-label" htmlFor="shape-width">{selectedShape.kind === 'line' ? '線の太さ' : '枠線の太さ'}（px）<input id="shape-width" type="number" min={selectedShape.kind === 'line' ? 1 : 0} max="40" step="1" value={selectedShape.strokeWidth} onChange={(event) => { const width = Number(event.target.value); if (event.target.value !== '' && Number.isInteger(width) && width >= (selectedShape.kind === 'line' ? 1 : 0) && width <= 40) updateShape({ ...selectedShape, strokeWidth: width }) }} /></label>
          </section>}
          {linkTarget && <section className="links-panel" aria-label="リンク">
            <h3>リンク</h3>
            <label className="field-label" htmlFor="link-url">HTTPS URL またはページ内リンク（#ID）</label>
            <input id="link-url" type="text" value={linkInput} onChange={(event) => setLinkInput(event.target.value)} placeholder="https://example.com または #section" />
            <button type="button" disabled={!safeLink(linkInput)} onClick={() => updateLink(linkInput)}>リンクを設定</button>
            <button type="button" disabled={!currentLink} onClick={() => updateLink(null)}>リンクを削除</button>
            {currentLink && <p className="help-text">設定中: {currentLink}</p>}
          </section>}
          <section className="partial-edit-panel" id="inspector-ai" tabIndex={-1} aria-label="AIによる部分修正">
            <h3>AIによる部分修正</h3>
            {partialKind && partialTargetId && partialFields.length > 0 ? <>
              <p>対象: {visibleSlideId} / {partialKind}: {partialTargetId}</p>
              <label className="field-label" htmlFor="partial-field">修正する項目</label>
              <select id="partial-field" value={partialFields.includes(partialField) ? partialField : partialFields[0]} onChange={(event) => setPartialField(event.target.value as PartialField)}>{partialFields.map((field) => <option key={field} value={field}>{({ text: '文字', format: '文字の書式', image: '画像', shape: '図形', geometry: '位置・大きさ' })[field]}</option>)}</select>
              <label className="field-label" htmlFor="partial-instruction">修正してほしい内容</label>
              <textarea id="partial-instruction" value={partialInstruction} onChange={(event) => setPartialInstruction(event.target.value)} placeholder="例: 見出しを短くして、意味を保つ" />
              <button type="button" onClick={() => void makePartialRequest()}>選択対象の修正依頼を作成・コピー</button>
            </> : <p>文字・画像・図形、または位置を変更できる要素を選択してください。</p>}
            {partialRequest && <>
              <details><summary>AIへ渡す依頼文を表示</summary><textarea readOnly aria-label="選択対象の修正依頼" value={partialRequest.prompt} /></details>
              <label className="field-label" htmlFor="partial-response">AIの変更案（JSON）を貼り付け</label>
              <textarea id="partial-response" value={partialInput} onChange={(event) => { setPartialInput(event.target.value); setPartialProposal(null) }} placeholder="AIのJSON回答を貼り付け" />
              <button type="button" onClick={inspectPartialProposal}>変更案を確認</button>
              {partialProposal && <div className="partial-comparison"><strong>採用前の比較</strong><p>対象: {partialRequest.target.slideId} / {partialRequest.target.kind}: {partialRequest.target.targetId} / {partialRequest.target.field}</p><label>現在値<pre>{proposalSummary({ ...partialProposal, value: partialRequest.before })}</pre></label><label>変更案<pre>{proposalSummary(partialProposal)}</pre></label><button type="button" onClick={adoptPartialProposal}>この変更案を採用</button></div>}
            </>}
            <p role="status">{partialMessage}</p>
          </section>
          <section className="comments-panel" id="inspector-comments" tabIndex={-1} aria-label="コメント">
            <h3>コメント</h3>
            <p>スライドや対象を選んでコメントを入力します。返信と解決状態はこのHTMLに保存されます。</p>
            <button type="button" onClick={() => { setSelectedId(null); setSelectedImageId(null); setSelectedElementId(null) }}>スライド全体を選択</button>
            <label className="field-label" htmlFor="comment-content">{commentTarget.kind === 'slide' ? `スライド ${visibleSlideId}` : `${commentTarget.kind === 'text' ? '文字' : commentTarget.kind === 'image' ? '画像' : '要素'} ${commentTarget.targetId}`} へのコメント</label>
            <textarea id="comment-content" value={currentComment?.text ?? ''} placeholder="AIへの修正希望を入力" onFocus={() => { editGroup.current = `comment-${++nextGroup.current}` }} onBlur={() => { editGroup.current = null }} onChange={(event) => { editGroup.current ??= `comment-${++nextGroup.current}`; updateComment(commentTarget, event.target.value, editGroup.current) }} />
            <button type="button" disabled={!currentComment} onClick={() => deleteComment(commentTarget)}>このコメントを削除</button>
            {currentComment && <div className="comment-thread" aria-label="選択中のコメントの会話">
              <strong>返信</strong>
              {currentComment.replies?.length ? <ol>{currentComment.replies.map((reply, index) => <li key={index}>{typeof reply === 'string' ? reply : `${reply.author === 'ai' ? 'AI' : '自分'}: ${reply.text}`}</li>)}</ol> : <p>返信はありません。</p>}
              <label className="field-label" htmlFor="comment-reply">返信を追加</label>
              <textarea id="comment-reply" value={commentReply} disabled={!!currentComment.resolved} onChange={(event) => setCommentReply(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); replyToComment() } }} />
              <button type="button" disabled={!!currentComment.resolved || !commentReply.trim()} onClick={replyToComment}>返信を追加</button>
              <button id="comment-resolution" type="button" onClick={() => toggleCommentResolved(currentComment)}>{currentComment.resolved ? '再開' : '解決'}</button>
            </div>}
            <h4>すべてのスライドのコメント</h4>
            <label className="comment-filter"><input type="checkbox" checked={showResolvedComments} onChange={(event) => setShowResolvedComments(event.target.checked)} />解決済みも表示</label>
            {listedComments.length ? <ol className="comment-list">{listedComments.map((item, index) => <li key={`${item.slideId}:${item.kind}:${item.targetId ?? ''}`}>
              <button type="button" className="comment-jump" aria-label={`スライド ${deck.slides.findIndex((slide) => slide.id === item.slideId) + 1}、${item.kind === 'slide' ? 'スライド全体' : `${item.kind} ${item.targetId}`}のコメントへ移動`} onClick={() => selectComment(item)} onKeyDown={(event) => {
                if (event.metaKey || event.ctrlKey || event.altKey) return
                const buttons = Array.from(event.currentTarget.closest('ol')?.querySelectorAll<HTMLButtonElement>('.comment-jump') ?? [])
                if (event.key === 'ArrowDown' || event.key.toLowerCase() === 'j') { event.preventDefault(); buttons[(index + 1) % buttons.length]?.focus() }
                if (event.key === 'ArrowUp' || event.key.toLowerCase() === 'k') { event.preventDefault(); buttons[(index - 1 + buttons.length) % buttons.length]?.focus() }
                if (event.key.toLowerCase() === 'r') { event.preventDefault(); selectComment(item); requestAnimationFrame(() => document.getElementById(item.resolved ? 'comment-resolution' : 'comment-reply')?.focus()) }
                if (event.key.toLowerCase() === 'e') {
                  event.preventDefault()
                  toggleCommentResolved(item)
                  if (!showResolvedComments && !item.resolved) requestAnimationFrame(() => {
                    const remaining = Array.from(document.querySelectorAll<HTMLButtonElement>('.comment-jump'))
                    const next = remaining[Math.min(index, remaining.length - 1)] ?? document.querySelector<HTMLInputElement>('.comment-filter input')
                    next?.focus()
                  })
                }
              }}>スライド {deck.slides.findIndex((slide) => slide.id === item.slideId) + 1} · {item.kind === 'slide' ? 'スライド全体' : `${item.kind}: ${item.targetId}`}</button>
              <span>{item.text}</span>{item.replies?.length ? <small>返信 {item.replies.length}件</small> : null}{item.resolved && <small>解決済み</small>}
            </li>)}</ol> : <p>表示するコメントはありません。</p>}
            <p>一覧で↑↓または J/K で移動、R で返信、E で解決・再開できます。</p>
            <button type="button" disabled={!comments.some((item) => !item.resolved)} onClick={() => void copyCommentPrompt()}>AIへの修正依頼をコピー</button>
            {comments.some((item) => !item.resolved) && <details><summary>修正依頼を表示</summary><textarea readOnly value={aiCommentPrompt(deck, comments)} aria-label="コメントの修正依頼" /></details>}
            <p role="status">{copyMessage}</p>
          </section>
        </aside>
      </div>
      {tableDialog && <div className="crop-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setTableDialog(false) }}><section className="crop-dialog" role="dialog" aria-modal="true" aria-label="表を挿入" onKeyDown={(event) => { if (event.key === 'Escape') setTableDialog(false) }}><h2>表を挿入</h2><p>行と列を選んでスライド中央に配置します。</p><label>行数<input autoFocus type="number" min="1" max="20" value={tableSize.rows} onChange={(event) => setTableSize((current) => ({ ...current, rows: Number(event.target.value) }))} /></label><label>列数<input type="number" min="1" max="20" value={tableSize.columns} onChange={(event) => setTableSize((current) => ({ ...current, columns: Number(event.target.value) }))} /></label><div className="crop-actions"><button type="button" onClick={() => setTableDialog(false)}>キャンセル</button><button type="button" disabled={!Number.isInteger(tableSize.rows) || !Number.isInteger(tableSize.columns) || tableSize.rows < 1 || tableSize.rows > 20 || tableSize.columns < 1 || tableSize.columns > 20} onClick={() => { addDataObject({ kind: 'table', cells: Array.from({ length: tableSize.rows }, () => Array(tableSize.columns).fill('')) }); setTableDialog(false) }}>挿入</button></div></section></div>}
      {backgroundDialog && <div className="crop-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeBackgroundDialog() }}><section ref={backgroundDialogRef} className="crop-dialog" role="dialog" aria-modal="true" aria-label="背景を変更" onKeyDown={(event) => {
        if (event.key === 'Escape') { event.stopPropagation(); closeBackgroundDialog() }
        if (event.key === 'Tab') {
          const controls = Array.from(backgroundDialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)') ?? [])
          if (controls.length && event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus() }
          else if (controls.length && !event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus() }
        }
      }}>
        <h2>背景を変更</h2>
        <label className="field-label" htmlFor="slide-background">色 <input id="slide-background" autoFocus type="color" value={active.background ?? '#ffffff'} onChange={(event) => changeAppearance((current) => setSlideBackground(current, visibleSlideId, event.target.value), '背景色を変更')} /></label>
        <p className="help-text">{active.background ?? '元のCSS（色を選ぶと上書き）'}</p>
        <button type="button" onClick={() => backgroundImageInput.current?.click()}>画像を選択</button>
        {active.backgroundImage && <button type="button" onClick={() => changeAppearance((current) => setSlideBackgroundImage(current, visibleSlideId, null), '背景画像を削除')}>背景画像を削除</button>}
        <p className="help-text">ローカルのPNG・JPEG・GIF・WebP・AVIF、5 MiB以下。画像はスライド全体を覆うように配置します。</p>
        <button type="button" onClick={closeBackgroundDialog}>完了</button>
      </section></div>}
      <footer className="status-bar"><span>{status}</span><span>{commentMode ? 'コメントモード' : '編集モード'}</span></footer>
      {cropTarget && cropPreviewSource && cropFrame && <CropEditor src={cropPreviewSource} alt={cropPreview?.alt || '切り抜き前の画像'} frame={cropFrame} bounds={cropBounds} busy={cropBusy} error={cropError} onChange={setCropBounds} onApply={() => void applyCrop()} onCancel={() => setCropTarget(null)} />}
      {previewOpen && <section className="preview-overlay" role="dialog" aria-modal="true" aria-label="全画面プレビュー">
        <div className="preview-bar">
          <strong>{deck.title}</strong>
          <span>{previewIndex + 1} / {deck.slides.length}</span>
          <button type="button" disabled={previewIndex === 0} onClick={() => setPreviewIndex((index) => index - 1)}>← 前へ</button>
          <button type="button" disabled={previewIndex === deck.slides.length - 1} onClick={() => setPreviewIndex((index) => index + 1)}>次へ →</button>
          <button type="button" onClick={openPrintView}>PDF用に開く</button>
          <button type="button" onClick={() => setPreviewOpen(false)}>閉じる</button>
        </div>
        <div className="preview-stage"><SlideFrame deck={deck} edits={edits} formats={formats} images={images} links={links} geometry={geometry} slideId={deck.slides[previewIndex].id} preview /></div>
        <p className="preview-hint">← → でページ移動 · Esc で閉じる。PDFは印刷用タブで「印刷」→「PDFに保存」。背景を含めて出力してください。</p>
      </section>}
      {playback && <section className="preview-overlay" role="dialog" aria-modal="true" aria-label="隔離した再生モード">
        <div className="preview-bar">
          <strong>{playback.title}</strong>
          <span>{playbackIndex + 1} / {playback.slides.length}</span>
          <button type="button" disabled={playbackIndex === 0} onClick={() => setPlaybackIndex((index) => index - 1)}>← 前へ</button>
          <button type="button" disabled={playbackIndex === playback.slides.length - 1} onClick={() => setPlaybackIndex((index) => index + 1)}>次へ →</button>
          <button type="button" onClick={() => setPlayback(null)}>閉じる</button>
        </div>
        <div className="preview-stage"><PlaybackFrame key={playbackIndex} source={playback.slides[playbackIndex].document} slideId={playback.slides[playbackIndex].id} onNavigation={() => { setPlayback(null); setStatus('再生中にページ移動が検出されたため、再生を閉じました') }} /></div>
        <p className="preview-hint">HTML内のJavaScriptを隔離して実行中。← → でページ移動 · Esc で閉じる。資料自身の外部ページ移動による通信は完全には防げません。</p>
      </section>}
      {presentationOpen && <Presentation title={deck.title} slides={deck.slides} initialIndex={Math.max(0, deck.slides.findIndex((slide) => slide.id === visibleSlideId))} onClose={closePresentation} renderSlide={(index) => presentationPlayback ? <PlaybackFrame key={index} source={presentationPlayback.slides[index].document} slideId={presentationPlayback.slides[index].id} onNavigation={() => { closePresentation(); setStatus('再生中にページ移動が検出されたため、発表を閉じました') }} /> : <SlideFrame deck={deck} edits={edits} formats={formats} images={images} links={links} geometry={geometry} slideId={deck.slides[index].id} preview />} />}
    </div>
    {(startupLoading || loadingFile !== null) && <FileLoadingOverlay fileName={loadingFile} startup={startupLoading} />}
    <div className="visually-hidden file-loading-status" role="status">{loadingFile !== null ? `${loadingFile} を読み込んでいます` : startupLoading ? '読み込んでいます' : ''}</div>
    </>
  )
}
