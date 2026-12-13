// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import DrawingStylePanel from './DrawingStylePanel'
import { useDrawingStore } from '../../stores/drawingStore'
import { circleDrawing, lineDrawing, pinDrawing, textDrawing } from '../../lib/drawings/testFactories'

const s = () => useDrawingStore.getState()

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
})

function addAndSelect(drawing: Parameters<ReturnType<typeof s>['add']>[0]) {
  s().add(drawing)
  s().select(drawing.id)
}

describe('DrawingStylePanel', () => {
  it('renders nothing without a selection', () => {
    const { container } = render(<DrawingStylePanel />)
    expect(container.textContent).toBe('')
  })

  it('restyles a line and records one undo step per slider drag', () => {
    addAndSelect(lineDrawing({ id: 'l' }))
    render(<DrawingStylePanel />)
    const width = screen.getByLabelText('Width')
    fireEvent.pointerDown(width)
    fireEvent.change(width, { target: { value: '6' } })
    fireEvent.change(width, { target: { value: '9' } })
    fireEvent.pointerUp(width)
    expect(s().drawings[0]).toMatchObject({ style: { width: 9 } })
    s().undo()
    expect(s().drawings[0]).toMatchObject({ style: { width: 3 } })
  })

  it('shows line controls including dashes and the arrowhead', async () => {
    const user = userEvent.setup()
    addAndSelect(lineDrawing({ id: 'l' }))
    render(<DrawingStylePanel />)
    for (const label of ['Color', 'Width', 'Dashes', 'Opacity', 'Arrowhead']) expect(screen.getByLabelText(label)).toBeTruthy()
    await user.selectOptions(screen.getByLabelText('Dashes'), 'Dotted')
    await user.click(screen.getByLabelText('Arrowhead'))
    expect(s().drawings[0]).toMatchObject({ style: { dash: 'dotted', arrow: true } })
  })

  it('shows area controls for a circle', () => {
    addAndSelect(circleDrawing({ id: 'c' }))
    render(<DrawingStylePanel />)
    for (const label of ['Fill color', 'Fill opacity', 'Stroke color', 'Stroke width', 'Dashes']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
  })

  it('shows pin controls and text controls for its label', async () => {
    const user = userEvent.setup()
    addAndSelect(pinDrawing({ id: 'p' }))
    render(<DrawingStylePanel />)
    for (const label of ['Shape', 'Color', 'Size', 'Label', 'Label font', 'Label size', 'Label color', 'Label halo color', 'Label halo width', 'Label opacity']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    await user.selectOptions(screen.getByLabelText('Shape'), 'Ring')
    expect(s().drawings[0]).toMatchObject({ style: { shape: 'ring' } })
  })

  it('edits text and its style', async () => {
    const user = userEvent.setup()
    addAndSelect(textDrawing({ id: 't', text: 'Nile' }))
    render(<DrawingStylePanel />)
    for (const label of ['Text', 'Font', 'Size', 'Color', 'Halo color', 'Halo width', 'Opacity']) expect(screen.getByLabelText(label)).toBeTruthy()
    const text = screen.getByLabelText('Text')
    await user.clear(text)
    await user.type(text, 'River Nile')
    await user.tab()
    expect(s().drawings[0]).toMatchObject({ text: 'River Nile' })
    s().undo()
    expect(s().drawings[0]).toMatchObject({ text: 'Nile' })
  })

  it('deletes the selected drawing', async () => {
    const user = userEvent.setup()
    addAndSelect(lineDrawing({ id: 'l' }))
    render(<DrawingStylePanel />)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(s().drawings).toHaveLength(0)
  })
})
