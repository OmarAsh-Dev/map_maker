import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { cameraTargetFor, searchPlaces } from '../lib/placeSearch'
import type { PlaceResult } from '../lib/placeSearch'
import { useExportStore } from '../stores/exportStore'

const MIN_QUERY_LENGTH = 3
const DEBOUNCE_MS = 300
const GLIDE_MS = 2000

type Status = 'idle' | 'results' | 'error'

export default function PlaceSearch() {
  const map = useExportStore((state) => state.mapInstance)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [active, setActive] = useState(-1)
  const [focused, setFocused] = useState(false)
  // The text a pick put in the box: it needs no search until the user changes it.
  const pickedQueryRef = useRef<string | null>(null)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (query === pickedQueryRef.current) return
    pickedQueryRef.current = null
    // Results for older text must never be picked, so drop them as soon as the text changes.
    requestRef.current?.abort()
    setStatus('idle')
    setResults([])
    setActive(-1)
    const trimmed = query.trim()
    if (trimmed.length < MIN_QUERY_LENGTH) return
    const timer = window.setTimeout(() => {
      requestRef.current?.abort()
      const controller = new AbortController()
      requestRef.current = controller
      searchPlaces(trimmed, controller.signal).then(
        (places) => {
          if (controller.signal.aborted) return
          setResults(places)
          setActive(-1)
          setStatus('results')
        },
        (error: unknown) => {
          if (controller.signal.aborted || (error as { name?: string })?.name === 'AbortError') return
          setResults([])
          setStatus('error')
        }
      )
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => () => requestRef.current?.abort(), [])

  const close = () => {
    requestRef.current?.abort()
    setStatus('idle')
    setResults([])
    setActive(-1)
  }

  const pick = (place: PlaceResult) => {
    const target = cameraTargetFor(place)
    if (map) {
      if (target.kind === 'bounds') {
        map.fitBounds(target.bounds, { padding: 60, duration: GLIDE_MS, maxZoom: 17 })
      } else {
        map.flyTo({ center: target.center, zoom: target.zoom, duration: GLIDE_MS })
      }
    }
    pickedQueryRef.current = place.name
    useExportStore.getState().setLastSearchedPlace({
      name: place.name,
      lng: place.center[0],
      lat: place.center[1],
    })
    setQuery(place.name)
    close()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setQuery('')
      close()
    } else if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault()
      setActive((index) => Math.min(results.length - 1, index + 1))
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault()
      setActive((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter' && results.length > 0) {
      event.preventDefault()
      pick(results[Math.max(0, active)])
    }
  }

  const open = focused && (status === 'error' || (status === 'results' && results.length > 0))

  return (
    <div className="absolute left-4 top-4 z-30 w-72">
      <input
        type="search"
        aria-label="Search a place"
        placeholder="Search a place…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        role="combobox"
        aria-expanded={open}
        aria-controls="place-search-results"
        className="w-full rounded-md bg-ui-surface px-3 py-1.5 text-sm text-ui-ink shadow outline-none placeholder:text-ui-muted focus:ring-2 focus:ring-ui-primary"
      />
      {open && (
        <ul
          id="place-search-results"
          role="listbox"
          className="mt-1 overflow-hidden rounded-md bg-ui-surface text-sm shadow-lg"
        >
          {status === 'error' ? (
            <li className="px-3 py-2 text-ui-muted">Search unavailable</li>
          ) : (
            results.map((place, index) => (
              <li
                key={place.id}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(place)}
                className={`cursor-pointer px-3 py-1.5 ${index === active ? 'bg-ui-hover' : 'hover:bg-ui-hover'}`}
              >
                <div className="text-ui-ink">{place.name}</div>
                {place.detail && <div className="text-xs text-ui-muted">{place.detail}</div>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
