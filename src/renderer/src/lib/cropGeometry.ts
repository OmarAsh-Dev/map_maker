// Crop rectangle math for drawing, moving and resizing, with Photoshop-style modifiers:
// Alt grows from the center, Shift keeps a square or the locked aspect ratio.

export interface Point {
  x: number
  y: number
}

export interface ScreenRect {
  x: number
  y: number
  width: number
  height: number
}

export type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export type DragState =
  | { mode: 'draw'; start: Point }
  | { mode: 'move'; start: Point; initialRect: ScreenRect }
  | { mode: 'resize'; dir: HandleDir; initialRect: ScreenRect }

/** lockedRatio is width / height, or null when the ratio is free. */
export interface DragModifiers {
  alt: boolean
  shift: boolean
  lockedRatio: number | null
}

export const NO_MODIFIERS: DragModifiers = { alt: false, shift: false, lockedRatio: null }

type DrawState = Extract<DragState, { mode: 'draw' }>

function usableRatio(ratio: number | null | undefined): number {
  return ratio !== null && ratio !== undefined && Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

/** Grow the smaller side until width / height equals ratio. */
function fitRatio(width: number, height: number, ratio: number): { width: number; height: number } {
  if (width === 0 && height === 0) return { width, height }
  if (height === 0 || width / height > ratio) return { width, height: width / ratio }
  return { width: height * ratio, height }
}

/** A rectangle of the given size anchored at a point, extending in the direction of `toward`. */
function anchored(anchor: Point, toward: Point, width: number, height: number): ScreenRect {
  return {
    x: toward.x < anchor.x ? anchor.x - width : anchor.x,
    y: toward.y < anchor.y ? anchor.y - height : anchor.y,
    width,
    height,
  }
}

function centered(center: Point, width: number, height: number): ScreenRect {
  return { x: center.x - width / 2, y: center.y - height / 2, width, height }
}

function drawRect(start: Point, point: Point, mods: DragModifiers): ScreenRect {
  let width = Math.abs(point.x - start.x)
  let height = Math.abs(point.y - start.y)
  if (mods.shift) ({ width, height } = fitRatio(width, height, usableRatio(mods.lockedRatio)))
  if (mods.alt) return centered(start, width * 2, height * 2)
  return anchored(start, point, width, height)
}

function resizeRect(dir: HandleDir, initial: ScreenRect, point: Point, mods: DragModifiers): ScreenRect {
  const center = { x: initial.x + initial.width / 2, y: initial.y + initial.height / 2 }
  const horizontal = dir.includes('e') || dir.includes('w')
  const vertical = dir.includes('n') || dir.includes('s')
  let left = initial.x
  let right = initial.x + initial.width
  let top = initial.y
  let bottom = initial.y + initial.height

  if (horizontal) {
    if (mods.alt) {
      const half = Math.abs(point.x - center.x)
      left = center.x - half
      right = center.x + half
    } else if (dir.includes('w')) {
      left = point.x
    } else {
      right = point.x
    }
  }
  if (vertical) {
    if (mods.alt) {
      const half = Math.abs(point.y - center.y)
      top = center.y - half
      bottom = center.y + half
    } else if (dir.includes('n')) {
      top = point.y
    } else {
      bottom = point.y
    }
  }

  let width = Math.abs(right - left)
  let height = Math.abs(bottom - top)
  const free: ScreenRect = { x: Math.min(left, right), y: Math.min(top, bottom), width, height }
  if (!mods.shift) return free

  const ratio = usableRatio(mods.lockedRatio ?? initial.width / initial.height)
  if (horizontal && vertical) {
    ;({ width, height } = fitRatio(width, height, ratio))
    if (mods.alt) return centered(center, width, height)
    const anchor = {
      x: dir.includes('e') ? initial.x : initial.x + initial.width,
      y: dir.includes('s') ? initial.y : initial.y + initial.height,
    }
    return anchored(anchor, point, width, height)
  }
  // Edge handle: the dragged side sets one dimension; the other follows the ratio around the center line.
  if (horizontal) {
    height = width / ratio
    return { x: free.x, y: center.y - height / 2, width, height }
  }
  width = height * ratio
  return { x: center.x - width / 2, y: free.y, width, height }
}

export function computeDragRect(state: DragState, point: Point, mods: DragModifiers): ScreenRect {
  if (state.mode === 'draw') return drawRect(state.start, point, mods)
  if (state.mode === 'move') {
    return {
      x: state.initialRect.x + point.x - state.start.x,
      y: state.initialRect.y + point.y - state.start.y,
      width: state.initialRect.width,
      height: state.initialRect.height,
    }
  }
  return resizeRect(state.dir, state.initialRect, point, mods)
}

/** Space held while drawing: the whole rectangle follows the pointer. */
export function translateDrawStart(state: DrawState, delta: Point): DrawState {
  return { mode: 'draw', start: { x: state.start.x + delta.x, y: state.start.y + delta.y } }
}
