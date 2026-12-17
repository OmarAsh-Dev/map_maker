import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMapArea, readMapAreaFile, serializeMapArea, writeMapAreaFile } from './mapArea'
import { pinDrawing, textDrawing } from '../renderer/src/lib/drawings/testFactories'

const AREA = {
  kind: 'map-maker-area',
  version: 2,
  basemapUrl: 'https://tiles.openfreemap.org/styles/liberty',
  detailLevel: 2,
  bounds: { west: 31.20123456789, south: 30.011, east: 31.278, north: 30.05 },
  referenceZoom: 14.25,
  aspectRatio: '16:9',
  longEdgePx: 3840,
  style: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] },
}

describe('Map Maker area files', () => {
  it('opens an older area without drawings', () => {
    expect(parseMapArea(JSON.stringify(AREA)).drawings).toBeUndefined()
  })

  it('opens a file saved before labels with defaults filled in', () => {
    const { uppercase: _u, letterSpacing: _l, rotation: _r, shadow: _s, background: _b, backgroundColor: _c, ...old } = textDrawing({ id: 't' }).style
    const area = parseMapArea(JSON.stringify({ ...AREA, drawings: [{ ...textDrawing({ id: 't' }), style: old }] }))
    expect(area.drawings![0].style).toMatchObject({ uppercase: false, background: 'none' })
  })

  it('round-trips drawings', () => {
    const area = { ...AREA, drawings: [pinDrawing({ id: 'p' })] }
    expect(parseMapArea(serializeMapArea(area)).drawings).toEqual(area.drawings)
  })

  it('writes version 2 and opens versions 1 and 2', () => {
    expect(JSON.parse(serializeMapArea(AREA)).version).toBe(2)
    expect(JSON.parse(serializeMapArea({ ...AREA, version: 1 })).version).toBe(2)
    expect(parseMapArea(JSON.stringify({ ...AREA, version: 1 })).bounds).toEqual(AREA.bounds)
    expect(() => parseMapArea(JSON.stringify({ ...AREA, version: 3 }))).toThrow('This map area file version is unsupported.')
  })

  it('rejects a malformed drawing', () => {
    expect(() => parseMapArea(JSON.stringify({ ...AREA, drawings: [{ kind: 'pin' }] }))).toThrow('Invalid drawing data.')
  })

  it('round-trips the crop and the complete style without changing the bounds', () => {
    expect(parseMapArea(`\uFEFF${serializeMapArea(AREA)}`)).toEqual(AREA)
  })

  it('reopens one portable file and can replace a previously saved area', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'map-maker-area-'))
    try {
      const path = join(directory, 'Nile at dusk.mapmaker.json')
      await writeMapAreaFile(path, serializeMapArea(AREA))
      expect(await readMapAreaFile(path)).toEqual(AREA)
      const updated = { ...AREA, longEdgePx: 1920 }
      await writeMapAreaFile(path, serializeMapArea(updated))
      expect(await readMapAreaFile(path)).toEqual(updated)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each([
    [{ version: 3 }, /version/],
    [{ bounds: { ...AREA.bounds, east: AREA.bounds.west } }, /bounds/],
    [{ basemapUrl: 'https://example.com' }, /basemap/],
    [{ detailLevel: 5 }, /detail/],
    [{ referenceZoom: Infinity }, /zoom/],
    [{ longEdgePx: 16385 }, /size/],
    [{ style: { ...AREA.style, layers: [null] } }, /layer/],
  ])('rejects invalid area data %j', (patch, error) => {
    expect(() => serializeMapArea({ ...AREA, ...patch })).toThrow(error)
  })

  it.each([
    ['satellite', 'esri-satellite'],
    ['satellite-labels', 'esri-satellite-labels'],
  ])('opens an area saved with the retired %s basemap on its Esri replacement', (saved, replacement) => {
    const area = parseMapArea(JSON.stringify({ ...AREA, basemapUrl: saved }))
    expect(area).toEqual({ ...AREA, basemapUrl: replacement })
  })

  it('distinguishes the existing style preset format from an area file', () => {
    expect(() => parseMapArea(JSON.stringify(AREA.style))).toThrow(/style preset/)
  })

  it('allows a 40 MB area and refuses a 65 MB area with the 64 MB message', () => {
    const bigPhoto = `data:image/png;base64,${'A'.repeat(40 * 1024 * 1024)}`
    const area40 = {
      ...AREA,
      drawings: [
        pinDrawing({
          id: 'p40',
          style: {
            ...pinDrawing().style,
            marker: {
              design: 'photoCircle' as const,
              photo: { src: bigPhoto, zoom: 1, x: 0, y: 0 },
              ringColor: '#ffffff',
              ringWidth: 4,
              shadow: { on: true, color: '#00000066', blur: 6, offsetY: 2 },
              labelSide: 'below' as const,
              text: { font: 'Segoe UI' as const, weight: 'bold' as const, size: 14, color: '#0f172a', uppercase: false, letterSpacing: 0 },
            },
          },
        }),
      ],
    }
    const serialized = serializeMapArea(area40)
    expect(Buffer.byteLength(serialized, 'utf8')).toBeGreaterThan(40 * 1024 * 1024)

    const tooBig = `{"kind":"map-maker-area","pad":"${'A'.repeat(65 * 1024 * 1024)}"}`
    expect(() => parseMapArea(tooBig)).toThrow('Choose a map area file no larger than 64 MB.')
  })
})
