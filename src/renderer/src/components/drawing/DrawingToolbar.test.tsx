// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import DrawingToolbar from './DrawingToolbar'
import { useDrawingStore } from '../../stores/drawingStore'
import { useMapStore } from '../../stores/mapStore'
import { createSatelliteStyle } from '../../lib/satelliteBasemaps'

const s = () => useDrawingStore.getState()

const roadStyle = {
  version: 8,
  sources: { openmaptiles: { type: 'vector', url: 'x' } },
  layers: [{ id: 'road', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation' }],
} as unknown as StyleSpecification

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
  useMapStore.setState({ style: roadStyle })
})

describe('DrawingToolbar', () => {
  it('lists the eight tools with Select pressed', () => {
    render(<DrawingToolbar />)
    for (const name of ['Select', 'Text', 'Curved text', 'Pin', 'Line', 'Polygon', 'Rectangle', 'Circle', 'Route']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    expect(screen.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('picks tools by button and key, and Esc returns to Select', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.click(screen.getByRole('button', { name: 'Line' }))
    expect(s().tool).toBe('line')
    await user.keyboard('g')
    expect(s().tool).toBe('polygon')
    for (const [key, tool] of [['t', 'text'], ['k', 'curvedText'], ['p', 'pin'], ['l', 'line'], ['r', 'rectangle'], ['c', 'circle'], ['u', 'route'], ['v', 'select']] as const) {
      await user.keyboard(key)
      expect(s().tool).toBe(tool)
    }
    await user.keyboard('l')
    await user.keyboard('{Escape}')
    expect(s().tool).toBe('select')
  })

  it('ignores tool keys typed in a text field or with Ctrl held', async () => {
    const user = userEvent.setup()
    render(<><input aria-label="Search" /><DrawingToolbar /></>)
    await user.click(screen.getByLabelText('Search'))
    await user.keyboard('l')
    expect(s().tool).toBe('select')
    await user.click(document.body)
    await user.keyboard('{Control>}c{/Control}')
    expect(s().tool).toBe('select')
  })

  it('disables Route on satellite-only basemaps', () => {
    useMapStore.setState({ style: createSatelliteStyle(undefined, 'esri') })
    render(<DrawingToolbar />)
    const route = screen.getByRole('button', { name: 'Route' }) as HTMLButtonElement
    expect(route.disabled).toBe(true)
    expect(route.title).toBe('Routes need a map basemap')
  })
})
