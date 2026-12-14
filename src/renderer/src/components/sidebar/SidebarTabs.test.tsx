// @vitest-environment jsdom
import { cleanup, act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import SidebarTabs from './SidebarTabs'
import { useDrawingStore } from '../../stores/drawingStore'

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
})

describe('SidebarTabs', () => {
  it('switches between Style and Draw and follows the store', async () => {
    const user = userEvent.setup()
    render(<SidebarTabs />)
    expect(screen.getByRole('tablist')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Style' }).getAttribute('aria-selected')).toBe('true')
    await user.click(screen.getByRole('tab', { name: 'Draw' }))
    expect(useDrawingStore.getState().sidebarTab).toBe('draw')
    expect(screen.getByRole('tab', { name: 'Draw' }).getAttribute('aria-selected')).toBe('true')
    act(() => useDrawingStore.getState().setSidebarTab('style'))
    expect(screen.getByRole('tab', { name: 'Style' }).getAttribute('aria-selected')).toBe('true')
  })
})
