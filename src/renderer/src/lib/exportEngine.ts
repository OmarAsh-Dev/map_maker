import type { StyleSpecification } from 'maplibre-gl'
import { lngLatToWorldPx, planChunks } from './chunkPlan'
import type { Chunk, ChunkPlan, CropBounds } from './chunkPlan'
import { exportGroups } from './maskPasses'
import type { ExportGroup, PassKind } from './maskPasses'
import { isSatelliteImageryOnly, OSM_ATTRIBUTION, satelliteExportAttribution } from './satelliteBasemaps'
import { MAX_RENDER_ZOOM, MIN_MAP_ZOOM } from './mapSettings'
import type { LayerMap } from './styleMap'
import { styleForRendering } from './styleMap'
import { drawingBounds } from './drawings/geometry'
import { withDrawings } from './drawings/layers'
import { displayName } from './drawings/model'
import type { Drawing, TextStyle } from './drawings/model'
import { evictMarkerImages, markerLayout, prepareMarkerImages } from './markers/images'

const FLAT_GROUP = 'Flat'
const LARGE_EXPORT_EDGE_PX = 8192
const LARGE_EXPORT_MAP_WAIT_MS = 5 * 60_000
const MAX_OVERSCAN_CSS_PX = 512

export const ATTRIBUTION_TEXT = OSM_ATTRIBUTION

export interface ExportChunkImage {
  col: number
  row: number
  png: ArrayBuffer
}

export interface ExportRenderer {
  ensureStyle(style: StyleSpecification, signal?: AbortSignal): Promise<void>
  renderChunk(
    plan: ChunkPlan,
    chunk: Chunk,
    pass: PassKind,
    layerMap: LayerMap,
    style: StyleSpecification,
    signal?: AbortSignal
  ): Promise<ExportChunkImage>
  destroy(): void
}

export interface EnginePass {
  pass: PassKind
  groupLabel: string
  /** Only for drawing passes: chunks outside these bounds (plus margin) are sent empty. */
  drawing?: { bounds: [number, number, number, number]; marginPx: number }
}

export interface ExportGroupEntry {
  id: string
  label: string
  embedAttribution?: boolean
  name?: string
  folder?: string
}

const DRAWINGS_FOLDER = 'Drawings'

/** Whether any of a drawing's bounds, grown by marginPx output pixels, falls in this chunk. */
export function chunkNeedsDrawing(
  plan: ChunkPlan,
  chunk: Chunk,
  bounds: [number, number, number, number],
  marginPx: number
): boolean {
  const [west, south, east, north] = bounds
  const a = lngLatToWorldPx(west, north, plan.zoom)
  const b = lngLatToWorldPx(east, south, plan.zoom)
  const center = lngLatToWorldPx(chunk.lng, chunk.lat, plan.zoom)
  const half = plan.chunkPx / 2
  return Math.max(a.x, b.x) + marginPx >= center.x - half &&
    Math.min(a.x, b.x) - marginPx <= center.x + half &&
    Math.max(a.y, b.y) + marginPx >= center.y - half &&
    Math.min(a.y, b.y) - marginPx <= center.y + half
}

/** The largest size in style pixels a drawing reaches past its points. */
function drawingReachPx(drawing: Drawing): number {
  // Labels don't wrap; count the longest line and the line count generously in both directions.
  const textReach = (text: string, style: TextStyle) => {
    const lines = text.split('\n')
    const longest = Math.max(1, ...lines.map((line) => line.length))
    const shadow = style.shadow ? Math.max(Math.abs(style.shadow.offsetX), Math.abs(style.shadow.offsetY)) + style.shadow.blur : 0
    const background = style.background === 'none' ? 0 : 0.6 * style.size
    return style.haloWidth + shadow + background +
      style.size * Math.max(longest * (1 + style.letterSpacing), 1.2 * lines.length)
  }
  switch (drawing.kind) {
    case 'text':
      return textReach(drawing.text, drawing.style)
    case 'curvedText':
      // Letters are centred on the curve and may run past its ends: the whole text length covers that.
      return textReach(drawing.text.replace(/\n/g, ' '), drawing.style)
    case 'pin': {
      if (drawing.style.marker !== null) {
        const layout = markerLayout(drawing, 1)
        return Math.max(layout.width, layout.height)
      }
      const icon = 32 * drawing.style.size
      if (!drawing.label) return icon
      const { size } = drawing.style.label
      // The label starts 1.2 × pin size ems to the right of the pin (or sits above it) and up to 1 em higher.
      return icon + (2.2 * drawing.style.size + 1) * size + textReach(drawing.label, drawing.style.label)
    }
    case 'line':
    case 'route':
      return 4 * drawing.style.width
    default:
      return 4 * drawing.style.strokeWidth
  }
}

