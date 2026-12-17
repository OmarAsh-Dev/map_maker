import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { ReactNode, SyntheticEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { alignOffsets, distributeOffsets } from '../../lib/drawings/align'
import type { AlignMode } from '../../lib/drawings/align'
import { cloneDrawings } from '../../lib/drawings/duplicate'
import { smoothDrawing } from '../../lib/drawings/edit'
import { drawingBox, translateByPx, unionScreenRect } from '../../lib/drawings/mapSpace'
import type { Drawing, PinDrawing } from '../../lib/drawings/model'
import { applyShared, readShared, sharedFields } from '../../lib/drawings/shared'
import { MARKER_DESIGNS, switchDesign, type MarkerDesign } from '../../lib/markers/model'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { DASH_OPTIONS, DRAWING_STYLE_ID, FONT_OPTIONS, SHAPE_OPTIONS, useGesture } from './DrawingStylePanel'
import { COPY_OFFSET_PX } from './useEditKeys'
import { ROTATE_HANDLE_PX } from './DrawingHandles'

/** The bar sits this far above the selection, or below it when that would put it within FLIP_PX - GAP_PX of the map top. */
const GAP_PX = 12
const FLIP_PX = 56

type Range = { min: number; max: number; step: number }
const WIDTH: Range = { min: 0.5, max: 40, step: 0.5 }
const STROKE_WIDTH: Range = { min: 0, max: 40, step: 0.5 }
const PERCENT: Range = { min: 0, max: 100, step: 1 }
const TEXT_SIZE: Range = { min: 8, max: 200, step: 1 }
const PIN_SIZE: Range = { min: 0.5, max: 4, step: 0.1 }
const HALO: Range = { min: 0, max: 10, step: 0.5 }
const DESIGN_OPTIONS: [MarkerDesign, string][] = MARKER_DESIGNS.map((d) => [d.id, d.name])

type Edit<T> = (drawing: Drawing, value: T) => Drawing

function restyle(drawing: Drawing, patch: Record<string, unknown>): Drawing {
  return { ...drawing, style: { ...drawing.style, ...patch } } as Drawing
}

const fieldClass = 'rounded border border-ui-edge bg-ui-field px-1 py-0.5 text-xs'
const buttonClass = 'flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs hover:bg-ui-hover'

/** A color swatch; one undo step per pick. */
function ColorField({ label, value, drawings, edit }: { label: string; value: string; drawings: Drawing[]; edit: Edit<string> }) {
  const gesture = useGesture()
  return (
    <input type="color" aria-label={label} title={label} value={value} {...gesture.gestureProps}
      onChange={(event) => gesture.applyMany(drawings.map((d) => edit(d, event.target.value)))}
      className="h-6 w-7 cursor-pointer rounded border border-ui-edge bg-ui-field p-0.5" />
  )
}

/** A number field with arrows; one undo step per arrow click or typed edit. Percent fields show 0–100 for 0–1. */
function NumberField({ label, value, range, percent = false, drawings, edit }: {
  label: string; value: number; range: Range; percent?: boolean; drawings: Drawing[]; edit: Edit<number>
}) {
  const gesture = useGesture()
  // What is typed while the field has focus, so it can be emptied before a new number is typed.
  const [draft, setDraft] = useState<string | null>(null)
  const shown = percent ? Math.round(value * 100) : Number(value.toFixed(2))
  return (
    <input type="number" aria-label={label} title={label} min={range.min} max={range.max} step={range.step}
      value={draft ?? String(shown)} {...gesture.gestureProps}
      onBlur={() => { gesture.gestureProps.onBlur(); setDraft(null) }}
      onChange={(event) => {
        const raw = event.target.value
        setDraft(raw)
        const typed = Number(raw)
        if (raw.trim() === '' || !Number.isFinite(typed)) return
        const clamped = Math.min(range.max, Math.max(range.min, typed))
        const next = percent ? clamped / 100 : clamped
        gesture.applyMany(drawings.map((d) => edit(d, next)))
      }}
      className={`${fieldClass} w-14 tabular-nums`} />
  )
}

function SelectField<T extends string>({ label, value, options, drawings, edit }: {
  label: string; value: T; options: [T, string][]; drawings: Drawing[]; edit: Edit<T>
}) {
  return (
    <select aria-label={label} title={label} value={value}
      onChange={(event) => useDrawingStore.getState().updateMany(drawings.map((d) => edit(d, event.target.value as T)))}
      className={fieldClass}>
      {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
    </select>
  )
}

function BarButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}
      className={`${buttonClass} ${pressed ? 'bg-ui-hover text-ui-primary' : ''}`}>
      {children}
    </button>
  )
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

