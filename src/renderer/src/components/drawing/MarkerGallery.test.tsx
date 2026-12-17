// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '@testing-library/jest-dom/vitest'
import DrawingStylePanel from './DrawingStylePanel'
import { useDrawingStore } from '../../stores/drawingStore'
import { DEFAULT_PIN_STYLE, type PinDrawing } from '../../lib/drawings/model'
import { pinDrawing } from '../../lib/drawings/testFactories'
import { MARKER_DESIGNS } from '../../lib/markers/model'

const s = () => useDrawingStore.getState()

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
})

afterEach(() => {
  cleanup()
})

describe('MarkerGallery', () => {
  it('shows 13 designs with Classic checked, switches to Pulse callout keeping label and color, and undoes in one step', async () => {
    const user = userEvent.setup()
    const pin = pinDrawing({
      id: 'p1',
      label: 'Najm',
      style: { ...DEFAULT_PIN_STYLE, color: '#123456' },
    })
    s().add(pin)
    s().select('p1')

    render(<DrawingStylePanel />)
    const group = screen.getByRole('radiogroup', { name: 'Marker design' })
    expect(group).toBeInTheDocument()

    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(MARKER_DESIGNS.length)
    expect(radios).toHaveLength(13)
    expect(screen.getByRole('radio', { name: 'Classic' })).toHaveAttribute('aria-checked', 'true')

    await user.click(screen.getByRole('radio', { name: 'Pulse callout' }))
    const updated = s().drawings[0] as PinDrawing
    expect(updated.style.marker?.design).toBe('pulseCallout')
    expect(updated.label).toBe('Najm')
    expect(updated.style.color).toBe('#123456')

    s().undo()
    const undone = s().drawings[0] as PinDrawing
    expect(undone.style.marker).toBeNull()
  })
})
