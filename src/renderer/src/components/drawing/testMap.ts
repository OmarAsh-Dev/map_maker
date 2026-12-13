import { vi } from 'vitest'

type Handler = (event: unknown) => void

/** A fake MapLibre map for interaction tests: 1 px = 0.0001° from (31, 30), y down. */
export function fakeInteractionMap() {
  const handlers = new Map<string, Set<Handler>>()
  const container = document.createElement('div')
  const canvas = document.createElement('div')
  container.appendChild(canvas)
  document.body.appendChild(container)
  const unproject = ([x, y]: [number, number]) => ({ lng: 31 + x * 0.0001, lat: 30 - y * 0.0001 })
  const project = ([lng, lat]: [number, number]) => ({ x: (lng - 31) / 0.0001, y: (30 - lat) / 0.0001 })
  const map = {
    on: vi.fn((type: string, fn: Handler) => {
      if (!handlers.has(type)) handlers.set(type, new Set())
      handlers.get(type)!.add(fn)
    }),
    off: vi.fn((type: string, fn: Handler) => { handlers.get(type)?.delete(fn) }),
    project,
    unproject,
    getContainer: () => container,
    getCanvasContainer: () => canvas,
    isStyleLoaded: () => false,
    getStyle: () => ({ layers: [], sources: {} }),
    getLayer: () => undefined,
    getSource: () => undefined,
    querySourceFeatures: vi.fn(() => []),
    queryRenderedFeatures: vi.fn(() => [] as unknown[]),
    dragPan: { enable: vi.fn(), disable: vi.fn(), isEnabled: () => true },
    doubleClickZoom: { enable: vi.fn(), disable: vi.fn(), isEnabled: () => true },
    fire(type: string, x = 0, y = 0, extra: Record<string, unknown> = {}) {
      const event = {
        type,
        point: { x, y },
        lngLat: unproject([x, y]),
        originalEvent: { altKey: false, shiftKey: false, button: 0, preventDefault: vi.fn(), ...extra },
        preventDefault: vi.fn(),
      }
      for (const fn of [...(handlers.get(type) ?? [])]) fn(event)
    },
    remove: () => container.remove(),
  }
  return map
}

export type FakeInteractionMap = ReturnType<typeof fakeInteractionMap>
