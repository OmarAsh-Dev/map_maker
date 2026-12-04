// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../../../main/updateController'
import { useExportStore } from '../stores/exportStore'
import UpdateControl from './UpdateControl'

const check = vi.fn(async () => {})
const install = vi.fn(async () => true)
const getStatus = vi.fn<() => Promise<UpdateStatus>>(async () => ({ state: 'idle' }))
let emit: (status: UpdateStatus) => void

beforeEach(() => {
  check.mockClear()
  install.mockClear()
  getStatus.mockResolvedValue({ state: 'idle' })
  useExportStore.setState({ exporting: false })
  Object.defineProperty(window, 'api', { configurable: true, value: {
    updates: { getStatus, check, install, onStatus: (listener: typeof emit) => {
      emit = listener
      return () => {}
    } },
  } })
})

afterEach(cleanup)

it('shows background updates and lets the user decide when to restart', async () => {
  render(<UpdateControl />)
  fireEvent.click(await screen.findByRole('button', { name: 'Updates' }))
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
  expect(check).toHaveBeenCalledOnce()

  act(() => emit({ state: 'downloading', version: '1.2.2', percent: 49 }))
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '49')
  act(() => emit({ state: 'ready', version: '1.2.2' }))
  const restart = screen.getByRole('button', { name: 'Restart and install' })
  expect(install).not.toHaveBeenCalled()

  act(() => useExportStore.setState({ exporting: true }))
  expect(restart).toBeDisabled()
  act(() => useExportStore.setState({ exporting: false }))
  fireEvent.click(restart)
  expect(install).toHaveBeenCalledOnce()
})

it('keeps the update control out of portable builds', async () => {
  getStatus.mockResolvedValue({ state: 'unsupported' })
  await act(async () => { render(<UpdateControl />) })
  expect(screen.queryByRole('button', { name: 'Updates' })).not.toBeInTheDocument()
})
