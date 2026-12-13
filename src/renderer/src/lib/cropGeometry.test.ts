import { describe, expect, it } from 'vitest'
import { NO_MODIFIERS, computeDragRect, translateDrawStart } from './cropGeometry'
import type { DragModifiers, ScreenRect } from './cropGeometry'

const rect = (x: number, y: number, width: number, height: number): ScreenRect => ({ x, y, width, height })
const mods = (patch: Partial<DragModifiers>): DragModifiers => ({ ...NO_MODIFIERS, ...patch })
const draw = (x: number, y: number) => ({ mode: 'draw' as const, start: { x, y } })
const resize = (dir: 'se' | 'e', initialRect: ScreenRect) => ({ mode: 'resize' as const, dir, initialRect })

describe('computeDragRect while drawing', () => {
  it('draws corner to corner without modifiers', () => {
    expect(computeDragRect(draw(10, 10), { x: 50, y: 30 }, NO_MODIFIERS)).toEqual(rect(10, 10, 40, 20))
  })

  it('grows from the center with Alt', () => {
    expect(computeDragRect(draw(100, 100), { x: 130, y: 120 }, mods({ alt: true }))).toEqual(rect(70, 80, 60, 40))
  })

  it('makes a square with Shift', () => {
    expect(computeDragRect(draw(10, 10), { x: 50, y: 30 }, mods({ shift: true }))).toEqual(rect(10, 10, 40, 40))
  })

  it('anchors a Shift square at the start when dragging up and left', () => {
    expect(computeDragRect(draw(100, 100), { x: 60, y: 90 }, mods({ shift: true }))).toEqual(rect(60, 60, 40, 40))
  })

  it('uses the locked ratio with Shift', () => {
    const locked = mods({ shift: true, lockedRatio: 16 / 9 })
    expect(computeDragRect(draw(0, 0), { x: 160, y: 10 }, locked)).toEqual(rect(0, 0, 160, 90))
    expect(computeDragRect(draw(0, 0), { x: 10, y: 90 }, locked)).toEqual(rect(0, 0, 160, 90))
  })

  it('combines Alt and Shift', () => {
    expect(computeDragRect(draw(100, 100), { x: 120, y: 110 }, mods({ alt: true, shift: true }))).toEqual(rect(80, 80, 40, 40))
  })
})

describe('computeDragRect while resizing', () => {
  const initial = rect(0, 0, 100, 50)

  it('moves the dragged corner without modifiers', () => {
    expect(computeDragRect(resize('se', initial), { x: 120, y: 70 }, NO_MODIFIERS)).toEqual(rect(0, 0, 120, 70))
  })

  it('resizes around the center with Alt', () => {
    expect(computeDragRect(resize('se', initial), { x: 120, y: 70 }, mods({ alt: true }))).toEqual(rect(-20, -20, 140, 90))
  })

  it('keeps the current ratio with Shift', () => {
    expect(computeDragRect(resize('se', initial), { x: 120, y: 70 }, mods({ shift: true }))).toEqual(rect(0, 0, 140, 70))
  })

  it('centers the other side on an edge handle with Shift', () => {
    expect(computeDragRect(resize('e', initial), { x: 200, y: 25 }, mods({ shift: true }))).toEqual(rect(0, -25, 200, 100))
  })

  it('mirrors an edge handle with Alt', () => {
    expect(computeDragRect(resize('e', initial), { x: 150, y: 25 }, mods({ alt: true }))).toEqual(rect(-50, 0, 200, 50))
  })
})

describe('moving', () => {
  it('ignores modifiers', () => {
    const state = { mode: 'move' as const, start: { x: 0, y: 0 }, initialRect: rect(10, 10, 20, 20) }
    expect(computeDragRect(state, { x: 5, y: 5 }, mods({ alt: true, shift: true }))).toEqual(rect(15, 15, 20, 20))
  })
})

describe('translateDrawStart', () => {
  it('shifts the start point', () => {
    expect(translateDrawStart(draw(10, 10), { x: 5, y: -3 })).toEqual(draw(15, 7))
  })
})