const ALIGNS: { mode: AlignMode; label: string; icon: ReactNode }[] = [
  { mode: 'left', label: 'Align left', icon: <Icon><path d="M4 4v16" /><rect x="7" y="6" width="10" height="4" /><rect x="7" y="14" width="6" height="4" /></Icon> },
  { mode: 'hcenter', label: 'Align centers', icon: <Icon><path d="M12 4v16" /><rect x="6" y="6" width="12" height="4" /><rect x="8" y="14" width="8" height="4" /></Icon> },
  { mode: 'right', label: 'Align right', icon: <Icon><path d="M20 4v16" /><rect x="7" y="6" width="10" height="4" /><rect x="11" y="14" width="6" height="4" /></Icon> },
  { mode: 'top', label: 'Align top', icon: <Icon><path d="M4 4h16" /><rect x="6" y="7" width="4" height="10" /><rect x="14" y="7" width="4" height="6" /></Icon> },
  { mode: 'vcenter', label: 'Align middles', icon: <Icon><path d="M4 12h16" /><rect x="6" y="6" width="4" height="12" /><rect x="14" y="8" width="4" height="8" /></Icon> },
  { mode: 'bottom', label: 'Align bottom', icon: <Icon><path d="M4 20h16" /><rect x="6" y="7" width="4" height="10" /><rect x="14" y="11" width="4" height="6" /></Icon> },
]
const DISTRIBUTES: { axis: 'x' | 'y'; label: string; icon: ReactNode }[] = [
  { axis: 'x', label: 'Distribute horizontally', icon: <Icon><path d="M4 4v16M20 4v16" /><rect x="10" y="8" width="4" height="8" /></Icon> },
  { axis: 'y', label: 'Distribute vertically', icon: <Icon><path d="M4 4h16M4 20h16" /><rect x="8" y="10" width="8" height="4" /></Icon> },
]

/** Lines, areas and curved text with 3+ points (routes never). */
function canSmooth(drawing: Drawing): boolean {
  return (drawing.kind === 'line' || drawing.kind === 'polygon' || drawing.kind === 'curvedText') && drawing.points.length >= 3
}

/** Shared size is offered only when all are pins or all are text (see sharedFields). */
function sizeRange(drawings: Drawing[]): Range {
  return drawings[0].kind === 'pin' ? PIN_SIZE : TEXT_SIZE
}

