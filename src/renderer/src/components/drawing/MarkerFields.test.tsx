// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'

const { shrinkImageMock } = vi.hoisted(() => ({
  shrinkImageMock: vi.fn(async () => 'data:image/png;base64,AA'),
}))
vi.mock('../../lib/markers/photo', () => ({ shrinkImage: shrinkImageMock }))

import DrawingStylePanel from './DrawingStylePanel'
import { MARKER_FIELDS } from './MarkerFields'
import { useDrawingStore } from '../../stores/drawingStore'
import { DEFAULT_PIN_STYLE, type PinDrawing } from '../../lib/drawings/model'
import { pinDrawing } from '../../lib/drawings/testFactories'
import { MARKER_DEFAULTS } from '../../lib/markers/model'

const s = () => useDrawingStore.getState()

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
  shrinkImageMock.mockReset().mockResolvedValue('data:image/png;base64,AA')
})

afterEach(() => {
  cleanup()
})

function selectPin(marker: NonNullable<PinDrawing['style']['marker']>, extra: Partial<PinDrawing> = {}) {
  const pin = pinDrawing({
    id: 'm1',
    label: 'Najm',
    ...extra,
    style: { ...DEFAULT_PIN_STYLE, ...(extra.style ?? {}), marker },
  })
  s().add(pin)
  s().select('m1')
  return pin
}

