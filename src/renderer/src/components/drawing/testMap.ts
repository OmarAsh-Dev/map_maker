import { vi } from 'vitest'

type Handler = (event: unknown) => void

/** A fake MapLibre map for interaction tests: 1 px = 0.0001° from (31, 30), y down. */
export function fakeInteractionMap() {
  const handlers = new Map<string, Set<Handler>>()
  const sources = new Map<string, { data: { features: unknown[] }; setData: (data: { features: unknown[] }) => void }>()
  const layers: { id: string }[] = []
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
    getZoom: () => 0,
    getBearing: () => 0,
    panBy: vi.fn(),
    getContainer: () => container,
    getCanvasContainer: () => canvas,
    getCanvas: () => canvas,
    // Tiles are always "loading": drawing code must not wait for isStyleLoaded().
    isStyleLoaded: () => false,
    getStyle: () => ({ layers: [...layers], sources: Object.fromEntries([...sources.keys()].map((id) => [id, {}])) }),
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string, spec: { data: { features: unknown[] } }) => {
      const source = { data: spec.data, setData(data: { features: unknown[] }) { source.data = data } }
      sources.set(id, source)
    }),
    addLayer: vi.fn((layer: { id: string }) => { layers.push(layer) }),
    removeLayer: vi.fn((id: string) => { layers.splice(layers.findIndex((layer) => layer.id === id), 1) }),
    moveLayer: vi.fn(),
    setGlyphs: vi.fn(),
    removeSource: vi.fn((id: string) => { sources.delete(id) }),
    querySourceFeatures: vi.fn(() => []),
    queryRenderedFeatures: vi.fn((_box?: unknown, _options?: unknown): unknown[] => []),
    dragPan: { enable: vi.fn(), disable: vi.fn(), isEnabled: () => true },
    doubleClickZoom: { enable: vi.fn(), disable: vi.fn(), isEnabled: () => true },
    boxZoom: { enable: vi.fn(), disable: vi.fn(), isEnabled: () => true },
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
