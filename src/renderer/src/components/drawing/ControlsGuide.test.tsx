// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ControlsGuide from './ControlsGuide'
import DrawingToolbar from './DrawingToolbar'
import { TOOL_KEYS } from '../../lib/drawings/controls'
import { useDrawingStore } from '../../stores/drawingStore'

const s = () => useDrawingStore.getState()

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
})

describe('Controls guide', () => {
  it('lists every toolbar tool with its key', () => {
    render(<ControlsGuide />)
    const guide = screen.getByRole('region', { name: 'Controls' })
    for (const { label, key } of TOOL_KEYS) {
      expect(within(guide).getByRole('heading', { name: `${label} (${key.toUpperCase()})` })).toBeTruthy()
    }
    expect(within(guide).getByRole('heading', { name: 'Everywhere' })).toBeTruthy()
    expect(within(guide).getAllByText('Double-click, click the last point again, or Enter')).toHaveLength(4)
  })

  it('the toolbar lists the same tools as the guide', () => {
    render(<DrawingToolbar />)
    // Route is disabled without a map basemap, so its title explains that instead.
    for (const { label, key } of TOOL_KEYS.filter(({ tool }) => tool !== 'route')) {
      expect(screen.getByRole('button', { name: label }).getAttribute('title')).toMatch(`(${key.toUpperCase()})`)
    }
  })

  it('? opens the Controls tab', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.keyboard('?')
    expect(s().sidebarTab).toBe('controls')
  })

  it('the Controls button opens the Controls tab', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.click(screen.getByRole('button', { name: 'Controls (?)' }))
    expect(s().sidebarTab).toBe('controls')
  })

  it('opens with the ? key on an Arabic keyboard too', () => {
    render(<DrawingToolbar />)
    fireEvent.keyDown(window, { key: '؟', code: 'Slash', shiftKey: true })
    expect(s().sidebarTab).toBe('controls')
  })

  it('tool keys work on an Arabic keyboard too', () => {
    render(<DrawingToolbar />)
    fireEvent.keyDown(window, { key: 'ل', code: 'KeyG' })
    expect(s().tool).toBe('polygon')
    fireEvent.keyDown(window, { key: 'ق', code: 'KeyV' })
    expect(s().tool).toBe('select')
  })

  it('the ? key in a text box types a ?', async () => {
    const user = userEvent.setup()
    render(<><input aria-label="Search" /><DrawingToolbar /></>)
    await user.type(screen.getByLabelText('Search'), 'where?')
    expect(s().sidebarTab).toBe('style')
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('where?')
  })

  it('picking a tool keeps the Controls tab open, so you can read it while drawing', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.keyboard('?')
    await user.keyboard('l')
    expect(s().tool).toBe('line')
    expect(s().sidebarTab).toBe('controls')
  })
})