describe('MarkerFields', () => {
  it('shows pulse callout fields and sets cardSide to ne when North-east is picked', async () => {
    const user = userEvent.setup()
    selectPin({ ...MARKER_DEFAULTS.pulseCallout, cardSide: 's' })
    render(<DrawingStylePanel />)

    for (const label of ['Leader', 'Card side', 'Card color', 'Corner radius', 'Glow', 'Arrow', 'Font', 'Size', 'Opacity']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument()
    }

    await user.selectOptions(screen.getByLabelText('Card side'), 'North-east')
    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design === 'pulseCallout' && updated.cardSide).toBe('ne')
    expect(updated?.design === 'pulseCallout' && updated.cardOffset.x).toBeGreaterThan(0)
    expect(updated?.design === 'pulseCallout' && updated.cardOffset.y).toBeLessThan(0)

    const pastBefore = s().past.length
    await user.selectOptions(screen.getByLabelText('Card side'), 'South-west')
    const sw = (s().drawings[0] as PinDrawing).style.marker
    expect(sw?.design === 'pulseCallout' && sw.cardSide).toBe('sw')
    expect(sw?.design === 'pulseCallout' && sw.cardOffset.x).toBeLessThan(0)
    expect(sw?.design === 'pulseCallout' && sw.cardOffset.y).toBeGreaterThan(0)
    expect(s().past).toHaveLength(pastBefore + 1)
  })

  it('filters the icon picker by query and updates the icon when clicked', async () => {
    const user = userEvent.setup()
    selectPin(MARKER_DEFAULTS.iconBadge)
    render(<DrawingStylePanel />)

    const search = screen.getByRole('searchbox', { name: 'Search icons' })
    await user.type(search, 'caf')
    const cafeBtn = screen.getByRole('button', { name: 'Café' })
    expect(cafeBtn).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hotel' })).toBeNull()

    await user.click(cafeBtn)
    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design === 'iconBadge' && updated.icon).toBe('cafe')
  })

  it('chooses and shrinks a photo in one undo step', async () => {
    const user = userEvent.setup()
    const chooseMarkerImage = vi.fn(async () => ({ name: 'photo.png', mime: 'image/png', base64: 'RAW' }))
    ;(window as unknown as { api: unknown }).api = { chooseMarkerImage }
    selectPin(MARKER_DEFAULTS.photoCircle)
    const pastBefore = s().past.length
    render(<DrawingStylePanel />)

    await user.click(screen.getByRole('button', { name: 'Choose image…' }))
    await waitFor(() => {
      const m = (s().drawings[0] as PinDrawing).style.marker
      expect(m?.design === 'photoCircle' && m.photo?.src).toBe('data:image/png;base64,AA')
    })
    expect(chooseMarkerImage).toHaveBeenCalledTimes(1)
    expect(shrinkImageMock).toHaveBeenCalledWith({ name: 'photo.png', mime: 'image/png', base64: 'RAW' })
    expect(s().past).toHaveLength(pastBefore + 1)

    s().undo()
    const undone = (s().drawings[0] as PinDrawing).style.marker
    expect(undone?.design === 'photoCircle' && undone.photo).toBeNull()
  })

  it('switches a numbered stop from Automatic to a custom value', async () => {
    const user = userEvent.setup()
    selectPin(MARKER_DEFAULTS.numberedStop)
    render(<DrawingStylePanel />)

    await user.click(screen.getByLabelText('Automatic'))
    const valueInput = screen.getByLabelText('Stop value')
    await user.clear(valueInput)
    await user.type(valueInput, '7')
    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design === 'numberedStop' && updated.number).toEqual({ auto: false, value: '7' })
  })

  it('gives each colour edit its own undo step', () => {
    selectPin(MARKER_DEFAULTS.pulseCallout)
    render(<DrawingStylePanel />)

    const dotInput = screen.getByLabelText('Dot color')
    const cardInput = screen.getByLabelText('Card color')

    fireEvent.focus(dotInput)
    fireEvent.change(dotInput, { target: { value: '#112233' } })
    fireEvent.blur(dotInput)

    fireEvent.focus(cardInput)
    fireEvent.change(cardInput, { target: { value: '#445566' } })
    fireEvent.blur(cardInput)

    s().undo()
    const afterUndoPin = s().drawings[0] as PinDrawing
    const afterUndo = afterUndoPin.style.marker
    expect(afterUndo?.design).toBe('pulseCallout')
    if (afterUndo?.design === 'pulseCallout') {
      expect(afterUndo.dotColor).toBe('#112233')
      expect(afterUndoPin.style.color).toBe(DEFAULT_PIN_STYLE.color)
    }

    // A second gesture on the same field is also its own undo step
    fireEvent.focus(dotInput)
    fireEvent.change(dotInput, { target: { value: '#778899' } })
    fireEvent.blur(dotInput)

    s().undo()
    const afterSecondUndo = (s().drawings[0] as PinDrawing).style.marker
    expect(afterSecondUndo?.design === 'pulseCallout' && afterSecondUndo.dotColor).toBe('#112233')
  })

  it('switches info card text and subtext colours with its theme in one undo step', async () => {
    const user = userEvent.setup()
    selectPin(MARKER_DEFAULTS.infoCard)
    render(<DrawingStylePanel />)

    const themeSelect = screen.getByLabelText('Card theme')
    const pastBefore = s().past.length

    await user.selectOptions(themeSelect, 'Light')
    const light = (s().drawings[0] as PinDrawing).style.marker
    expect(light?.design).toBe('infoCard')
    if (light?.design === 'infoCard') {
      expect(light.theme).toBe('light')
      expect(light.text.color).toBe('#0f172a')
      expect(light.subtext.color).toBe('#475569')
    }
    expect(s().past).toHaveLength(pastBefore + 1)

    await user.selectOptions(themeSelect, 'Dark')
    const dark = (s().drawings[0] as PinDrawing).style.marker
    expect(dark?.design).toBe('infoCard')
    if (dark?.design === 'infoCard') {
      expect(dark.theme).toBe('dark')
      expect(dark.text.color).toBe('#ffffff')
      expect(dark.subtext.color).toBe('#cbd5e1')
    }
    expect(s().past).toHaveLength(pastBefore + 2)

    s().undo()
    const undone = (s().drawings[0] as PinDrawing).style.marker
    expect(undone?.design === 'infoCard' && undone.theme).toBe('light')
    expect(undone?.design === 'infoCard' && undone.text.color).toBe('#0f172a')
  })

  it('exposes the mainColor control for every one of the 12 designs', () => {
    const designs = Object.keys(MARKER_DEFAULTS) as (keyof typeof MARKER_DEFAULTS)[]
    expect(designs).toHaveLength(12)
    for (const design of designs) {
      expect(
        MARKER_FIELDS[design].some((f) => f.kind === 'mainColor'),
        `${design} should expose mainColor`,
      ).toBe(true)
    }
  })

  it('shows an editable Detail text block for glassChip and infoCard subtext (M3)', async () => {
    const user = userEvent.setup()
    for (const design of ['glassChip', 'infoCard'] as const) {
      cleanup()
      useDrawingStore.setState(useDrawingStore.getInitialState(), true)
      selectPin(MARKER_DEFAULTS[design])
      render(<DrawingStylePanel />)

      expect(screen.getByText('Detail text')).toBeInTheDocument()
      await user.selectOptions(screen.getByLabelText('Detail font'), 'Georgia')
      await user.selectOptions(screen.getByLabelText('Detail weight'), 'Bold')
      await user.click(screen.getByLabelText('Detail uppercase'))
      const colorInput = screen.getByLabelText('Detail color')
      fireEvent.focus(colorInput)
      fireEvent.change(colorInput, { target: { value: '#ffaa00' } })
      fireEvent.blur(colorInput)
      const sizeInput = screen.getByLabelText('Detail size')
      fireEvent.pointerDown(sizeInput)
      fireEvent.change(sizeInput, { target: { value: '18' } })
      fireEvent.pointerUp(sizeInput)

      const updated = (s().drawings[0] as PinDrawing).style.marker
      expect(updated?.design).toBe(design)
      if (updated?.design === design) {
        expect(updated.subtext).toMatchObject({
          font: 'Georgia',
          weight: 'bold',
          uppercase: true,
          color: '#ffaa00',
          size: 18,
        })
      }
    }
  })

  it('limits Emoji by 1 grapheme (Intl.Segmenter) so ZWJ family emoji stays intact (M8)', () => {
    selectPin(MARKER_DEFAULTS.logoBadge)
    render(<DrawingStylePanel />)

    const emojiInput = screen.getByLabelText('Emoji') as HTMLInputElement
    expect(emojiInput.getAttribute('maxlength')).toBeNull()
    const family = '👨‍👩‍👧‍👦'
    fireEvent.focus(emojiInput)
    fireEvent.change(emojiInput, { target: { value: `${family}⭐` } })
    fireEvent.blur(emojiInput)

    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design === 'logoBadge' && updated.emoji).toBe(family)
  })

  it('shows Custom in Card side select when cardOffset differs from the side default, and resets on pick (M9)', async () => {
    const user = userEvent.setup()
    selectPin({ ...MARKER_DEFAULTS.pulseCallout, cardSide: 'ne', cardOffset: { x: 123, y: -45 } })
    render(<DrawingStylePanel />)

    const select = screen.getByLabelText('Card side') as HTMLSelectElement
    expect(select.value).toBe('custom')
    expect(screen.getByRole('option', { name: 'Custom' })).toBeInTheDocument()

    await user.selectOptions(select, 'East')
    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design).toBe('pulseCallout')
    if (updated?.design === 'pulseCallout') {
      expect(updated.cardSide).toBe('e')
      expect(updated.cardOffset.x).toBeGreaterThan(0)
      expect(updated.cardOffset.y).toBe(0)
    }
    expect(screen.queryByRole('option', { name: 'Custom' })).toBeNull()
  })
})