function drawingEntries(drawings: Drawing[], asFolder: boolean, taken: Set<string>): ExportGroupEntry[] {
  // Groups stack bottom → top; the list's first drawing is the top one.
  return drawings.filter((drawing) => !drawing.hidden).reverse().map((drawing) => {
    const name = displayName(drawing)
    const base = `Drawing: ${name}`
    let label = base
    for (let n = 2; taken.has(label); n++) label = `${base} (${n})`
    taken.add(label)
    return { id: drawing.id, label, name, ...(asFolder && { folder: DRAWINGS_FOLDER }) }
  })
}

export function computePasses(
  mode: 'flat' | 'layered',
  groups: ExportGroup[]
): EnginePass[] {
  if (mode === 'flat') {
    return [{ pass: { type: 'flat' }, groupLabel: FLAT_GROUP }]
  }
  const passes: EnginePass[] = []
  for (const group of groups) {
    passes.push({ pass: { type: 'geometry', groupId: group.id }, groupLabel: group.label })
    if (!group.geometryOnly) {
      passes.push({ pass: { type: 'labels', groupId: group.id }, groupLabel: `${group.label} labels` })
    }
  }
  return passes
}

export function flattenGroupsForExport(
  groups: ExportGroup[],
  embedSatelliteCredit = false
): ExportGroupEntry[] {
  const entries: ExportGroupEntry[] = []
  for (const group of groups) {
    entries.push({ id: group.id, label: group.label, ...(embedSatelliteCredit && group.geometryOnly && { embedAttribution: true }) })
    if (!group.geometryOnly) entries.push({ id: group.id, label: `${group.label} labels` })
  }
  return entries
}

export interface RunExportOptions {
  bounds: CropBounds
  longEdgePx: number
  mode: 'flat' | 'layered'
  container: 'psd' | 'png-folder'
  style: StyleSpecification
  layerMap: LayerMap
  outPath: string
  attribution: boolean
  cropZoom?: number | null
  /** Drawings, top first. */
  drawings: Drawing[]
  drawingsAsFolder: boolean
  /** 2 ** preview detail level: drawing sizes on screen are multiplied by this. */
  sizeScale: number
  renderer?: ExportRenderer
  onProgress: (done: number, total: number) => void
  onWarning?: (message: string) => void
  signal: AbortSignal
}

export function exportScaleFactor(planZoom: number, cropZoom: number | null | undefined): number {
  if (cropZoom == null || !Number.isFinite(cropZoom)) return 1
  return Math.pow(2, planZoom - cropZoom)
}

