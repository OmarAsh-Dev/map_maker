import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { AE_BUILD_SCRIPT } from './aeBuildScript'
import { allocateAeFolder, findAfterEffects, runInAfterEffects, writeAeProject } from './afterEffects'
import type { AeExportPayload, AeImageLayer, AeInfo, AeResult } from './aeTypes'
import { renderAttributionPng } from './attribution'
import { compositeChunks, hasVisibleChunkPixels, type CompositorChunk } from './compositor'
import { assemblePsd, type PsdLayer } from './psd'
import { writeLargePsd } from './largePsd'

export interface ExportJobSpec {
  mode: 'flat' | 'layered'
  container: 'psd' | 'png-folder' | 'after-effects'
  cols: number
  rows: number
  chunkPx: number
  actualWidth: number
  actualHeight: number
  outWidth: number
  outHeight: number
  /** name/folder: a drawing layer's own name and the folder it goes in (PSD group or PNG subfolder). */
  groups: {
    id: string
    label: string
    embedAttribution?: boolean
    name?: string
    folder?: string
    stackRole?: 'geometry' | 'labels'
  }[]
  outPath: string
  attribution: string | null
}

export type ExportProgress =
  | { stage: 'compositing'; group: string; done: number; total: number }
  | { stage: 'assembling' }
  | { stage: 'building-ae' }
  | { stage: 'done'; path: string; aeResult?: AeResult }
  | { stage: 'error'; message: string }

export interface AeSessionDeps {
  findAfterEffects?: () => Promise<AeInfo>
  allocateAeFolder?: typeof allocateAeFolder
  writeAeProject?: typeof writeAeProject
  runInAfterEffects?: typeof runInAfterEffects
}

const FLAT_GROUP = 'Flat'
const PSD_MEMORY_BUDGET = 512 * 1024 ** 2

const DRAWING_PREFIX = 'Drawing - '
const MARKER_ASSET_FILE_RE = /^images\/markers\/[a-zA-Z0-9._-]+\.png$/

function decodeDataUrl(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(',')
  if (comma < 0 || !dataUrl.startsWith('data:')) {
    throw new Error('Invalid marker data URL')
  }
  const header = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  return header.includes(';base64')
    ? Buffer.from(payload, 'base64')
    : Buffer.from(decodeURIComponent(payload), 'utf8')
}

function slugify(label: string): string {
  const slug = label
    .trim()
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
  return slug.length > 0 ? slug : 'layer'
}

export class ExportSession {
  private readonly spec: ExportJobSpec
  private readonly onProgress: (p: ExportProgress) => void
  private readonly aeDeps: AeSessionDeps
  private readonly buckets = new Map<string, CompositorChunk[]>()
  private readonly emptyCounts = new Map<string, number>()
  private readonly composited = new Map<string, Buffer | null>()
  private readonly inFlight = new Map<string, Promise<void>>()
  private readonly totalGroups: number
  private aePayload: AeExportPayload | null = null
  private groupsDone = 0
  private readonly abortController = new AbortController()
  private failureMessage: string | null = null
  private finished = false

  constructor(spec: ExportJobSpec, onProgress: (p: ExportProgress) => void, aeDeps: AeSessionDeps = {}) {
    this.spec = spec
    this.onProgress = onProgress
    this.aeDeps = aeDeps
    this.totalGroups = spec.mode === 'flat' ? 1 : spec.groups.length
  }

  setAeData(payload: AeExportPayload): void {
    this.assertUsable()
    this.aePayload = payload
  }

  async addChunk(groupLabel: string, chunk: CompositorChunk): Promise<void> {
    this.assertUsable()
    const key = this.spec.mode === 'flat' ? FLAT_GROUP : groupLabel
    let bucket = this.buckets.get(key)
    if (!bucket) {
      bucket = []
      this.buckets.set(key, bucket)
    }
    bucket.push(chunk)
    await this.compositeIfComplete(key)
  }

  /** A chunk the renderer skipped because nothing is drawn there: it counts but stores nothing. */
  async addEmptyChunk(groupLabel: string, _col: number, _row: number): Promise<void> {
    this.assertUsable()
    const key = this.spec.mode === 'flat' ? FLAT_GROUP : groupLabel
    this.emptyCounts.set(key, (this.emptyCounts.get(key) ?? 0) + 1)
    await this.compositeIfComplete(key)
  }

  private async compositeIfComplete(key: string): Promise<void> {
    const bucket = this.buckets.get(key) ?? []
    if (bucket.length + (this.emptyCounts.get(key) ?? 0) !== this.spec.cols * this.spec.rows) return

    const task = this.compositeGroup(key, bucket)
    this.inFlight.set(key, task)
    await task
    if (this.failureMessage) throw new Error(this.failureMessage)
  }

