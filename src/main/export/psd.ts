import { initializeCanvas, writePsdBuffer, type Layer, type Psd } from 'ag-psd'
import { createCanvas } from 'canvas'
import sharp from 'sharp'

export interface PsdLayer {
  name: string
  png: Buffer
  /** Consecutive layers with the same folder are grouped in one open layer folder. */
  folder?: string
}

/** Layers bottom → top, with runs of the same folder gathered into one entry. */
export function groupLayerRuns(layers: PsdLayer[]): ({ layer: PsdLayer } | { folder: string; layers: PsdLayer[] })[] {
  const runs: ({ layer: PsdLayer } | { folder: string; layers: PsdLayer[] })[] = []
  for (const layer of layers) {
    const last = runs.at(-1)
    if (layer.folder && last && 'folder' in last && last.folder === layer.folder) last.layers.push(layer)
    else if (layer.folder) runs.push({ folder: layer.folder, layers: [layer] })
    else runs.push({ layer })
  }
  return runs
}

const MAX_PSD_DIMENSION = 30000

type PsdCanvas = NonNullable<Layer['canvas']>

let canvasReady = false

function ensureCanvasInitialized(): void {
  if (canvasReady) return
  initializeCanvas((width, height) => createCanvas(width, height) as unknown as PsdCanvas)
  canvasReady = true
}

async function pngToCanvas(png: Buffer, width: number, height: number): Promise<PsdCanvas> {
  const { data, info } = await sharp(png, { limitInputPixels: false })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const canvas = createCanvas(width, height) as unknown as PsdCanvas
  const ctx = canvas.getContext('2d')!
  const imageData = ctx.createImageData(width, height)
  const rows = Math.min(info.height, height)
  for (let y = 0; y < rows; y++) {
    const src = y * info.width * 4
    imageData.data.set(data.subarray(src, src + Math.min(info.width, width) * 4), y * width * 4)
  }
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

async function flattenLayers(layers: PsdLayer[], width: number, height: number): Promise<PsdCanvas> {
  const base = sharp({
    create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    limitInputPixels: false,
  })
  const flat = await (
    layers.length > 0
      ? base.composite(
          layers.map((layer) => ({
            input: layer.png,
            left: 0,
            top: 0,
            blend: 'over' as const,
            limitInputPixels: false,
          }))
        )
      : base
  )
    .ensureAlpha()
    .raw()
    .toBuffer()
  const canvas = createCanvas(width, height) as unknown as PsdCanvas
  const ctx = canvas.getContext('2d')!
  const imageData = ctx.createImageData(width, height)
  imageData.data.set(flat.subarray(0, width * height * 4))
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

export async function assemblePsd(layers: PsdLayer[], width: number, height: number): Promise<Buffer> {
  ensureCanvasInitialized()

  const toLayer = async (layer: PsdLayer): Promise<Layer> => ({
    name: layer.name,
    top: 0,
    left: 0,
    bottom: height,
    right: width,
    canvas: await pngToCanvas(layer.png, width, height),
  })
  // Photoshop stores the bottom layer first, as ag-psd writes children.
  const children: Layer[] = []
  for (const run of groupLayerRuns(layers)) {
    if ('layer' in run) {
      children.push(await toLayer(run.layer))
    } else {
      const inner: Layer[] = []
      for (const layer of run.layers) inner.push(await toLayer(layer))
      children.push({ name: run.folder, opened: true, children: inner })
    }
  }

  const psd: Psd = {
    width,
    height,
    children,
    canvas: await flattenLayers(layers, width, height),
  }

  return writePsdBuffer(psd, {
    psb: width > MAX_PSD_DIMENSION || height > MAX_PSD_DIMENSION,
  })
}
