// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import type { Map as MaplibreMap } from 'maplibre-gl'
import PlaceSearch from './PlaceSearch'
import { searchPlaces } from '../lib/placeSearch'
import type { PlaceResult } from '../lib/placeSearch'
import { useExportStore } from '../stores/exportStore'

vi.mock('../lib/placeSearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/placeSearch')>()),
  searchPlaces: vi.fn(),
}))

const search = vi.mocked(searchPlaces)

const CAIRO: PlaceResult = {
  id: 'R1', name: 'Cairo', detail: 'Egypt', center: [31.2357, 30.0444],
  extent: [31.1, 30.2, 31.4, 29.9], type: 'city',
}
const TAHRIR: PlaceResult = {
  id: 'W2', name: 'Tahrir Street', detail: 'Cairo, Egypt', center: [31.23, 30.04], extent: null, type: 'street',
}

let map: { fitBounds: ReturnType<typeof vi.fn>; flyTo: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.useFakeTimers()
  search.mockReset()
  map = { fitBounds: vi.fn(), flyTo: vi.fn() }
  useExportStore.setState({ mapInstance: map as unknown as MaplibreMap })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useExportStore.setState({ mapInstance: null })
})

const input = () => screen.getByLabelText('Search a place')

async function type(text: string, wait = 300) {
  fireEvent.focus(input())
  fireEvent.change(input(), { target: { value: text } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(wait)
  })
}

describe('PlaceSearch', () => {
  it('does not search under 3 characters', async () => {
    render(<PlaceSearch />)
    await type('Ca')
    expect(search).not.toHaveBeenCalled()
  })

  it('debounces typing', async () => {
    search.mockResolvedValue([CAIRO])
    render(<PlaceSearch />)
    await type('Cai', 100)
    await type('Cairo')
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith('Cairo', expect.any(AbortSignal))
  })

  it('last request wins', async () => {
    let resolveFirst: (value: PlaceResult[]) => void = () => {}
    search
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce([CAIRO])
    render(<PlaceSearch />)
    await type('Cai')
    await type('Cairo')
    await act(async () => {
      resolveFirst([TAHRIR])
    })
    expect(screen.getByRole('option', { name: /Cairo/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Tahrir/ })).not.toBeInTheDocument()
    expect(search.mock.calls[0][1]!.aborted).toBe(true)
  })

  it('shows name and detail and glides on click', async () => {
    search.mockResolvedValue([CAIRO])
    render(<PlaceSearch />)
    await type('Cairo')
    const option = screen.getByRole('option', { name: /Cairo/ })
    expect(option).toHaveTextContent('Egypt')
    fireEvent.click(option)
    expect(map.fitBounds).toHaveBeenCalledWith([[31.1, 29.9], [31.4, 30.2]], { padding: 60, duration: 2000, maxZoom: 17 })
    expect(useExportStore.getState().lastSearchedPlace).toEqual({
      name: 'Cairo',
      lng: 31.2357,
      lat: 30.0444,
    })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input()).toHaveValue('Cairo')
  })

  it('keyboard pick', async () => {
    search.mockResolvedValue([CAIRO, TAHRIR])
    render(<PlaceSearch />)
    await type('Cairo')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(map.flyTo).toHaveBeenCalledWith({ center: TAHRIR.center, zoom: 16, duration: 2000 })
  })

  it('Escape clears and closes', async () => {
    search.mockResolvedValue([CAIRO])
    render(<PlaceSearch />)
    await type('Cairo')
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(input()).toHaveValue('')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('network failure shows Search unavailable', async () => {
    search.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<PlaceSearch />)
    await type('Cairo')
    expect(screen.getByRole('listbox')).toHaveTextContent('Search unavailable')
  })

  it('an aborted request shows nothing', async () => {
    search.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'))
    render(<PlaceSearch />)
    await type('Cairo')
    expect(screen.queryByText('Search unavailable')).not.toBeInTheDocument()
  })

  it('searches again after picking a result named like the query', async () => {
    search.mockResolvedValue([CAIRO])
    render(<PlaceSearch />)
    await type('Cairo')
    fireEvent.click(screen.getByRole('option', { name: /Cairo/ }))
    await type('Alexandria')
    expect(search).toHaveBeenLastCalledWith('Alexandria', expect.any(AbortSignal))
  })

  it('closes the list when the box loses focus', async () => {
    search.mockResolvedValue([CAIRO])
    render(<PlaceSearch />)
    await type('Cairo')
    fireEvent.blur(input())
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input()).toHaveValue('Cairo')
  })

  it('drops results for an older query as soon as the text changes', async () => {
    search.mockResolvedValueOnce([TAHRIR])
    render(<PlaceSearch />)
    await type('Tah')
    fireEvent.change(input(), { target: { value: 'Cairo' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(map.flyTo).not.toHaveBeenCalled()
    expect(screen.queryByRole('option', { name: /Tahrir/ })).not.toBeInTheDocument()
  })
})
