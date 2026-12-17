import { useState } from 'react'
import type { MapArea } from '../../../main/mapArea'
import { effectiveCropZoom, effectiveLongEdge, useExportStore } from '../stores/exportStore'
import { useMapStore } from '../stores/mapStore'
import { useDrawingStore } from '../stores/drawingStore'

interface MapAreaControlsProps {
  detailLevel: number
  exportZoomOffset: number
  onOpen(area: MapArea): void
}

const buttonClass = 'h-7 rounded border border-ui-edge px-2 text-xs font-medium text-ui-ink hover:bg-ui-hover disabled:opacity-40'

export default function MapAreaControls({ detailLevel, exportZoomOffset, onOpen }: MapAreaControlsProps) {
  const hasStyle = useMapStore((state) => state.style !== null)
  const hasCrop = useExportStore((state) => state.cropBounds !== null)
  const exporting = useExportStore((state) => state.exporting)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const disabled = exporting || busy

  async function run(action: () => Promise<string | undefined>) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      setMessage(await action() ?? '')
    } catch (failure) {
      setError(failure instanceof Error
        ? failure.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
        : 'Could not complete the map area action.')
    } finally {
      setBusy(false)
    }
  }

  function save() {
    const { style, basemapUrl } = useMapStore.getState()
    const state = useExportStore.getState()
    if (!style || !state.cropBounds) return
    const area: MapArea = {
      kind: 'map-maker-area',
      version: 2,
      bounds: state.cropBounds,
      style,
      basemapUrl,
      detailLevel,
      aspectRatio: state.aspectRatio,
      longEdgePx: effectiveLongEdge(state),
      referenceZoom: effectiveCropZoom(state, exportZoomOffset),
      drawings: useDrawingStore.getState().drawings,
    }
    const revision = useDrawingStore.getState().revision
    void run(async () => {
      if (await window.api.saveMapArea(area)) {
        useDrawingStore.getState().markSaved(revision)
        return 'Map area saved.'
      }
    })
  }

  function open() {
    void run(async () => {
      const area = await window.api.openMapArea()
      if (area) {
        const drawings = useDrawingStore.getState()
        if (drawings.isDirty() && drawings.drawings.length > 0 && !window.confirm('Replace your current drawings?')) return
        onOpen(area)
        return 'Map area opened.'
      }
    })
  }

  return (
    <section aria-label="Map area files" className="border-b border-ui-line px-3 py-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={disabled || !window.api?.openMapArea} onClick={open}>
          Open Map Area
        </button>
        <button type="button" className={buttonClass} disabled={disabled || !hasCrop || !hasStyle || !window.api?.saveMapArea} onClick={save}>
          Save Map Area
        </button>
      </div>
      <p role="status" className={message ? 'mt-2 break-words text-xs text-ui-muted' : 'sr-only'}>{message}</p>
      <p role="alert" className={error ? 'mt-2 break-words text-xs text-ui-danger-ink' : 'sr-only'}>{error}</p>
    </section>
  )
}
