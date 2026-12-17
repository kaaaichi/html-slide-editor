import { useEffect, useRef, useState } from 'react'

export default function PlaybackFrame({ source, slideId, onNavigation }: { source: string; slideId: string; onNavigation: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const loaded = useRef(false)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const element = host.current
    if (!element) return
    const measure = () => setScale(Math.max(0.05, Math.min(element.clientWidth / 1280, element.clientHeight / 720, 4)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => { loaded.current = false }, [source])

  return <div className="slide-frame-host preview-frame playback-frame" ref={host}>
    <div className="slide-frame-sized" style={{ width: 1280 * scale, height: 720 * scale }}>
      <iframe
        title={`スライド ${slideId} の再生画面`}
        srcDoc={source}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onLoad={() => {
          if (loaded.current) onNavigation()
          else loaded.current = true
        }}
        style={{ transform: `scale(${scale})` }}
      />
    </div>
  </div>
}
