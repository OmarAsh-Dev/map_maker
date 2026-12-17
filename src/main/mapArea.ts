import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { StyleSpecification } from 'maplibre-gl'
import { MAX_EXPORT_PX, mercatorFraction } from '../renderer/src/lib/chunkPlan'
import type { CropBounds } from '../renderer/src/lib/chunkPlan'
import { ASPECT_RATIO_PRESETS, BASEMAP_STYLES, MAX_DETAIL_LEVEL, RETIRED_BASEMAPS } from '../renderer/src/lib/mapSettings'
import type { AspectRatioId } from '../renderer/src/lib/mapSettings'
import { validatePresetStyle } from './presets'
import { normalizeDrawings } from '../renderer/src/lib/drawings/model'
import type { Drawing } from '../renderer/src/lib/drawings/model'

export interface MapArea {
  kind: 'map-maker-area'
  version: 1 | 2
  bounds: CropBounds
  style: StyleSpecification
  basemapUrl: string
  detailLevel: number
  aspectRatio: AspectRatioId
  longEdgePx: number
  referenceZoom: number | null
  /** Missing in areas saved before drawings existed. */
  drawings?: Drawing[]
}

const MAX_AREA_BYTES = 17 * 1024 * 1024
const AREA_SIZE_ERROR = 'Choose a map area file no larger than 17 MB.'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateMapArea(value: unknown): asserts value is MapArea {
  if (!isRecord(value) || value.kind !== 'map-maker-area') {
    if (isRecord(value) && value.version === 8) {
      throw new Error('This is a style preset. Use Import JSON to open it.')
    }
    throw new Error('Choose a Map Maker area file.')
  }
  if (value.version !== 1 && value.version !== 2) throw new Error('This map area file version is unsupported.')
  const { bounds, basemapUrl, detailLevel, referenceZoom, aspectRatio, longEdgePx, style } = value
  if (!isRecord(bounds) || !isFiniteNumber(bounds.west) || !isFiniteNumber(bounds.east) ||
      !isFiniteNumber(bounds.south) || !isFiniteNumber(bounds.north) ||
      bounds.east <= bounds.west || bounds.east - bounds.west > 360 ||
      bounds.south < -90 || bounds.north > 90 ||
      mercatorFraction(bounds.north) >= mercatorFraction(bounds.south)) {
    throw new Error('Invalid map area bounds.')
  }
  if (!BASEMAP_STYLES.some(({ url }) => url === basemapUrl)) throw new Error('Invalid map area basemap.')
  if (typeof detailLevel !== 'number' || !Number.isInteger(detailLevel) ||
      detailLevel < 0 || detailLevel > MAX_DETAIL_LEVEL) {
    throw new Error('Invalid map area detail level.')
  }
  if (referenceZoom !== null && (!isFiniteNumber(referenceZoom) || referenceZoom < -2 || referenceZoom > 26)) {
    throw new Error('Invalid map area reference zoom.')
  }
  if (!ASPECT_RATIO_PRESETS.some(({ id }) => id === aspectRatio)) throw new Error('Invalid map area aspect ratio.')
  if (typeof longEdgePx !== 'number' || !Number.isInteger(longEdgePx) || longEdgePx < 1 || longEdgePx > MAX_EXPORT_PX) {
    throw new Error('Invalid map area export size.')
  }
  if (!isRecord(style)) throw new Error('The map area is missing its style.')
  validatePresetStyle(JSON.stringify(style))
  // Older files lack newer drawing fields; fill them in so the app sees complete drawings.
  if (value.drawings !== undefined) value.drawings = normalizeDrawings(value.drawings)
}

export function parseMapArea(json: string): MapArea {
  if (Buffer.byteLength(json, 'utf8') > MAX_AREA_BYTES) throw new Error(AREA_SIZE_ERROR)
  let area: unknown
  try {
    area = JSON.parse(json.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('The map area file is not valid JSON.')
  }
  if (isRecord(area) && typeof area.basemapUrl === 'string' && Object.hasOwn(RETIRED_BASEMAPS, area.basemapUrl)) {
    area.basemapUrl = RETIRED_BASEMAPS[area.basemapUrl]
  }
  validateMapArea(area)
  return area
}

/** Any area (version 1 or 2) is written as version 2. */
export function serializeMapArea(area: unknown): string {
  validateMapArea(area)
  const json = `${JSON.stringify({ ...area, version: 2 })}\n`
  if (Buffer.byteLength(json, 'utf8') > MAX_AREA_BYTES) throw new Error(AREA_SIZE_ERROR)
  return json
}

export async function readMapAreaFile(path: string): Promise<MapArea> {
  const info = await stat(path)
  if (!info.isFile() || info.size > MAX_AREA_BYTES) throw new Error(AREA_SIZE_ERROR)
  return parseMapArea(await readFile(path, 'utf8'))
}

export async function writeMapAreaFile(path: string, json: string): Promise<void> {
  const temporary = join(dirname(path), `.map-maker-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, json, { encoding: 'utf8', flag: 'wx' })
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}
