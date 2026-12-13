import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable, type Writable } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import { createDeflate } from 'node:zlib'
import sharp, { type OverlayOptions } from 'sharp'
import { groupLayerRuns, type PsdLayer } from './psd'

const BAND_ROWS = 256
const PSD_FILE_LIMIT = 2 * 1024 ** 3
const ZIP_COMPRESSION = 2
const RLE_COMPRESSION = 1
const CHANNELS = [0, 1, 2, 3]
const OPEN_FOLDER = 1
const BOUNDING_DIVIDER = 3

interface ChannelFile {
  path: string
  stream: Writable
  done: Promise<void>
}

interface LayerFiles {
  name: string
  raster: string
  channels: ChannelFile[]
  hasPixels: boolean
}

function openChannel(path: string, zip: boolean): ChannelFile {
  const file = createWriteStream(path)
  const deflate = zip ? createDeflate({ level: 1 }) : undefined
  const stream = deflate ?? file
  const done = deflate ? pipeline(deflate, file) : finished(file)
  // The error is also handled when the writers are closed, even if one fails mid-band.
  void done.catch(() => {})
  return { path, stream, done }
}

function writeBytes(channel: ChannelFile, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) =>
    channel.stream.write(data, (error) => error ? reject(error) : resolve())
  )
}

function uint16(value: number): Buffer {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16BE(value)
  return buffer
}

function uint32(value: number): Buffer {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value)
  return buffer
}

function fileHeader(width: number, height: number): Buffer {
  const header = Buffer.alloc(34)
  header.write('8BPS')
  header.writeUInt16BE(1, 4)
  header.writeUInt16BE(4, 12)
  header.writeUInt32BE(height, 14)
  header.writeUInt32BE(width, 18)
  header.writeUInt16BE(8, 22)
  header.writeUInt16BE(3, 24)
  return header
}

/** Section divider info: a folder's own record (with pass-through blending) or the end-of-folder marker. */
function sectionInfo(type: number): Buffer {
  const data = type === OPEN_FOLDER
    ? Buffer.concat([uint32(type), Buffer.from('8BIMpass')])
    : uint32(type)
  return Buffer.concat([Buffer.from('8BIMlsct'), uint32(data.length), data])
}

function layerRecord(name: string, width: number, height: number, lengths: number[], section?: number): Buffer {
  const record = Buffer.alloc(54)
  record.writeInt32BE(height, 8)
  record.writeInt32BE(width, 12)
  record.writeUInt16BE(4, 16)
  for (const c of CHANNELS) {
    record.writeInt16BE(c === 3 ? -1 : c, 18 + c * 6)
    record.writeUInt32BE(lengths[c], 20 + c * 6)
  }
  record.write('8BIMnorm', 42)
  record[50] = 255
  record[52] = 8

  const ascii = Buffer.from(name.replace(/[^\x20-\x7e]/g, '?').slice(0, 255), 'ascii')
  const pascal = Buffer.alloc(Math.ceil((ascii.length + 1) / 4) * 4)
  pascal[0] = ascii.length
  ascii.copy(pascal, 1)
  const unicode = Buffer.from(name, 'utf16le').swap16()
  const unicodeTag = Buffer.concat([
    Buffer.from('8BIMluni'), uint32(4 + unicode.length), uint32(name.length), unicode,
  ])
  // Empty mask and blending ranges precede the Pascal and Unicode layer names.
  const extra = Buffer.concat([
    Buffer.alloc(8), pascal, unicodeTag, ...(section === undefined ? [] : [sectionInfo(section)]),
  ])
  return Buffer.concat([record, uint32(extra.length), extra])
}

