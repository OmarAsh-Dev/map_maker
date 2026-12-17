import { useEffect } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { isTypingTarget } from '../../lib/drawings/keys'

let spaceHeld = false

/** True while Space is held to pan: a left press on the map then belongs to the pan, not the tool. */
export function isSpacePanning(): boolean {
  return spaceHeld
}

function isSpace(event: KeyboardEvent): boolean {
  return event.code === 'Space' || event.key === ' '
}

/**
 * The only owner of `map.dragPan` and `map.boxZoom`. While `active` (crop mode off) a left-drag never
 * pans the map: a middle-button drag does, and so does a left-drag while Space is held. Shift+drag
 * never zooms to a box (it adds to selection boxes and makes squares). Right-drag rotation is left to MapLibre. `detailScale` turns screen pixels into map pixels (the map container is enlarged
 * by it and scaled back down).
 */
export function usePanControls(map: MaplibreMap | null, active: boolean, detailScale = 1): void {
  useEffect(() => {
    if (!map || !active) return
    const container = map.getContainer()
    let last: { x: number; y: number } | null = null
    map.dragPan.disable()
    map.boxZoom.disable()

    function onMouseDown(event: MouseEvent) {
      if (event.button !== 1) return
      // Stops the browser's middle-click autoscroll.
      event.preventDefault()
      last = { x: event.clientX, y: event.clientY }
    }
    function onMouseMove(event: MouseEvent) {
      if (!last) return
      const dx = (event.clientX - last.x) * detailScale
      const dy = (event.clientY - last.y) * detailScale
      last = { x: event.clientX, y: event.clientY }
      if (dx || dy) map!.panBy([-dx, -dy], { animate: false })
    }
    // A release anywhere, even off the map, ends a middle-drag.
    function onMouseUp() {
      last = null
    }
    function releaseSpace() {
      if (!spaceHeld) return
      spaceHeld = false
      map!.dragPan.disable()
    }
    // Space belongs to the pan: preventing its default keeps a focused button from being pressed
    // (browsers press it when Space is released) and a focused checkbox from toggling.
    function onKeyDown(event: KeyboardEvent) {
      if (!isSpace(event) || isTypingTarget(event.target)) return
      event.preventDefault()
      if (spaceHeld) return
      spaceHeld = true
      map!.dragPan.enable()
    }
    function onKeyUp(event: KeyboardEvent) {
      if (!isSpace(event)) return
      if (spaceHeld && !isTypingTarget(event.target)) event.preventDefault()
      releaseSpace()
    }
    // Space released while the window is in the background never reports a keyup.
    function onBlur() {
      last = null
      releaseSpace()
    }

    container.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      container.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      spaceHeld = false
      // Crop mode (and MapLibre's default) pans with a left-drag and box-zooms with Shift+drag.
      map.dragPan.enable()
      map.boxZoom.enable()
    }
  }, [map, active, detailScale])
}