  private async compositeGroup(key: string, bucket: CompositorChunk[]): Promise<void> {
    try {
      const { mode, container, cols, rows, chunkPx, outWidth, outHeight } = this.spec
      const empty = mode === 'layered' && (container === 'png-folder' || container === 'after-effects') &&
        !(await hasVisibleChunkPixels(bucket, chunkPx, outWidth, outHeight))
      if (this.abortController.signal.aborted) return
      const png = empty ? null : await compositeChunks(bucket, cols, rows, chunkPx, outWidth, outHeight)
      if (this.abortController.signal.aborted) return
      this.composited.set(key, png)
      this.buckets.delete(key)
      this.emptyCounts.delete(key)
      this.groupsDone++
      this.onProgress({
        stage: 'compositing',
        group: key,
        done: this.groupsDone,
        total: this.totalGroups,
      })
    } catch (err) {
      if (!this.failureMessage) {
        this.fail(err instanceof Error ? err.message : String(err))
      }
    } finally {
      this.inFlight.delete(key)
    }
  }

  async finish(): Promise<void> {
    this.assertUsable()
    await Promise.allSettled([...this.inFlight.values()])
    this.assertUsable()

    if (this.spec.mode === 'flat') {
      if (!this.composited.has(FLAT_GROUP)) {
        const received = this.buckets.get(FLAT_GROUP)?.length ?? 0
        this.fail(
          `Incomplete export: expected ${this.spec.cols * this.spec.rows} chunks, received ${received}`
        )
        throw new Error(this.failureMessage!)
      }
      this.onProgress({ stage: 'assembling' })
      await mkdir(dirname(this.spec.outPath), { recursive: true })
      let png = this.composited.get(FLAT_GROUP)!
      if (this.spec.attribution !== null) {
        png = await this.compositeAttribution(png, this.spec.attribution)
      }
      await writeFile(this.spec.outPath, png)
      this.finished = true
      this.onProgress({ stage: 'done', path: this.spec.outPath })
      return
    }

    for (const group of this.spec.groups) {
      if (!this.composited.has(group.label)) {
        this.fail(`Missing chunks for group "${group.label}"`)
        throw new Error(this.failureMessage!)
      }
    }

    this.onProgress({ stage: 'assembling' })

    if (this.spec.container === 'psd') {
      const layers: PsdLayer[] = this.spec.groups.map((group) => ({
        name: group.name ?? group.label,
        png: this.composited.get(group.label)!,
        ...(group.folder && { folder: group.folder }),
      }))
      if (this.spec.attribution !== null) {
        layers.push({
          name: 'Attribution',
          png: await renderAttributionPng(
            this.spec.outWidth,
            this.spec.outHeight,
            this.spec.attribution
          ),
        })
      }
      await mkdir(dirname(this.spec.outPath), { recursive: true })
      const { outWidth, outHeight, outPath } = this.spec
      const canvasBytes = outWidth * outHeight * 4
      // The in-memory writer also allocates scratch space and a merged canvas.
      if (canvasBytes * (layers.length + 4) > PSD_MEMORY_BUDGET) {
        await writeLargePsd(layers, outWidth, outHeight, outPath, () => this.assertUsable())
      } else {
        const buffer = await assemblePsd(layers, outWidth, outHeight)
        this.assertUsable()
        await writeFile(outPath, buffer)
      }
      this.finished = true
      this.onProgress({ stage: 'done', path: this.spec.outPath })
      return
    }

    if (this.spec.container === 'after-effects') {
      await this.finishAfterEffects()
      return
    }

    const visibleGroups = this.spec.groups.filter((group) => this.composited.get(group.label) !== null)
    if (visibleGroups.length === 0) {
      const message = 'No visible layers in the selected area.'
      this.fail(message)
      throw new Error(message)
    }
    await mkdir(this.spec.outPath, { recursive: true })
    const credit = this.spec.attribution
    const used = new Set<string>()
    for (const group of visibleGroups) {
      const png = this.composited.get(group.label)!
      // Drawings are named after themselves: in their folder, or with a prefix beside the map layers.
      const directory = group.folder ? join(this.spec.outPath, group.folder) : this.spec.outPath
      const base = slugify(group.name === undefined ? group.label : group.folder ? group.name : DRAWING_PREFIX + group.name)
      let file = join(directory, `${base}.png`)
      for (let n = 2; used.has(file.toLowerCase()); n++) file = join(directory, `${base}-${n}.png`)
      used.add(file.toLowerCase())
      if (group.folder) await mkdir(directory, { recursive: true })
      await writeFile(
        file,
        group.embedAttribution && credit !== null ? await this.compositeAttribution(png, credit) : png
      )
    }
    if (credit !== null && !visibleGroups.some((group) => group.embedAttribution)) {
      await writeFile(
        join(this.spec.outPath, 'Attribution.png'),
        await renderAttributionPng(
          this.spec.outWidth,
          this.spec.outHeight,
          credit
        )
      )
    }
    this.finished = true
    this.onProgress({ stage: 'done', path: this.spec.outPath })
  }

