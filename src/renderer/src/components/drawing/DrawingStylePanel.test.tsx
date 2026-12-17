// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import DrawingStylePanel from './DrawingStylePanel'
import { useDrawingStore } from '../../stores/drawingStore'
import { circleDrawing, curvedTextDrawing, lineDrawing, pinDrawing, textDrawing } from '../../lib/drawings/testFactories'
import { CITY_PRESET, TEXT_PRESETS } from '../../lib/drawings/presets'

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

  it('points to the style bar when several drawings are selected', () => {
    s().replaceAll([lineDrawing({ id: 'a' }), pinDrawing({ id: 'b' })])
    s().selectMany(['a', 'b'])
    const { container } = render(<DrawingStylePanel />)
    expect(container.querySelector('#drawing-style')?.textContent).toBe('2 drawings selected — use the style bar for shared settings')
    expect(screen.queryByLabelText('Color')).toBeNull()
  })

  it('wraps a drawing\'s style in the drawing-style section', () => {
    addAndSelect(lineDrawing({ id: 'l' }))
    const { container } = render(<DrawingStylePanel />)
    expect(container.querySelector('#drawing-style')).toBeTruthy()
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

  it('applies the Banner preset in one undo step', async () => {
    const user = userEvent.setup()
    addAndSelect(textDrawing({ id: 't', text: 'Iran', at: [53, 32] }))
    const before = s().drawings[0].style
    render(<DrawingStylePanel />)
    await user.click(screen.getByRole('button', { name: 'Banner' }))
    expect(s().drawings[0]).toMatchObject({ text: 'Iran', at: [53, 32], style: TEXT_PRESETS[2].style })
    s().undo()
    expect(s().drawings[0].style).toEqual(before)
  })

  it('City preset puts the label above a dot', async () => {
    const user = userEvent.setup()
    addAndSelect(pinDrawing({ id: 'p', label: 'Tehran' }))
    render(<DrawingStylePanel />)
    await user.click(screen.getByRole('button', { name: 'City' }))
    expect(s().drawings[0]).toMatchObject({ label: 'Tehran', style: CITY_PRESET })
    expect((screen.getByLabelText('Label position') as HTMLSelectElement).value).toBe('above')
    expect(screen.getByRole('option', { name: 'Star' })).toBeTruthy()
  })

  it('turns on a shadow and edits its blur', async () => {
    const user = userEvent.setup()
    addAndSelect(textDrawing({ id: 't' }))
    render(<DrawingStylePanel />)
    expect(screen.queryByLabelText('Shadow blur')).toBeNull()
    await user.click(screen.getByLabelText('Shadow'))
    expect(s().drawings[0].style).toMatchObject({ shadow: { color: '#000000', blur: 3 } })
    fireEvent.change(screen.getByLabelText('Shadow blur'), { target: { value: '8' } })
    expect(s().drawings[0].style).toMatchObject({ shadow: { blur: 8 } })
    await user.click(screen.getByLabelText('All capitals'))
    expect(s().drawings[0].style).toMatchObject({ uppercase: true })
    await user.selectOptions(screen.getByLabelText('Background'), 'Tape')
    expect(s().drawings[0].style).toMatchObject({ background: 'tape' })
    expect(screen.getByLabelText('Background color')).toBeTruthy()
  })

  it('curved text has no background or rotation controls', () => {
    addAndSelect(curvedTextDrawing({ id: 'c' }))
    render(<DrawingStylePanel />)
    expect(screen.getByLabelText('All capitals')).toBeTruthy()
    expect(screen.getByLabelText('Letter spacing')).toBeTruthy()
    expect(screen.queryByLabelText('Background')).toBeNull()
    expect(screen.queryByLabelText('Rotation')).toBeNull()
    expect(screen.getByRole('button', { name: 'Country' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Banner' })).toBeNull()
  })

  it('gives two separate edits of the same Classic line colour their own undo steps', () => {
    addAndSelect(lineDrawing({ id: 'l' }))
    render(<DrawingStylePanel />)
    const color = screen.getByLabelText('Color')

    fireEvent.focus(color)
    fireEvent.change(color, { target: { value: '#112233' } })
    fireEvent.blur(color)

    fireEvent.focus(color)
    fireEvent.change(color, { target: { value: '#445566' } })
    fireEvent.blur(color)

    expect(s().drawings[0]).toMatchObject({ style: { color: '#445566' } })
    s().undo()
    expect(s().drawings[0]).toMatchObject({ style: { color: '#112233' } })
  })
})
