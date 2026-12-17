import { useEffect, useRef } from 'react'
import type { PinDrawing } from '../../lib/drawings/model'
import { MARKER_DEFAULTS, MARKER_DESIGNS, switchDesign, type MarkerDesign } from '../../lib/markers/model'
import { drawMarker, measureMarker, type MarkerContext, type MarkerInput } from '../../lib/markers/render'
import { useDrawingStore } from '../../stores/drawingStore'

const THUMB_PX = 48
const EMPTY_PHOTOS = new Map<string, CanvasImageSource | 'failed'>()

function isJsdom(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)
}

function drawThumbnail(canvas: HTMLCanvasElement, design: MarkerDesign, color: string, label: string): void {
  if (isJsdom()) return
  const ctx = canvas.getContext('2d') as (MarkerContext & { clearRect?(x: number, y: number, w: number, h: number): void }) | null
  if (!ctx) return
  ctx.clearRect?.(0, 0, THUMB_PX, THUMB_PX)

  if (design === 'classic') {
    ctx.save()
    ctx.beginPath()
    ctx.arc(THUMB_PX / 2, 18, 9, Math.PI * 0.8, Math.PI * 2.2)
    ctx.lineTo(THUMB_PX / 2, 38)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
    ctx.restore()
    return
  }

  const input: MarkerInput = {
    settings: MARKER_DEFAULTS[design],
    color,
    label: label.trim() || 'Aa',
    size: 1,
    opacity: 1,
    stopText: '1',
  }
  const layout = measureMarker(ctx, input)
  const maxDim = Math.max(layout.width, layout.height, 1)
  const scale = Math.min(1, (THUMB_PX - 6) / maxDim)
  const offsetX = (THUMB_PX - layout.width * scale) / 2
  const offsetY = (THUMB_PX - layout.height * scale) / 2

  ctx.save()
  ctx.translate(offsetX, offsetY)
  drawMarker(ctx, input, layout, {
    scale,
    photos: EMPTY_PHOTOS,
    drawPath: (c, d) => {
      if (typeof Path2D !== 'undefined') (c as unknown as CanvasRenderingContext2D).stroke(new Path2D(d))
    },
  })
  ctx.restore()
}

function DesignThumbnail({ design, color, label }: { design: MarkerDesign; color: string; label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (ref.current) drawThumbnail(ref.current, design, color, label)
  }, [design, color, label])
  return <canvas ref={ref} width={THUMB_PX} height={THUMB_PX} aria-hidden="true" className="h-10 w-10" />
}

export default function MarkerGallery({ drawing }: { drawing: PinDrawing }) {
  const update = useDrawingStore((state) => state.update)
  const current: MarkerDesign = drawing.style.marker?.design ?? 'classic'

  return (
    <div role="radiogroup" aria-label="Marker design" className="grid grid-cols-3 gap-1.5">
      {MARKER_DESIGNS.map((design) => {
        const selected = current === design.id
        return (
          <button
            key={design.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => {
              if (!selected) update(drawing.id, switchDesign(drawing, design.id))
            }}
            className={`flex flex-col items-center gap-0.5 rounded border p-1.5 text-center transition ${
              selected
                ? 'border-ui-primary bg-ui-primary/15 text-ui-ink'
                : 'border-ui-edge bg-ui-field text-ui-muted hover:border-ui-primary hover:text-ui-ink'
            }`}
          >
            <DesignThumbnail design={design.id} color={drawing.style.color} label={drawing.label} />
            <span className="text-[11px] leading-tight">{design.name}</span>
          </button>
        )
      })}
    </div>
  )
}