/** The controls for one drawing. */
function SingleControls({ drawing }: { drawing: Drawing }) {
  const one = [drawing]
  switch (drawing.kind) {
    case 'line':
    case 'route': {
      const { style } = drawing
      return (
        <>
          <ColorField label="Color" value={style.color} drawings={one} edit={(d, color) => restyle(d, { color })} />
          <NumberField label="Width" value={style.width} range={WIDTH} drawings={one} edit={(d, width) => restyle(d, { width })} />
          <SelectField label="Dashes" value={style.dash} options={DASH_OPTIONS} drawings={one} edit={(d, dash) => restyle(d, { dash })} />
          <NumberField label="Opacity" value={style.opacity} range={PERCENT} percent drawings={one}
            edit={(d, opacity) => restyle(d, { opacity })} />
          <BarButton label="Arrowhead" pressed={style.arrow}
            onClick={() => useDrawingStore.getState().updateMany([restyle(drawing, { arrow: !style.arrow })])}>
            <Icon><path d="M5 19L19 5M10 5h9v9" /></Icon>
          </BarButton>
        </>
      )
    }
    case 'polygon':
    case 'rectangle':
    case 'circle': {
      const { style } = drawing
      return (
        <>
          <ColorField label="Fill color" value={style.fillColor} drawings={one} edit={(d, fillColor) => restyle(d, { fillColor })} />
          <NumberField label="Fill opacity" value={style.fillOpacity} range={PERCENT} percent drawings={one}
            edit={(d, fillOpacity) => restyle(d, { fillOpacity })} />
          <ColorField label="Stroke color" value={style.strokeColor} drawings={one} edit={(d, strokeColor) => restyle(d, { strokeColor })} />
          <NumberField label="Stroke width" value={style.strokeWidth} range={STROKE_WIDTH} drawings={one}
            edit={(d, strokeWidth) => restyle(d, { strokeWidth })} />
          <SelectField label="Dashes" value={style.dash} options={DASH_OPTIONS} drawings={one} edit={(d, dash) => restyle(d, { dash })} />
        </>
      )
    }
    case 'text':
    case 'curvedText': {
      const { style } = drawing
      return (
        <>
          <ColorField label="Color" value={style.color} drawings={one} edit={(d, color) => restyle(d, { color })} />
          <NumberField label="Size" value={style.size} range={TEXT_SIZE} drawings={one} edit={(d, size) => restyle(d, { size })} />
          <SelectField label="Weight" value={style.font} options={FONT_OPTIONS} drawings={one} edit={(d, font) => restyle(d, { font })} />
          <NumberField label="Halo width" value={style.haloWidth} range={HALO} drawings={one}
            edit={(d, haloWidth) => restyle(d, { haloWidth })} />
        </>
      )
    }
    case 'pin': {
      const { style } = drawing
      const design: MarkerDesign = style.marker?.design ?? 'classic'
      return (
        <>
          <SelectField label="Design" value={design} options={DESIGN_OPTIONS} drawings={one}
            edit={(d, next) => switchDesign(d as PinDrawing, next)} />
          {style.marker === null && (
            <SelectField label="Shape" value={style.shape} options={SHAPE_OPTIONS} drawings={one} edit={(d, shape) => restyle(d, { shape })} />
          )}
          <ColorField label="Color" value={style.color} drawings={one} edit={(d, color) => restyle(d, { color })} />
          <NumberField label="Size" value={style.size} range={PIN_SIZE} drawings={one} edit={(d, size) => restyle(d, { size })} />
          {style.marker !== null && (
            <NumberField label="Opacity" value={style.opacity} range={PERCENT} percent drawings={one}
              edit={(d, opacity) => restyle(d, { opacity })} />
          )}
        </>
      )
    }
  }
}

/** The controls for several drawings: align, distribute, the fields they all have and Duplicate (16 screen px away). */
function SeveralControls({ drawings, zoom, detailScale }: { drawings: Drawing[]; zoom: number; detailScale: number }) {
  const fields = sharedFields(drawings)
  const [first] = drawings
  const move = (offsets: { x: number; y: number }[]) =>
    useDrawingStore.getState().updateMany(drawings.map((d, i) => translateByPx(d, offsets[i].x, offsets[i].y, zoom)))
  const boxes = () => drawings.map((d) => drawingBox(d, zoom))
  const duplicate = () => {
    const store = useDrawingStore.getState()
    const offset = COPY_OFFSET_PX * detailScale
    store.addMany(cloneDrawings(drawings, store.drawings, (d) => translateByPx(d, offset, offset, zoom)))
  }
  return (
    <>
      <span className="whitespace-nowrap px-1 text-xs text-ui-muted">{drawings.length} selected</span>
      {ALIGNS.map(({ mode, label, icon }) => (
        <BarButton key={mode} label={label} onClick={() => move(alignOffsets(boxes(), mode))}>{icon}</BarButton>
      ))}
      {drawings.length >= 3 && DISTRIBUTES.map(({ axis, label, icon }) => (
        <BarButton key={axis} label={label} onClick={() => move(distributeOffsets(boxes(), axis))}>{icon}</BarButton>
      ))}
      {fields.includes('color') && (
        <ColorField label="Color" value={String(readShared(first, 'color'))} drawings={drawings}
          edit={(d, value) => applyShared(d, 'color', value)} />
      )}
      {fields.includes('opacity') && (
        <NumberField label="Opacity" value={Number(readShared(first, 'opacity'))} range={PERCENT} percent drawings={drawings}
          edit={(d, value) => applyShared(d, 'opacity', value)} />
      )}
      {fields.includes('width') && (
        <NumberField label="Width" value={Number(readShared(first, 'width'))} range={STROKE_WIDTH} drawings={drawings}
          edit={(d, value) => applyShared(d, 'width', value)} />
      )}
      {fields.includes('size') && (
        <NumberField label="Size" value={Number(readShared(first, 'size'))} range={sizeRange(drawings)} drawings={drawings}
          edit={(d, value) => applyShared(d, 'size', value)} />
      )}
      <BarButton label="Duplicate" onClick={duplicate}><span className="px-0.5">Duplicate</span></BarButton>
    </>
  )
}

