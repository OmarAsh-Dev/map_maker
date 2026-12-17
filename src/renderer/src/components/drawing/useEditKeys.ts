import { useEffect } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { cloneDrawings } from '../../lib/drawings/duplicate'
import { isTypingTarget } from '../../lib/drawings/keys'
import { boxUnion, drawingBox, toMapPx, translateByPx } from '../../lib/drawings/mapSpace'
import type { Drawing } from '../../lib/drawings/model'
import { useDrawingStore } from '../../stores/drawingStore'

/** Duplicate and paste offset, in screen pixels (times detailScale for map pixels). */
export const COPY_OFFSET_PX = 16
const NUDGE_PX = 1
const NUDGE_SHIFT_PX = 10

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

/**
 * Delete, undo/redo, nudge, duplicate, copy and paste for the selected drawings. Offsets are screen px:
 * detailScale (2 ** preview detail level) turns them into map px, whatever the view's bearing.
 */
export function useEditKeys(map: MaplibreMap | null, detailScale = 1): void {
  const hasSelection = useDrawingStore((state) => state.selectedIds.length > 0)

  // While drawings are selected the arrows nudge them: MapLibre's keyboard handler (on the focused
  // canvas, which ignores defaultPrevented) would also pan the map, and Shift+arrow rotate it.
  useEffect(() => {
    const keyboard = map?.keyboard
    if (!keyboard || !hasSelection || !keyboard.isEnabled()) return
    keyboard.disable()
    return () => keyboard.enable()
  }, [map, hasSelection])

  useEffect(() => {
    // The last map mousemove point (map pixels), or null once the mouse has left the map.
    let mouse: { x: number; y: number } | null = null
    // The last nudge, so repeats of the same key on the same selection merge into one undo step.
    let lastNudge: { key: string; revision: number; selection: string } | null = null

    function onMouseMove(event: { point: { x: number; y: number } }) {
      mouse = { x: event.point.x, y: event.point.y }
    }
    function onMouseOut() { mouse = null }

    function selectedDrawings(): Drawing[] {
      const { drawings, selectedIds } = useDrawingStore.getState()
      return drawings.filter((d) => selectedIds.includes(d.id))
    }

    function nudge(key: string, dx: number, dy: number) {
      const store = useDrawingStore.getState()
      const selected = selectedDrawings()
      if (!map || !selected.length) return
      const zoom = map.getZoom()
      const selection = store.selectedIds.join()
      const repeat = lastNudge && lastNudge.key === key && lastNudge.revision === store.revision && lastNudge.selection === selection
      if (!repeat) store.checkpoint()
      store.updateMany(selected.map((d) => translateByPx(d, dx * detailScale, dy * detailScale, zoom)), { transient: true })
      lastNudge = { key, revision: useDrawingStore.getState().revision, selection }
    }

    function paste() {
      const store = useDrawingStore.getState()
      if (!map || !store.clipboard.length) return
      const zoom = map.getZoom()
      let dx = COPY_OFFSET_PX * detailScale
      let dy = COPY_OFFSET_PX * detailScale
      if (mouse) {
        const box = boxUnion(store.clipboard.map((d) => drawingBox(d, zoom)))
        const lngLat = map.unproject([mouse.x, mouse.y])
        const target = toMapPx([lngLat.lng, lngLat.lat], zoom)
        dx = target.x - (box.x + box.width / 2)
        dy = target.y - (box.y + box.height / 2)
      }
      store.addMany(cloneDrawings(store.clipboard, store.drawings, (d) => translateByPx(d, dx, dy, zoom)))
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      const store = useDrawingStore.getState()
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault()
          store.undo()
        } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
          event.preventDefault()
          store.redo()
        } else if (key === 'd' && map) {
          event.preventDefault()
          const selected = selectedDrawings()
          const zoom = map.getZoom()
          const offset = COPY_OFFSET_PX * detailScale
          store.addMany(cloneDrawings(selected, store.drawings, (d) => translateByPx(d, offset, offset, zoom)))
        } else if (key === 'c') {
          if (store.selectedIds.length) {
            event.preventDefault()
            store.copy()
          }
        } else if (key === 'v') {
          event.preventDefault()
          paste()
        }
        return
      }
      const deleteKey = event.key === 'Delete' || (event.key === 'Backspace' && store.tool === 'select')
      if (deleteKey && store.selectedIds.length) {
        event.preventDefault()
        store.removeMany(store.selectedIds)
        return
      }
      const arrow = ARROWS[event.key]
      if (arrow && store.selectedIds.length) {
        event.preventDefault()
        const step = event.shiftKey ? NUDGE_SHIFT_PX : NUDGE_PX
        nudge(event.key, arrow[0] * step, arrow[1] * step)
      }
    }

    const container = map?.getContainer()
    map?.on('mousemove', onMouseMove as never)
    map?.on('mouseout', onMouseOut as never)
    const onContainerOut = (event: MouseEvent) => {
      if (!container?.contains(event.relatedTarget as Node | null)) mouse = null
    }
    container?.addEventListener('mouseout', onContainerOut)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      map?.off('mousemove', onMouseMove as never)
      map?.off('mouseout', onMouseOut as never)
      container?.removeEventListener('mouseout', onContainerOut)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [map, detailScale])
}
