import { create } from 'zustand'
import type { StoreApi, UseBoundStore } from 'zustand'
import type { Drawing, DrawingKind } from '../lib/drawings/model'

export type Tool = 'select' | 'text' | 'curvedText' | 'pin' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'route'
export type SidebarTab = 'style' | 'draw' | 'controls'

const MAX_HISTORY = 100

export interface DrawingStore {
  /** Index 0 is the topmost drawing. */
  drawings: Drawing[]
  selectedIds: string[]
  selectedId: string | null
  clipboard: Drawing[]
  /** The text or curved text open in the on-map editor. */
  editingTextId: string | null
  /** True while the pointer is down on a drawing, a handle or a selection box drag. */
  dragging: boolean
  tool: Tool
  sidebarTab: SidebarTab
  /** Counts requests to show the controls guide, so a collapsed sidebar can open for each one. */
  controlsRequests: number
  lastStyles: Partial<Record<DrawingKind, Drawing['style']>>
  revision: number
  savedRevision: number
  past: Drawing[][]
  future: Drawing[][]
  pastSelections: string[][]
  futureSelections: string[][]
  setTool(tool: Tool): void
  setSidebarTab(tab: SidebarTab): void
  /** Shows the controls guide (the ? key or button). */
  showControls(): void
  select(id: string | null): void
  toggleSelected(id: string): void
  selectMany(ids: string[]): void
  copy(): void
  /** Opens the on-map editor on a text or curved text drawing; null closes it. */
  editText(id: string | null): void
  setDragging(on: boolean): void
  add(drawing: Drawing): void
  addMany(drawings: Drawing[]): void
  update(id: string, patch: Partial<Drawing>, opts?: { transient?: boolean }): void
  updateMany(next: Drawing[], opts?: { transient?: boolean }): void
  /** Records the current drawings as one undo step, before a gesture of transient updates. */
  checkpoint(): void
  /** Goes back to the last checkpoint and forgets it, leaving nothing to redo (a cancelled gesture). */
  dropCheckpoint(): void
  remove(id: string): void
  removeMany(ids: string[]): void
  move(id: string, toIndex: number): void
  undo(): void
  redo(): void
  replaceAll(drawings: Drawing[]): void
  /** revision: the revision that was written (edits made while saving stay unsaved). */
  markSaved(revision?: number): void
  isDirty(): boolean
}

function selection(selectedIds: string[]) {
  return { selectedIds, selectedId: selectedIds.length === 1 ? selectedIds[0] : null }
}

function restoreSelection(drawings: Drawing[], ids: string[]) {
  const existing = new Set(drawings.map((d) => d.id))
  return selection(ids.filter((id) => existing.has(id)))
}

export const useDrawingStore: UseBoundStore<StoreApi<DrawingStore>> = create<DrawingStore>()((set, get) => {
  function checkpoint() {
    const { past, pastSelections, drawings, selectedIds } = get()
    return {
      past: [...past, drawings].slice(-MAX_HISTORY),
      pastSelections: [...pastSelections, selectedIds].slice(-MAX_HISTORY),
      future: [],
      futureSelections: [],
    }
  }

  /** Applies a change that is one undo step. */
  function commit(drawings: Drawing[], extra: Partial<DrawingStore> = {}): void {
    set({
      drawings,
      ...checkpoint(),
      revision: get().revision + 1,
      ...extra,
    })
  }

  return {
    drawings: [],
    ...selection([]),
    clipboard: [],
    editingTextId: null,
    dragging: false,
    tool: 'select',
    sidebarTab: 'style',
    controlsRequests: 0,
    lastStyles: {},
    revision: 0,
    savedRevision: 0,
    past: [],
    future: [],
    pastSelections: [],
    futureSelections: [],
    // Picking a tool shows the Draw tab, unless the Controls tab is open: it's read while drawing.
    setTool: (tool) =>
      set(tool === 'select' ? { tool } : {
        tool, ...selection([]), sidebarTab: get().sidebarTab === 'controls' ? 'controls' : 'draw',
      }),
    setSidebarTab: (tab) => set({ sidebarTab: tab }),
    showControls: () => set({ sidebarTab: 'controls', controlsRequests: get().controlsRequests + 1 }),
    select: (id) => get().selectMany(id === null ? [] : [id]),
    toggleSelected: (id) => {
      const { selectedIds, selectMany } = get()
      selectMany(selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id])
    },
    selectMany: (ids) => {
      const next = selection([...new Set(ids)])
      set(ids.length ? { ...next, sidebarTab: 'draw' } : next)
    },
    copy: () => {
      const selected = new Set(get().selectedIds)
      set({ clipboard: structuredClone(get().drawings.filter((d) => selected.has(d.id))) })
    },
    editText: (id) => set({ editingTextId: id }),
    setDragging: (on) => { if (get().dragging !== on) set({ dragging: on }) },
    add: (drawing) => get().addMany([drawing]),
    addMany: (drawings) => {
      if (!drawings.length) return
      const lastStyles = { ...get().lastStyles }
      for (const drawing of drawings) lastStyles[drawing.kind] = drawing.style
      commit([...drawings, ...get().drawings], { ...selection(drawings.map((d) => d.id)), lastStyles })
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
    updateMany: (next, opts) => {
      if (!next.length) return
      const replacements = new Map(next.map((d) => [d.id, d]))
      const drawings = get().drawings.map((d) => replacements.get(d.id) ?? d)
      if (opts?.transient) set({ drawings, revision: get().revision + 1 })
      else commit(drawings)
    },
    checkpoint: () => set(checkpoint()),
    dropCheckpoint: () => {
      const { past, pastSelections, revision } = get()
      if (past.length === 0) return
      const previous = past[past.length - 1]
      set({
        drawings: previous,
        ...restoreSelection(previous, pastSelections[past.length - 1]),
        past: past.slice(0, -1),
        pastSelections: pastSelections.slice(0, -1),
        revision: revision + 1,
      })
    },
    remove: (id) => get().removeMany([id]),
    removeMany: (ids) => {
      const removed = new Set(ids)
      const { drawings, selectedIds } = get()
      const remaining = drawings.filter((d) => !removed.has(d.id))
      if (remaining.length !== drawings.length) commit(remaining, restoreSelection(remaining, selectedIds))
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
      const { past, future, pastSelections, futureSelections, selectedIds, drawings, revision } = get()
      if (past.length === 0) return
      const previous = past[past.length - 1]
      set({
        drawings: previous,
        ...restoreSelection(previous, pastSelections[past.length - 1]),
        past: past.slice(0, -1),
        pastSelections: pastSelections.slice(0, -1),
        future: [drawings, ...future],
        futureSelections: [selectedIds, ...futureSelections],
        revision: revision + 1,
      })
    },
    redo: () => {
      const { future, futureSelections, revision } = get()
      if (future.length === 0) return
      const next = future[0]
      set({
        ...checkpoint(),
        drawings: next,
        ...restoreSelection(next, futureSelections[0]),
        future: future.slice(1),
        futureSelections: futureSelections.slice(1),
        revision: revision + 1,
      })
    },
    replaceAll: (drawings) => {
      const revision = get().revision + 1
      set({
        drawings, past: [], future: [], pastSelections: [], futureSelections: [],
        ...selection([]), revision, savedRevision: revision,
      })
    },
    markSaved: (revision) => set({ savedRevision: revision ?? get().revision }),
    isDirty: () => get().revision !== get().savedRevision,
  }
})
