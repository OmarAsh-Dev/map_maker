import { useEffect, useLayoutEffect, useRef } from 'react'
import { Map as MaplibreMap, setWorkerUrl } from 'maplibre-gl'
import type { StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { createMapOptions } from '../lib/mapOptions'
import { styleForRendering } from '../lib/styleMap'
import { registerSpriteTint } from '../lib/spriteTint'
import { useMapStore } from '../stores/mapStore'

setWorkerUrl(maplibreWorkerUrl)

interface MapCanvasProps {
  styleUrl: string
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

export default function MapCanvas({ styleUrl, detailLevel, onMapReady }: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MaplibreMap | null>(null)
  const onMapReadyRef = useRef(onMapReady)
  onMapReadyRef.current = onMapReady
  const requestedDetailRef = useRef(detailLevel)
  const appliedDetailRef = useRef<number | null>(null)
  const appliedStyleRef = useRef<StyleSpecification | null>(null)
  const style = useMapStore((state) => state.style)

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const map = new MaplibreMap(createMapOptions(container, styleUrl))
    registerSpriteTint(map)
    mapRef.current = map
    map.on('load', () => {
      const level = requestedDetailRef.current
      setMapDetailLevel(map, 0, level)
      appliedDetailRef.current = level
      onMapReadyRef.current(map)
    })
    return () => {
      mapRef.current = null
      if (appliedDetailRef.current !== null) onMapReadyRef.current(null)
      appliedDetailRef.current = null
      map.remove()
    }
  }, [styleUrl])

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
    <div className="h-full w-full overflow-hidden">
      <div ref={containerRef} className="h-full w-full origin-top-left" />
    </div>
  )
}
