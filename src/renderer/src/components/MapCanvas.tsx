import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Map as MaplibreMap, setWorkerUrl } from 'maplibre-gl'
import type { JumpToOptions, StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { createMapOptions } from '../lib/mapOptions'
import { POSITRON_STYLE_URL, SATELLITE_BASEMAPS } from '../lib/mapSettings'
import { createSatelliteStyle, satelliteExportAttribution } from '../lib/satelliteBasemaps'
import { styleForRendering } from '../lib/styleMap'
import { registerSpriteTint } from '../lib/spriteTint'
import { registerDrawingImages } from '../lib/drawings/images'
import { useMapStore } from '../stores/mapStore'

setWorkerUrl(maplibreWorkerUrl)

interface MapCanvasProps {
  styleUrl: string
  /** Changes when the same basemap is picked again, so it reloads over a preset. */
  styleRevision?: number
  detailLevel: number
  onMapReady: (map: MaplibreMap | null) => void
}

function setMapDetailLevel(map: MaplibreMap, previous: number, level: number): void {
  if (previous === level) return
  map.stop()
  const center = map.getCenter()
  const zoomDelta = level - previous
  const zoom = map.getZoom() + zoomDelta
  const scale = 2 ** level

  // Each zoom level doubles the world size. Enlarge the logical viewport to
  // match, then scale it down to keep the same framing and backing resolution.
  const { style } = map.getContainer()
  style.width = `${scale * 100}%`
  style.height = `${scale * 100}%`
  style.transform = level === 0 ? '' : `scale(${1 / scale})`

  map.setMaxZoom(map.getMaxZoom() + zoomDelta)
  map.setMinZoom(map.getMinZoom() + zoomDelta)
  map.setPixelRatio(window.devicePixelRatio / scale)
  map.jumpTo({ center, zoom })
}

export default function MapCanvas({ styleUrl, styleRevision = 0, detailLevel, onMapReady }: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MaplibreMap | null>(null)
  const onMapReadyRef = useRef(onMapReady)
  onMapReadyRef.current = onMapReady
  const requestedDetailRef = useRef(detailLevel)
  const appliedDetailRef = useRef<number | null>(null)
  const appliedStyleRef = useRef<StyleSpecification | null>(null)
  const cameraRef = useRef<JumpToOptions | null>(null)
  const style = useMapStore((state) => state.style)
  const [overlayError, setOverlayError] = useState(false)
  const [retry, setRetry] = useState(0)
  const satelliteCredit = satelliteExportAttribution(style)

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const controller = new AbortController()
    setOverlayError(false)
    function mount(initialStyle: string | StyleSpecification) {
      if (!container || controller.signal.aborted) return
      const activeStyle = useMapStore.getState().style
      const map = new MaplibreMap(createMapOptions(container, activeStyle ? styleForRendering(activeStyle) : initialStyle))
      const camera = cameraRef.current
      if (camera) map.jumpTo(camera)
      registerSpriteTint(map)
      registerDrawingImages(map)
      mapRef.current = map
      appliedStyleRef.current = activeStyle
      map.on('load', () => {
        const level = requestedDetailRef.current
        setMapDetailLevel(map, 0, level)
        appliedDetailRef.current = level
        onMapReadyRef.current(map)
      })
    }
    const activeStyle = useMapStore.getState().style
    const satellite = SATELLITE_BASEMAPS.find(({ url }) => url === styleUrl)
    if (activeStyle) {
      mount(activeStyle)
    } else if (satellite?.withLabels) {
      void fetch(POSITRON_STYLE_URL, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error('OpenFreeMap style request failed.')
          return response.json() as Promise<StyleSpecification>
        })
        .then((overlay) => mount(createSatelliteStyle(overlay, satellite.provider)))
        .catch(() => {
          if (!controller.signal.aborted) setOverlayError(true)
        })
    } else {
      mount(satellite ? createSatelliteStyle(undefined, satellite.provider) : styleUrl)
    }
    return () => {
      controller.abort()
      const map = mapRef.current
      mapRef.current = null
      const appliedDetail = appliedDetailRef.current
      if (map && (appliedDetail !== null || cameraRef.current)) {
        // The next map reapplies preview detail after loading. Save the base zoom.
        cameraRef.current = {
          center: map.getCenter(),
          zoom: map.getZoom() - (appliedDetail ?? 0),
          bearing: map.getBearing(),
          pitch: map.getPitch(),
          roll: map.getRoll(),
          padding: map.getPadding(),
        }
      }
      if (appliedDetail !== null) onMapReadyRef.current(null)
      appliedDetailRef.current = null
      map?.remove()
    }
  }, [styleUrl, styleRevision, retry])

  useLayoutEffect(() => {
    requestedDetailRef.current = detailLevel
    const map = mapRef.current
    const previous = appliedDetailRef.current
    if (map && previous !== null) {
      setMapDetailLevel(map, previous, detailLevel)
      appliedDetailRef.current = detailLevel
    }
  }, [detailLevel])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !style || appliedStyleRef.current === style) {
      return
    }
    appliedStyleRef.current = style
    map.setStyle(styleForRendering(style))
  }, [style])

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div key={`${styleUrl}#${styleRevision}`} ref={containerRef} className="h-full w-full origin-top-left" />
      {overlayError && (
        <div role="alert" className="absolute inset-x-4 top-20 mx-auto w-fit max-w-[90%] rounded bg-ui-surface p-3 text-sm shadow">
          Could not load the OpenFreeMap overlays.
          <button type="button" className="ml-2 underline" onClick={() => setRetry((attempt) => attempt + 1)}>Retry</button>
        </div>
      )}
      {satelliteCredit && (
        <div className="pointer-events-none absolute bottom-0 right-0 max-w-full whitespace-pre-line bg-ui-surface/90 px-2 py-1 text-right text-xs leading-tight text-ui-ink">
          {satelliteCredit}
        </div>
      )}
    </div>
  )
}
