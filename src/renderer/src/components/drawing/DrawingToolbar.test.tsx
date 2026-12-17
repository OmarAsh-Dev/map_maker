// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
  it('shows one slot per group with Select pressed', () => {
    render(<DrawingToolbar />)
    for (const name of ['Select', 'Text', 'Marker', 'Pen (line)', 'Rectangle']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    expect(screen.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('picks tools by button and key, and Esc returns to Select', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.click(screen.getByRole('button', { name: 'Pen (line)' }))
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

  it('disables Route on satellite-only basemaps', async () => {
    const user = userEvent.setup()
    useMapStore.setState({ style: createSatelliteStyle(undefined, 'esri') })
    render(<DrawingToolbar />)
    await user.click(screen.getByRole('button', { name: 'More Pen tools' }))
    const route = screen.getByRole('menuitemradio', { name: /Route/ }) as HTMLButtonElement
    expect(route.disabled).toBe(true)
    expect(route.title).toBe('Routes need a map basemap')
  })

  it('shows the last-used tool in the menu and slot', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.keyboard('l')
    await user.click(screen.getByRole('button', { name: 'More Pen tools' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getByRole('menuitemradio', { name: /Pen \(line\)/ }).getAttribute('aria-checked')).toBe('true')
    await user.click(within(menu).getByRole('menuitemradio', { name: /Route/ }))
    expect(s().tool).toBe('route')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Route' }).getAttribute('aria-pressed')).toBe('true')
    await user.keyboard('v')
    expect(screen.getByRole('button', { name: 'Route' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('updates the Shape slot when a shape key is pressed', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.keyboard('c')
    expect(screen.getByRole('button', { name: 'Circle' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Rectangle' })).toBeNull()
  })

  it('opens the menu on a 300 ms press and closes on Esc or outside click', () => {
    vi.useFakeTimers()
    try {
      render(<DrawingToolbar />)
      const slot = screen.getByRole('button', { name: 'Rectangle' })
      fireEvent.pointerDown(slot)
      act(() => { vi.advanceTimersByTime(299) })
      expect(screen.queryByRole('menu')).toBeNull()
      act(() => { vi.advanceTimersByTime(1) })
      expect(screen.getByRole('menu')).toBeTruthy()
      fireEvent.pointerUp(slot)
      fireEvent.click(slot)
      expect(s().tool).toBe('select')
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.queryByRole('menu')).toBeNull()
      fireEvent.contextMenu(slot)
      expect(screen.getByRole('menu')).toBeTruthy()
      fireEvent.pointerDown(document.body)
      expect(screen.queryByRole('menu')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not open the menu on a short click', () => {
    vi.useFakeTimers()
    try {
      render(<DrawingToolbar />)
      const slot = screen.getByRole('button', { name: 'Rectangle' })
      fireEvent.pointerDown(slot)
      fireEvent.pointerUp(slot)
      act(() => { vi.advanceTimersByTime(500) })
      fireEvent.click(slot)
      expect(screen.queryByRole('menu')).toBeNull()
      expect(s().tool).toBe('rectangle')
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens the controls guide from Keys', () => {
    render(<DrawingToolbar />)
    fireEvent.click(screen.getByRole('button', { name: 'Controls (?)' }))
    expect(s().controlsRequests).toBe(1)
  })
})
