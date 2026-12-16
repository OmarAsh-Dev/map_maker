// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
  it('lists every toolbar tool with its key', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.click(screen.getByRole('button', { name: 'Controls (?)' }))
    const guide = screen.getByRole('dialog', { name: 'Controls' })
    expect(TOOL_KEYS).toHaveLength(screen.getAllByRole('button', { pressed: false }).length + 1)
    for (const { label, key } of TOOL_KEYS) {
      expect(within(guide).getByRole('heading', { name: `${label} (${key.toUpperCase()})` })).toBeTruthy()
    }
    expect(within(guide).getByRole('heading', { name: 'Everywhere' })).toBeTruthy()
    expect(within(guide).getAllByText('Double-click, click the last point again, or Enter')).toHaveLength(4)
  })

  it('opens with ? and closes with Esc', async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.keyboard('?')
    expect(screen.getByRole('dialog', { name: 'Controls' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.keyboard('?')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens with the ? key on an Arabic keyboard too', () => {
    render(<DrawingToolbar />)
    fireEvent.keyDown(window, { key: '؟', code: 'Slash', shiftKey: true })
    expect(screen.getByRole('dialog', { name: 'Controls' })).toBeTruthy()
  })

  it('the ? key in a text box types a ?', async () => {
    const user = userEvent.setup()
    render(<><input aria-label="Search" /><DrawingToolbar /></>)
    await user.type(screen.getByLabelText('Search'), 'where?')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('where?')
  })

  it("tool keys don't switch tools while the guide is open", async () => {
    const user = userEvent.setup()
    render(<DrawingToolbar />)
    await user.keyboard('?')
    await user.keyboard('l')
    expect(s().tool).toBe('select')
  })
})
