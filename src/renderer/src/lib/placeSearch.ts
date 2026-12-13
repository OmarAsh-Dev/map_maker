// Place search through Photon (komoot's free OSM geocoder): no key, built for search-as-you-type.

export const PHOTON_URL = 'https://photon.komoot.io/api/'
const DEFAULT_LIMIT = 6

export interface PlaceResult {
  id: string
  name: string
  /** City, state and country, without repeats of the name. */
  detail: string
  /** [lng, lat] */
  center: [number, number]
  /** Photon order: [west, north, east, south] */
  extent: [number, number, number, number] | null
  type: string
}

export type CameraTarget =
  | { kind: 'bounds'; bounds: [[number, number], [number, number]] }
  | { kind: 'center'; center: [number, number]; zoom: number }

const ZOOM_BY_TYPE: Record<string, number> = {
  house: 17,
  street: 16,
  locality: 14,
  district: 14,
  city: 12,
  county: 9,
  state: 7,
  country: 5,
}
const DEFAULT_ZOOM = 13

/** No `lang` parameter: Photon then returns local names, which suits non-Latin queries. */
export function buildPhotonUrl(query: string, limit = DEFAULT_LIMIT): string {
  const params = new URLSearchParams({ q: query, limit: String(limit) })
  return `${PHOTON_URL}?${params.toString()}`
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const asString = (value: unknown): string => (typeof value === 'string' ? value : '')

export function parsePhotonResponse(json: unknown): PlaceResult[] {
  const features = (json as { features?: unknown } | null)?.features
  if (!Array.isArray(features)) return []
  const results: PlaceResult[] = []
  for (const feature of features) {
    const coordinates = feature?.geometry?.coordinates
    if (!Array.isArray(coordinates) || !isNumber(coordinates[0]) || !isNumber(coordinates[1])) continue
    const props = (feature.properties ?? {}) as Record<string, unknown>
    const name = asString(props.name) || asString(props.street) || asString(props.city)
    if (!name) continue
    const detailParts: string[] = []
    for (const part of [props.city, props.state, props.country].map(asString)) {
      if (part && part !== name && !detailParts.includes(part)) detailParts.push(part)
    }
    const extent = Array.isArray(props.extent) && props.extent.length === 4 && props.extent.every(isNumber)
      ? (props.extent as [number, number, number, number])
      : null
    results.push({
      id: `${asString(props.osm_type)}${props.osm_id ?? results.length}`,
      name,
      detail: detailParts.join(', '),
      center: [coordinates[0], coordinates[1]],
      extent,
      type: asString(props.type),
    })
  }
  return results
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceResult[]> {
  const response = await fetch(buildPhotonUrl(query), { signal })
  if (!response.ok) throw new Error(`Place search failed (HTTP ${response.status})`)
  return parsePhotonResponse(await response.json())
}

export function cameraTargetFor(place: PlaceResult): CameraTarget {
  if (place.extent) {
    const [west, north, east, south] = place.extent
    if (east !== west && north !== south) {
      return { kind: 'bounds', bounds: [[west, south], [east, north]] }
    }
  }
  return { kind: 'center', center: place.center, zoom: ZOOM_BY_TYPE[place.type] ?? DEFAULT_ZOOM }
}