function openStylePanel() {
  // Show the Draw tab first, so the panel is laid out when it is scrolled to.
  flushSync(() => useDrawingStore.getState().setSidebarTab('draw'))
  document.getElementById(DRAWING_STYLE_ID)?.scrollIntoView({ block: 'start' })
}

/** Presses on the bar are the bar's, never the map's (no selecting, moving or panning underneath). */
const stop = (event: SyntheticEvent) => event.stopPropagation()

/**
 * A floating bar of the most used style settings, above the selected drawings (Select tool only; hidden
 * while dragging, in crop mode and while text is typed on the map).
 * detailScale: how much the map container is enlarged for the preview detail level (2 ** level).
 */
export default function StyleBar({ detailScale = 1 }: { detailScale?: number }) {
  const map = useExportStore((state) => state.mapInstance) as MaplibreMap | null
  const cropMode = useExportStore((state) => state.cropMode)
  const tool = useDrawingStore((state) => state.tool)
  const dragging = useDrawingStore((state) => state.dragging)
  const editingText = useDrawingStore((state) => state.editingTextId !== null)
  const drawings = useDrawingStore((state) => state.drawings)
  const selectedIds = useDrawingStore((state) => state.selectedIds)
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const areaRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const [barSize, setBarSize] = useState({ width: 0, height: 0 })

  // The bar follows the map as it moves and zooms.
  useEffect(() => {
    if (!map) return
    map.on('move', rerender)
    return () => { map.off('move', rerender) }
  }, [map])

  // Its size, for placing it above the selection and keeping it inside the map.
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const { offsetWidth: width, offsetHeight: height } = bar
    if (width !== barSize.width || height !== barSize.height) setBarSize({ width, height })
  })

  const selected = drawings.filter((d) => selectedIds.includes(d.id))
  // Never over the crop rectangle or the words being typed.
  if (!map || tool !== 'select' || dragging || cropMode || editingText || selected.length === 0) return null

  const rect = unionScreenRect(map, selected)
  const top = rect.y / detailScale
  const bottom = (rect.y + rect.height) / detailScale
  const centerX = (rect.x + rect.width / 2) / detailScale
  let left = centerX - barSize.width / 2
  // A lone rectangle, circle or text shows a rotate handle beyond its box; keep the bar clear of it.
  const rotates = selected.length === 1 && ['rectangle', 'circle', 'text'].includes(selected[0].kind)
  const gap = GAP_PX + (rotates ? ROTATE_HANDLE_PX + 12 : 0)
  // Below the selection when above would crowd the map's top buttons (Select area, Export).
  const above = top - gap - barSize.height
  let y = above < FLIP_PX - GAP_PX ? bottom + gap : above
  const area = areaRef.current
  if (area && area.clientWidth > 0) {
    left = Math.min(Math.max(0, area.clientWidth - barSize.width), Math.max(0, left))
    y = Math.min(Math.max(0, area.clientHeight - barSize.height), Math.max(0, y))
  }

  const smoothable = selected.filter(canSmooth)
  return (
    <div ref={areaRef} className="pointer-events-none absolute inset-0 z-30">
      <div ref={barRef} key={selectedIds.join(',')} role="toolbar" aria-label="Style bar"
        onPointerDown={stop} onMouseDown={stop} onClick={stop} onDoubleClick={stop}
        style={{ left, top: y }}
        className="pointer-events-auto absolute flex items-center gap-1 whitespace-nowrap rounded-md border border-ui-edge bg-ui-surface px-1.5 py-1 text-ui-ink shadow">
        {selected.length === 1
          ? <SingleControls drawing={selected[0]} />
          : <SeveralControls drawings={selected} zoom={map.getZoom()} detailScale={detailScale} />}
        {smoothable.length > 0 && (
          <BarButton label="Smooth" onClick={() => useDrawingStore.getState().updateMany(smoothable.map(smoothDrawing))}>
            <span className="px-0.5">Smooth</span>
          </BarButton>
        )}
        <BarButton label="More style options" onClick={openStylePanel}>⋯</BarButton>
      </div>
    </div>
  )
}
