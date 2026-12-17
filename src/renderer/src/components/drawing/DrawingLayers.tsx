import { useEffect, useRef } from 'react'
import { replaceCurvedText, syncDrawings } from '../../lib/drawings/syncDrawings'
import type { Drawing } from '../../lib/drawings/model'
import { prepareMarkerImages } from '../../lib/markers/images'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'

function hasVisibleDesignedMarkers(drawings: Drawing[]): boolean {
  return drawings.some((d) => !d.hidden && d.kind === 'pin' && d.style.marker !== null)
}

/** Keeps the live map's drawing layers in step with the drawing store. Renders nothing. */
export default function DrawingLayers({ sizeScale }: { sizeScale: number }) {
  const map = useExportStore((state) => state.mapInstance)
  const drawings = useDrawingStore((state) => state.drawings)
  const prepareSeq = useRef(0)

  const syncWithMarkers = (target: NonNullable<typeof map>, list: Drawing[]) => {
    // Ruling R4: sync immediately for all ready drawings, then prepare gallery markers alongside and resync.
    syncDrawings(target, list, sizeScale)
    const seq = ++prepareSeq.current
    if (!hasVisibleDesignedMarkers(list)) return
    const pixelRatio = target.getPixelRatio?.() ?? 1
    void prepareMarkerImages(list, sizeScale, pixelRatio)
      .then(() => {
        if (prepareSeq.current !== seq) return
        syncDrawings(target, useDrawingStore.getState().drawings, sizeScale)
      })
      .catch((error) => {
        console.warn('Failed to prepare marker images:', error)
      })
  }

  useEffect(() => {
    if (!map) return
    syncWithMarkers(map, drawings)
    return () => {
      prepareSeq.current++
    }
  }, [map, drawings, sizeScale])

  useEffect(() => {
    if (!map) return
    // A style swap (basemap, preset, category edit) drops runtime layers; put them back.
    const resync = () => syncWithMarkers(map, useDrawingStore.getState().drawings)
    // Curved text keeps its pixel size while the map zooms, so its letters are placed again,
    // at most once a frame and without touching other drawings.
    let frame = 0
    const rezoom = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        replaceCurvedText(map, useDrawingStore.getState().drawings, sizeScale)
      })
    }
    map.on('styledata', resync)
    map.on('zoom', rezoom)
    return () => {
      prepareSeq.current++
      map.off('styledata', resync)
      map.off('zoom', rezoom)
      cancelAnimationFrame(frame)
    }
  }, [map, sizeScale])

  return null
}