function splitChannels(rgba: Buffer, matte: boolean): Buffer[] {
  const size = rgba.length / 4
  const channels = CHANNELS.map(() => Buffer.allocUnsafe(size))
  for (let pixel = 0, offset = 0; pixel < size; pixel++, offset += 4) {
    const alpha = rgba[offset + 3]
    channels[3][pixel] = alpha
    if (matte && alpha > 0 && alpha < 255) {
      // The merged PSD image stores partially transparent colors against a white matte.
      const opacity = alpha / 255
      const white = 255 - alpha
      channels[0][pixel] = rgba[offset] * opacity + white
      channels[1][pixel] = rgba[offset + 1] * opacity + white
      channels[2][pixel] = rgba[offset + 2] * opacity + white
    } else {
      channels[0][pixel] = rgba[offset]
      channels[1][pixel] = rgba[offset + 1]
      channels[2][pixel] = rgba[offset + 2]
    }
  }
  return channels
}

function repeatLength(data: Buffer, offset: number, end: number): number {
  const limit = Math.min(end, offset + 128)
  let next = offset + 1
  while (next < limit && data[next] === data[offset]) next++
  return next - offset
}

function packRow(input: Buffer, start: number, end: number, output: Buffer, index: number): number {
  while (start < end) {
    let run = repeatLength(input, start, end)
    if (run >= 3) {
      output[index++] = 257 - run
      output[index++] = input[start]
      start += run
      continue
    }
    const begin = start
    const limit = Math.min(end, begin + 128)
    while (start < limit && run < 3) {
      start += Math.min(run, limit - start)
      if (start < limit) run = repeatLength(input, start, end)
    }
    output[index++] = start - begin - 1
    index += input.copy(output, index, begin, start)
  }
  return index
}

async function writeMergedBand(
  channels: ChannelFile[], lengths: Buffer, rgba: Buffer, width: number, height: number, top: number, rows: number
): Promise<void> {
  const planes = splitChannels(rgba, true)
  for (const c of CHANNELS) {
    const packed = Buffer.allocUnsafe(rows * (width + Math.ceil(width / 128)))
    let end = 0
    for (let row = 0; row < rows; row++) {
      const offset = row * width
      const next = packRow(planes[c], offset, offset + width, packed, end)
      lengths.writeUInt16BE(next - end, (c * height + top + row) * 2)
      end = next
    }
    await writeBytes(channels[c], packed.subarray(0, end))
  }
}

