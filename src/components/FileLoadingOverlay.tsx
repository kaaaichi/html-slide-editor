import type React from 'react'

// Dropping a file onto the overlay must not let the browser navigate to it.
const block = (event: React.DragEvent) => { event.preventDefault() }

// On startup the overlay is opaque so the sample deck never shows before the last file opens.
export default function FileLoadingOverlay({ fileName, startup = false }: { fileName: string | null; startup?: boolean }) {
  return (
    <div className={startup ? 'file-loading-overlay startup' : 'file-loading-overlay'} aria-hidden="true" onDragOver={block} onDrop={block}>
      <div className="file-loading-card">
        <span className="file-loading-spinner" />
        <div className="file-loading-text">
          <strong>読み込んでいます…</strong>
          {fileName && <span>{fileName}</span>}
        </div>
      </div>
    </div>
  )
}