export async function runExport(opts: RunExportOptions): Promise<void> {
  const plan = planChunks(opts.bounds, opts.longEdgePx)
  const mapStyle = styleForRendering(opts.style)
  const satelliteOnly = isSatelliteImageryOnly(mapStyle)
  // A satellite plate has no vector styling to preserve at the preview zoom.
  const referenceZoom = satelliteOnly
    ? Math.min(MAX_RENDER_ZOOM, Math.max(MIN_MAP_ZOOM, plan.zoom))
    : opts.cropZoom
  const factor = exportScaleFactor(plan.zoom, referenceZoom)
  // Satellite plates render at factor 1, so drawings are enlarged in the style instead.
  // The pixel ratio covers referenceZoom → plan zoom; the style covers the crop zoom → referenceZoom.
  const drawingScale = opts.sizeScale * (satelliteOnly ? exportScaleFactor(referenceZoom ?? plan.zoom, opts.cropZoom) : 1)
  // Curved text is laid out where the export renders: the reference zoom, in style pixels times drawingScale.
  const style = withDrawings(mapStyle, opts.drawings, drawingScale, referenceZoom ?? plan.zoom)
  const groups = opts.mode === 'flat' ? [] : exportGroups(opts.layerMap, mapStyle)
  const passes = computePasses(opts.mode, groups)
  const groupEntries = flattenGroupsForExport(groups, opts.container === 'png-folder')
  if (opts.mode === 'layered') {
    const byId = new Map(opts.drawings.map((drawing) => [drawing.id, drawing]))
    const entries = drawingEntries(opts.drawings, opts.drawingsAsFolder, new Set(groupEntries.map(({ label }) => label)))
    for (const entry of entries) {
      const drawing = byId.get(entry.id)!
      groupEntries.push(entry)
      passes.push({
        pass: { type: 'drawing', id: drawing.id },
        groupLabel: entry.label,
        drawing: { bounds: drawingBounds(drawing), marginPx: (64 + drawingReachPx(drawing)) * drawingScale * factor },
      })
    }
  }
  if (opts.signal.aborted) {
    throw new Error('Export cancelled')
  }

  // Ruling R5: prepare marker pictures at the ChunkRenderer's exact pixelRatio (factor) and drawingScale.
  const exportImageKeys = new Set<string>()
  let renderer = opts.renderer
  let begun = false
  try {
    const warnings = await prepareMarkerImages(opts.drawings, drawingScale, factor, {
      trackAdded: exportImageKeys,
    })
    for (const warning of warnings) opts.onWarning?.(warning)
    if (opts.signal.aborted) {
      throw new Error('Export cancelled')
    }

    window.api.beginExport({
      mode: opts.mode,
      container: opts.container,
      cols: plan.cols,
      rows: plan.rows,
      chunkPx: plan.chunkPx,
      actualWidth: plan.actualWidth,
      actualHeight: plan.actualHeight,
      outWidth: plan.actualWidth,
      outHeight: plan.actualHeight,
      groups: groupEntries,
      outPath: opts.outPath,
      attribution: satelliteExportAttribution(style) ?? (opts.attribution ? ATTRIBUTION_TEXT : null),
    })
    begun = true

    if (!renderer) {
      const { ChunkRenderer } = await import('./chunkRenderer')
      const longEdge = Math.max(plan.actualWidth, plan.actualHeight)
      const visibleDrawings = opts.drawings.filter((d) => !d.hidden)
      const maxReachOutPx = visibleDrawings.reduce(
        (max, d) => Math.max(max, drawingReachPx(d) * drawingScale * factor),
        0,
      )
      const overscanCssPx = visibleDrawings.length > 0
        ? Math.min(MAX_OVERSCAN_CSS_PX, Math.ceil(maxReachOutPx / factor))
        : 0
      renderer = new ChunkRenderer({
        chunkPx: plan.chunkPx,
        pixelRatio: factor,
        ...(overscanCssPx > 0 && { overscanCssPx }),
        mapWaitTimeoutMs: longEdge >= LARGE_EXPORT_EDGE_PX ? LARGE_EXPORT_MAP_WAIT_MS : undefined,
      })
    }
    const total = passes.length * plan.chunks.length
    let done = 0
    opts.onProgress(0, total)
    if (total > 0) {
      await renderer.ensureStyle(style, opts.signal)
    }
    for (const { pass, groupLabel, drawing } of passes) {
      for (const chunk of plan.chunks) {
        if (opts.signal.aborted) {
          throw new Error('Export cancelled')
        }
        if (drawing && !chunkNeedsDrawing(plan, chunk, drawing.bounds, drawing.marginPx)) {
          window.api.sendEmptyChunk(groupLabel, chunk.col, chunk.row)
          done += 1
          opts.onProgress(done, total)
          continue
        }
        const image = await renderer.renderChunk(
          plan,
          chunk,
          pass,
          opts.layerMap,
          style,
          opts.signal
        )
        window.api.sendChunk(groupLabel, image.col, image.row, image.png)
        done += 1
        opts.onProgress(done, total)
      }
    }
    await window.api.finishExport()
  } catch (err) {
    if (begun && !opts.signal.aborted) {
      window.api.cancelExport()
    }
    throw err
  } finally {
    if (renderer) {
      renderer.destroy()
    }
    evictMarkerImages(exportImageKeys)
  }
}
