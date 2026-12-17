export interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  close?: () => void
}

export interface ShrinkCanvas {
  draw: (source: CanvasImageSource, width: number, height: number) => void
  toDataUrl: (mime: string, quality?: number) => string
}

export interface ShrinkImageDeps {
  decode?: (dataUrl: string, mime: string) => Promise<DecodedImage>
  createCanvas?: (width: number, height: number) => ShrinkCanvas
}

const READ_ERROR = 'This image could not be read.'

function defaultDecode(dataUrl: string): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      })
    }
    img.onerror = () => reject(new Error(READ_ERROR))
    img.src = dataUrl
  })
}

function defaultCreateCanvas(width: number, height: number): ShrinkCanvas {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(READ_ERROR)
  return {
    draw(source, w, h) {
      ctx.drawImage(source, 0, 0, w, h)
    },
    toDataUrl(mime, quality) {
      return quality === undefined ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality)
    },
  }
}

/**
 * Resizes a chosen image file so its long side is at most `maxPx` (never upscaling
 * raster images; rasterizing SVGs at a long side of `maxPx`) and returns a data URL.
 * PNG, WebP and SVG encode as PNG to keep transparency; JPEG encodes as JPEG at 0.9.
 */
export async function shrinkImage(
  file: { mime: string; base64: string },
  maxPx = 1024,
  deps: ShrinkImageDeps = {},
): Promise<string> {
  const decode = deps.decode ?? defaultDecode
  const createCanvas = deps.createCanvas ?? defaultCreateCanvas
  const isSvg = file.mime === 'image/svg+xml'
  const dataUrl = `data:${file.mime};base64,${file.base64}`

  let decoded: DecodedImage
  try {
    decoded = await decode(dataUrl, file.mime)
  } catch {
    throw new Error(READ_ERROR)
  }

  try {
    let outW: number
    let outH: number
    if (isSvg) {
      if (decoded.width > 0 && decoded.height > 0) {
        const scale = maxPx / Math.max(decoded.width, decoded.height)
        outW = Math.max(1, Math.round(decoded.width * scale))
        outH = Math.max(1, Math.round(decoded.height * scale))
      } else {
        outW = maxPx
        outH = maxPx
      }
    } else {
      if (decoded.width <= 0 || decoded.height <= 0) throw new Error(READ_ERROR)
      const scale = Math.min(1, maxPx / Math.max(decoded.width, decoded.height))
      outW = Math.max(1, Math.round(decoded.width * scale))
      outH = Math.max(1, Math.round(decoded.height * scale))
    }

    const canvas = createCanvas(outW, outH)
    canvas.draw(decoded.source, outW, outH)
    const outMime = file.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const quality = outMime === 'image/jpeg' ? 0.9 : undefined
    return canvas.toDataUrl(outMime, quality)
  } catch {
    throw new Error(READ_ERROR)
  } finally {
    decoded.close?.()
  }
}
