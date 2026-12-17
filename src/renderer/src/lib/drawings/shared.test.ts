import { describe, expect, it } from 'vitest'
import { applyShared, readShared, sharedFields } from './shared'
import { DEFAULT_PIN_STYLE } from './model'
import { MARKER_DEFAULTS } from '../markers/model'
import {
  circleDrawing, curvedTextDrawing, lineDrawing, pinDrawing, polygonDrawing, routeDrawing, textDrawing,
} from './testFactories'

describe('sharedFields', () => {
  it('sharedFields lists only fields every drawing has', () => {
    expect(sharedFields([lineDrawing(), polygonDrawing()])).toEqual(['color', 'opacity', 'width'])
    expect(sharedFields([lineDrawing(), pinDrawing()])).toEqual(['color'])
  })

  it('lists size only when every drawing measures it the same way, and nothing for no drawings', () => {
    // Text size is px, a pin's is a multiplier: one number can't mean both.
    expect(sharedFields([textDrawing(), pinDrawing()])).toEqual(['color'])
    expect(sharedFields([pinDrawing(), pinDrawing()])).toEqual(['color', 'size'])
    const designed = pinDrawing({ style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } })
    expect(sharedFields([designed, designed])).toEqual(['color', 'opacity', 'size'])
    expect(sharedFields([designed, pinDrawing()])).toEqual(['color', 'size'])
    expect(sharedFields([textDrawing(), curvedTextDrawing()])).toEqual(['color', 'opacity', 'size'])
    expect(sharedFields([routeDrawing(), circleDrawing()])).toEqual(['color', 'opacity', 'width'])
    expect(sharedFields([])).toEqual([])
  })
})

describe('readShared and applyShared', () => {
  it('maps color to the fill on areas, keeping their outline', () => {
    const polygon = polygonDrawing()
    const area = applyShared(polygon, 'color', '#00ff00')
    expect(area.style).toMatchObject({ fillColor: '#00ff00', strokeColor: polygon.style.strokeColor })
    expect(polygon.style.strokeColor).not.toBe('#00ff00')
    expect(readShared(area, 'color')).toBe('#00ff00')
  })

  it('maps opacity, width and size to each kind of style', () => {
    expect(applyShared(lineDrawing(), 'opacity', 0.5).style).toMatchObject({ opacity: 0.5 })
    expect(applyShared(circleDrawing(), 'opacity', 0.5).style).toMatchObject({ fillOpacity: 0.5 })
    expect(applyShared(textDrawing(), 'opacity', 0.5).style).toMatchObject({ opacity: 0.5 })
    expect(applyShared(routeDrawing(), 'width', 7).style).toMatchObject({ width: 7 })
    expect(applyShared(polygonDrawing(), 'width', 7).style).toMatchObject({ strokeWidth: 7 })
    expect(applyShared(textDrawing(), 'size', 30).style).toMatchObject({ size: 30 })
    expect(applyShared(pinDrawing(), 'size', 2).style).toMatchObject({ size: 2 })
    expect(readShared(polygonDrawing(), 'width')).toBe(3)
    expect(readShared(pinDrawing(), 'size')).toBe(1)
  })

  it('leaves a drawing without the field unchanged', () => {
    const pin = pinDrawing()
    expect(applyShared(pin, 'opacity', 0.5)).toBe(pin)
  })
})