  private async finishAfterEffects(): Promise<void> {
    if (!this.aePayload) {
      this.fail('Missing After Effects export data')
      throw new Error(this.failureMessage!)
    }
    const visibleGroups = this.spec.groups.filter((group) => this.composited.get(group.label) !== null)
    const hasAeContent =
      visibleGroups.length > 0 ||
      this.aePayload.vectors.length > 0 ||
      this.aePayload.texts.length > 0 ||
      this.aePayload.overlays.length > 0
    if (!hasAeContent) {
      const message = 'No visible layers in the selected area.'
      this.fail(message)
      throw new Error(message)
    }

    const assets = this.aePayload.markerAssets ?? []
    for (const asset of assets) {
      if (typeof asset.file !== 'string' || !MARKER_ASSET_FILE_RE.test(asset.file) || asset.file.includes('..')) {
        const message = `Invalid marker asset path: ${String(asset.file)}`
        this.fail(message)
        throw new Error(message)
      }
    }

    const alloc = this.aeDeps.allocateAeFolder ?? allocateAeFolder
    const detect = this.aeDeps.findAfterEffects ?? findAfterEffects
    const writeProj = this.aeDeps.writeAeProject ?? writeAeProject
    const runAe = this.aeDeps.runInAfterEffects ?? runInAfterEffects

    const { folderPath, projectName } = await alloc(this.spec.outPath)
    const imagesDir = join(folderPath, 'images')
    await mkdir(imagesDir, { recursive: true })

    if (assets.length > 0) {
      const markersDir = join(imagesDir, 'markers')
      await mkdir(markersDir, { recursive: true })
      for (const asset of assets) {
        const resolved = join(folderPath, asset.file)
        if (dirname(resolved) !== markersDir) {
          const message = `Invalid marker asset path: ${asset.file}`
          this.fail(message)
          throw new Error(message)
        }
        try {
          const raw = decodeDataUrl(asset.dataUrl)
          const png = await sharp(raw, { limitInputPixels: false }).rotate().png().toBuffer()
          await writeFile(resolved, png)
        } catch {
          // Corrupt individual marker image; build.jsx falls back cleanly if missing.
        }
      }
    }

    const imageLayers: AeImageLayer[] = []
    for (let i = 0; i < visibleGroups.length; i++) {
      const group = visibleGroups[i]
      const png = this.composited.get(group.label)!
      const num = String(i + 1).padStart(2, '0')
      const safeName = group.label.trim().replace(/[<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ') || 'Layer'
      const fileName = `${num} ${safeName}.png`
      await writeFile(join(imagesDir, fileName), png)
      const stackRole: 'geometry' | 'labels' =
        group.stackRole ?? (group.label.endsWith(' labels') ? 'labels' : 'geometry')
      imageLayers.push({
        name: group.label,
        file: `images/${fileName}`,
        stackGroup: group.id,
        stackRole,
      })
    }

    const { markerAssets: _dropAssets, ...basePayload } = this.aePayload
    const payload: AeExportPayload = {
      ...basePayload,
      name: projectName,
      images: imageLayers,
    }

    const { scriptPath } = await writeProj(folderPath, payload, AE_BUILD_SCRIPT)
    const aeInfo = await detect()
    let aeResult: AeResult
    if (!aeInfo.found || !aeInfo.exePath) {
      aeResult = { status: 'not-found', folderPath }
    } else {
      this.onProgress({ stage: 'building-ae' })
      aeResult = await runAe(aeInfo.exePath, folderPath, scriptPath, { signal: this.abortController.signal })
    }

    this.finished = true
    this.onProgress({ stage: 'done', path: folderPath, aeResult })
  }

  private async compositeAttribution(png: Buffer, text: string): Promise<Buffer> {
    const overlay = await renderAttributionPng(this.spec.outWidth, this.spec.outHeight, text)
    return sharp(png, { limitInputPixels: false })
      .composite([{ input: overlay, left: 0, top: 0, limitInputPixels: false }])
      .png()
      .toBuffer()
  }

  cancel(): void {
    this.abortController.abort()
  }

  private assertUsable(): void {
    if (this.abortController.signal.aborted) throw new Error('Export cancelled')
    if (this.failureMessage) throw new Error(this.failureMessage)
    if (this.finished) throw new Error('Export already finished')
  }

  private fail(message: string): void {
    this.failureMessage = message
    this.onProgress({ stage: 'error', message })
  }
}
