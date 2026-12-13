import { afterEach, describe, expect, it, vi } from 'vitest'
import { PHOTON_URL, buildPhotonUrl, cameraTargetFor, parsePhotonResponse, searchPlaces } from './placeSearch'
import type { PlaceResult } from './placeSearch'

const CAIRO_FEATURE = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [31.2357, 30.0444] },
  properties: {
    osm_type: 'R', osm_id: 5466227, name: 'Cairo', state: 'Cairo', country: 'Egypt', type: 'city',
    extent: [31.1, 30.2, 31.4, 29.9],
  },
}

const CAIRO: PlaceResult = {
  id: 'R5466227', name: 'Cairo', detail: 'Egypt', center: [31.2357, 30.0444],
  extent: [31.1, 30.2, 31.4, 29.9], type: 'city',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('buildPhotonUrl', () => {
  it('encodes the query', () => {
    const url = buildPhotonUrl('القاهرة')
    expect(url.startsWith(PHOTON_URL)).toBe(true)
    const params = new URL(url).searchParams
    expect(params.get('q')).toBe('القاهرة')
    expect(params.get('limit')).toBe('6')
    expect(params.has('lang')).toBe(false)
  })
})

describe('parsePhotonResponse', () => {
  it('maps features', () => {
    expect(parsePhotonResponse({ type: 'FeatureCollection', features: [CAIRO_FEATURE] })).toEqual([CAIRO])
  })

  it('ignores malformed input', () => {
    expect(parsePhotonResponse(null)).toEqual([])
    expect(parsePhotonResponse({})).toEqual([])
    const noCoordinates = { ...CAIRO_FEATURE, geometry: { type: 'Point' } }
    expect(parsePhotonResponse({ features: [noCoordinates, CAIRO_FEATURE] })).toEqual([CAIRO])
  })
})

describe('cameraTargetFor', () => {
  it('uses the extent as bounds', () => {
    expect(cameraTargetFor(CAIRO)).toEqual({ kind: 'bounds', bounds: [[31.1, 29.9], [31.4, 30.2]] })
  })

  it('falls back to type zoom', () => {
    const street = { ...CAIRO, type: 'street', extent: null }
    expect(cameraTargetFor(street)).toEqual({ kind: 'center', center: CAIRO.center, zoom: 16 })
    expect(cameraTargetFor({ ...street, type: 'something' })).toMatchObject({ zoom: 13 })
    const flat: PlaceResult = { ...CAIRO, extent: [31.2, 30.1, 31.2, 30.0] }
    expect(cameraTargetFor(flat)).toEqual({ kind: 'center', center: CAIRO.center, zoom: 12 })
  })
})

describe('searchPlaces', () => {
  it('rejects on HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })))
    await expect(searchPlaces('Cairo')).rejects.toThrow()
  })

  it('returns parsed results', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ features: [CAIRO_FEATURE] }) }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    await expect(searchPlaces('Cairo', controller.signal)).resolves.toEqual([CAIRO])
    expect(fetchMock).toHaveBeenCalledWith(buildPhotonUrl('Cairo'), { signal: controller.signal })
  })
})
