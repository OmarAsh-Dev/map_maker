import { create } from 'zustand'
import type { StoreApi, UseBoundStore } from 'zustand'
import type { Drawing, DrawingKind } from '../lib/drawings/model'

export type Tool = 'select' | 'text' | 'curvedText' | 'pin' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'route'
export type SidebarTab = 'style' | 'draw' | 'controls'

const MAX_HISTORY = 100

export interface DrawingStore {
  /** Index 0 is the topmost drawing. */
  drawings: Drawing[]
  selectedId: string | null
  tool: Tool
  sidebarTab: SidebarTab
  /** Counts requests to show the controls guide, so a collapsed sidebar can open for each one. */
  controlsRequests: number
  lastStyles: Partial<Record<DrawingKind, Drawing['style']>>
  revision: number
  savedRevision: number
  past: Drawing[][]
  future: Drawing[][]
  setTool(tool: Tool): void
  setSidebarTab(tab: SidebarTab): void
  /** Shows the controls guide (the ? key or button). */
  showControls(): void
  select(id: string | null): void
  add(drawing: Drawing): void
  update(id: string, patch: Partial<Drawing>, opts?: { transient?: boolean }): void
  /** Records the current drawings as one undo step, before a gesture of transient updates. */
  checkpoint(): void
  remove(id: string): void
  move(id: string, toIndex: number): void
  undo(): void
  redo(): void
  replaceAll(drawings: Drawing[]): void
  /** revision: the revision that was written (edits made while saving stay unsaved). */
  markSaved(revision?: number): void
  isDirty(): boolean
}

export const useDrawingStore: UseBoundStore<StoreApi<DrawingStore>> = create<DrawingStore>()((set, get) => {
  /** Applies a change that is one undo step. */
  function commit(drawings: Drawing[], extra: Partial<DrawingStore> = {}): void {
    const { past, drawings: previous, revision } = get()
    set({
      drawings,
      past: [...past, previous].slice(-MAX_HISTORY),
      future: [],
      revision: revision + 1,
      ...extra,
    })
  }

  function keepSelection(drawings: Drawing[]): string | null {
    const { selectedId } = get()
    return selectedId !== null && drawings.some((d) => d.id === selectedId) ? selectedId : null
  }

  return {
    drawings: [],
    selectedId: null,
    tool: 'select',
    sidebarTab: 'style',
    controlsRequests: 0,
    lastStyles: {},
    revision: 0,
    savedRevision: 0,
    past: [],
    future: [],
    // Picking a tool shows the Draw tab, unless the Controls tab is open: it's read while drawing.
    setTool: (tool) =>
      set(tool === 'select' ? { tool } : {
        tool, selectedId: null, sidebarTab: get().sidebarTab === 'controls' ? 'controls' : 'draw',
      }),
    setSidebarTab: (tab) => set({ sidebarTab: tab }),
    showControls: () => set({ sidebarTab: 'controls', controlsRequests: get().controlsRequests + 1 }),
    select: (id) => set(id === null ? { selectedId: null } : { selectedId: id, sidebarTab: 'draw' }),
    add: (drawing) => {
      commit([drawing, ...get().drawings], {
        selectedId: drawing.id,
        lastStyles: { ...get().lastStyles, [drawing.kind]: drawing.style },
      })
    },
    update: (id, patch, opts) => {
      let changedStyle: { kind: DrawingKind; style: Drawing['style'] } | null = null
      const drawings = get().drawings.map((drawing) => {
        if (drawing.id !== id) return drawing
        const next = { ...drawing, ...patch } as Drawing
        if (patch.style) changedStyle = { kind: next.kind, style: next.style }
        return next
      })
      const extra: Partial<DrawingStore> = {}
      if (changedStyle) {
        const { kind, style } = changedStyle as { kind: DrawingKind; style: Drawing['style'] }
        extra.lastStyles = { ...get().lastStyles, [kind]: style }
      }
      if (opts?.transient) set({ drawings, revision: get().revision + 1, ...extra })
      else commit(drawings, extra)
    },
    checkpoint: () => {
      const { past, drawings } = get()
      set({ past: [...past, drawings].slice(-MAX_HISTORY), future: [] })
    },
    remove: (id) => {
      const drawings = get().drawings.filter((d) => d.id !== id)
      commit(drawings, { selectedId: get().selectedId === id ? null : get().selectedId })
    },
    move: (id, toIndex) => {
      const drawings = [...get().drawings]
      const from = drawings.findIndex((d) => d.id === id)
      if (from < 0) return
      const [drawing] = drawings.splice(from, 1)
      drawings.splice(Math.max(0, Math.min(toIndex, drawings.length)), 0, drawing)
      commit(drawings)
    },
    undo: () => {
      const { past, future, drawings, revision } = get()
      if (past.length === 0) return
      const previous = past[past.length - 1]
      set({ drawings: previous, past: past.slice(0, -1), future: [drawings, ...future], revision: revision + 1 })
      set({ selectedId: keepSelection(previous) })
    },
    redo: () => {
      const { past, future, drawings, revision } = get()
      if (future.length === 0) return
      const next = future[0]
      set({ drawings: next, past: [...past, drawings], future: future.slice(1), revision: revision + 1 })
      set({ selectedId: keepSelection(next) })
    },
    replaceAll: (drawings) => {
      const revision = get().revision + 1
      set({ drawings, past: [], future: [], selectedId: null, revision, savedRevision: revision })
    },
    markSaved: (revision) => set({ savedRevision: revision ?? get().revision }),
    isDirty: () => get().revision !== get().savedRevision,
  }
})
