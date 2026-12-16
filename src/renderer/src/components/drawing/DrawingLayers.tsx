import { useEffect } from 'react'
import { syncDrawings } from '../../lib/drawings/syncDrawings'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'

/** Keeps the live map's drawing layers in step with the drawing store. Renders nothing. */
export default function DrawingLayers({ sizeScale }: { sizeScale: number }) {
  const map = useExportStore((state) => state.mapInstance)
  const drawings = useDrawingStore((state) => state.drawings)

  useEffect(() => {
    if (map) syncDrawings(map, drawings, sizeScale)
  }, [map, drawings, sizeScale])

  useEffect(() => {
    if (!map) return
    // A style swap (basemap, preset, category edit) drops runtime layers; put them back.
    const resync = () => syncDrawings(map, useDrawingStore.getState().drawings, sizeScale)
    // Curved text keeps its pixel size while the map zooms, so its letters are placed again.
    const rezoom = () => {
      if (useDrawingStore.getState().drawings.some((drawing) => drawing.kind === 'curvedText' && !drawing.hidden)) resync()
    }
    map.on('styledata', resync)
    map.on('zoom', rezoom)
    return () => {
      map.off('styledata', resync)
      map.off('zoom', rezoom)
    }
  }, [map, sizeScale])

  return null
}