export async function writeLargePsd(
  layers: PsdLayer[], width: number, height: number, output: string, checkActive: () => void = () => {}
): Promise<void> {
  const work = await mkdtemp(join(dirname(output), '.map-maker-psd-'))
  const writers: ChannelFile[] = []
  const addChannel = (name: string, zip: boolean) => {
    const writer = openChannel(join(work, name), zip)
    writers.push(writer)
    return writer
  }
  try {
    const rasters: LayerFiles[] = []
    for (const [i, layer] of layers.entries()) {
      checkActive()
      const raster = join(work, `layer-${i}.tif`)
      // Tiled TIFF lets libvips read a band without materializing the entire PNG again.
      const info = await sharp(layer.png, { limitInputPixels: false }).ensureAlpha()
        .tiff({ compression: 'deflate', tile: true, tileWidth: 256, tileHeight: BAND_ROWS })
        .toFile(raster)
      if (info.width !== width || info.height !== height) {
        throw new Error(`Invalid dimensions for PSD layer "${layer.name}"`)
      }
      rasters.push({
        name: layer.name, raster, hasPixels: false,
        channels: CHANNELS.map((c) => addChannel(`layer-${i}-${c}.zip`, true)),
      })
    }

    const merged = CHANNELS.map((c) => addChannel(`merged-${c}.rle`, false))
    const mergedLengths = Buffer.alloc(height * 4 * 2)
    for (let top = 0; top < height; top += BAND_ROWS) {
      checkActive()
      const rows = Math.min(BAND_ROWS, height - top)
      const targets: OverlayOptions[] = []
      for (const layer of rasters) {
        const rgba = await sharp(layer.raster, { limitInputPixels: false })
          .extract({ left: 0, top, width, height: rows }).ensureAlpha().raw().toBuffer()
        const planes = splitChannels(rgba, false)
        if (planes[3].some((alpha) => alpha !== 0)) {
          layer.hasPixels = true
          targets.push({ input: rgba, raw: { width, height: rows, channels: 4 }, blend: 'over' })
        }
        await Promise.all(layer.channels.map((channel, c) => writeBytes(channel, planes[c])))
      }
      const base = sharp({ create: { width, height: rows, channels: 4, background: '#00000000' } })
      const rgba = await (targets.length ? base.composite(targets) : base).raw().toBuffer()
      await writeMergedBand(merged, mergedLengths, rgba, width, height, top, rows)
    }
    for (const writer of writers) writer.stream.end()
    await Promise.all(writers.map((writer) => writer.done))

    async function* contents() {
      // Photoshop stores the bottom layer first; a folder is its end marker, its layers, then its own record.
      const byLayer = new Map(layers.map((layer, i) => [layer, rasters[i]]))
      const ordered: (LayerFiles | { name: string; section: number })[] = []
      for (const run of groupLayerRuns(layers)) {
        if ('layer' in run) {
          ordered.push(byLayer.get(run.layer)!)
        } else {
          ordered.push({ name: '</Layer group>', section: BOUNDING_DIVIDER })
          for (const layer of run.layers) ordered.push(byLayer.get(layer)!)
          ordered.push({ name: run.folder, section: OPEN_FOLDER })
        }
      }
      const sizes = await Promise.all(ordered.map(async (entry) =>
        'section' in entry
          ? CHANNELS.map(() => 2)
          : Promise.all(entry.channels.map(async ({ path }) => entry.hasPixels ? 2 + (await stat(path)).size : 2))
      ))
      const records = ordered.map((entry, i) => 'section' in entry
        ? layerRecord(entry.name, 0, 0, sizes[i], entry.section)
        : layerRecord(entry.name, entry.hasPixels ? width : 0, entry.hasPixels ? height : 0, sizes[i])
      )
      let layerLength = 2 + records.reduce((sum, record) => sum + record.length, 0)
        + sizes.flat().reduce((sum, size) => sum + size, 0)
      const padding = layerLength % 2
      layerLength += padding
      const mergedSize = (await Promise.all(merged.map(({ path }) => stat(path))))
        .reduce((sum, file) => sum + file.size, 0)
      if (48 + layerLength + mergedLengths.length + mergedSize >= PSD_FILE_LIMIT) {
        throw new Error('Layered PSD exceeds the 2 GB file limit. Use PNG folder or a smaller export.')
      }
      yield fileHeader(width, height)
      yield uint32(layerLength + 8)
      yield uint32(layerLength)
      yield uint16((0x10000 - ordered.length) % 0x10000)
      yield* records
      for (const layer of ordered) {
        checkActive()
        if ('section' in layer) {
          for (const _ of CHANNELS) yield uint16(0)
          continue
        }
        for (const { path } of layer.channels) {
          yield uint16(layer.hasPixels ? ZIP_COMPRESSION : 0)
          if (layer.hasPixels) yield* createReadStream(path)
        }
      }
      yield Buffer.alloc(padding + 4)
      yield uint16(RLE_COMPRESSION)
      yield mergedLengths
      for (const { path } of merged) {
        checkActive()
        yield* createReadStream(path)
      }
    }
    const pending = join(work, 'export.psd')
    await pipeline(Readable.from(contents()), createWriteStream(pending))
    checkActive()
    await rename(pending, output)
  } finally {
    for (const writer of writers) writer.stream.destroy()
    await Promise.allSettled(writers.map((writer) => writer.done))
    // libvips' operation cache can hold open TIFF handles after the last band on Windows.
    const cacheItems = sharp.cache().items.max
    sharp.cache({ items: 0 })
    sharp.cache({ items: cacheItems })
    await rm(work, { recursive: true, force: true, maxRetries: 3 })
  }
}
