// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./DrawingStylePanel', () => ({ default: () => null }))

import DrawingsPanel from './DrawingsPanel'
import { useDrawingStore } from '../../stores/drawingStore'
import { pinDrawing, routeDrawing, textDrawing } from '../../lib/drawings/testFactories'

const s = () => useDrawingStore.getState()

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
})

describe('DrawingsPanel', () => {
  it('shows a hint when there are no drawings', () => {
    render(<DrawingsPanel />)
    expect(screen.getByText('Pick a tool below the map to start drawing.')).toBeTruthy()
  })

  it('lists drawings top first and selects on click', async () => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ id: 'p', name: 'Pin 1' }), textDrawing({ id: 't', text: 'Nile' })])
    render(<DrawingsPanel />)
    const options = screen.getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([expect.stringContaining('Pin 1'), expect.stringContaining('Nile')])
    await user.click(screen.getByText('Nile'))
    expect(s().selectedId).toBe('t')
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
  })

  it('shift-click in the list adds to the selection', async () => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ id: 'a', name: 'A' }), pinDrawing({ id: 'b', name: 'B' }), pinDrawing({ id: 'c', name: 'C' })])
    render(<DrawingsPanel />)
    await user.click(screen.getByText('A'))
    await user.keyboard('{Shift>}')
    await user.click(screen.getByText('C'))
    await user.keyboard('{/Shift}')
    expect(s().selectedIds).toEqual(['a', 'c'])
    expect(screen.getAllByRole('option').map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false', 'true'])
    await user.keyboard('{Control>}')
    await user.click(screen.getByText('A'))
    await user.keyboard('{/Control}')
    expect(s().selectedIds).toEqual(['c'])
    await user.click(screen.getByText('B'))
    expect(s().selectedIds).toEqual(['b'])
  })

  it('renames on double-click and hides with the eye', async () => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ id: 'p', name: 'Pin 1' })])
    render(<DrawingsPanel />)
    await user.dblClick(screen.getByText('Pin 1'))
    const input = screen.getByRole('textbox', { name: 'Rename Pin 1' })
    await user.clear(input)
    await user.type(input, 'Cairo Tower{Enter}')
    expect(s().drawings[0]).toMatchObject({ name: 'Cairo Tower', named: true })
    await user.click(screen.getByRole('button', { name: 'Hide Cairo Tower' }))
    expect(s().drawings[0].hidden).toBe(true)
    expect(screen.getByRole('button', { name: 'Show Cairo Tower' })).toBeTruthy()
  })

  it('cancels a rename with Escape', async () => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ id: 'p', name: 'Pin 1' })])
    render(<DrawingsPanel />)
    await user.dblClick(screen.getByText('Pin 1'))
    await user.type(screen.getByRole('textbox', { name: 'Rename Pin 1' }), 'xyz{Escape}')
    expect(s().drawings[0].name).toBe('Pin 1')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('warns about route legs that are not on roads', () => {
    s().replaceAll([routeDrawing({ id: 'r', name: 'Route 1', legs: [{ routed: false }] })])
    render(<DrawingsPanel />)
    expect(screen.getByTitle("1 leg isn't on roads: zoom out or pan to load the area between stops")).toBeTruthy()
  })

  it('reorders by dragging an item onto another', () => {
    s().replaceAll([pinDrawing({ id: 'a', name: 'A' }), pinDrawing({ id: 'b', name: 'B' }), pinDrawing({ id: 'c', name: 'C' })])
    render(<DrawingsPanel />)
    const [a, , c] = screen.getAllByRole('option')
    const dataTransfer = { setData: vi.fn(), getData: vi.fn(() => 'c'), effectAllowed: '', dropEffect: '' }
    fireEvent.dragStart(c, { dataTransfer })
    fireEvent.dragOver(a, { dataTransfer })
    fireEvent.drop(a, { dataTransfer })
    expect(s().drawings.map((d) => d.id)).toEqual(['c', 'a', 'b'])
  })
})
