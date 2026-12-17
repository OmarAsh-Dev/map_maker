import { useState } from 'react'
import { displayName } from '../../lib/drawings/model'
import type { Drawing, DrawingKind } from '../../lib/drawings/model'
import { unroutedMessage } from '../../lib/drawings/routing'
import { useDrawingStore } from '../../stores/drawingStore'
import DrawingStylePanel from './DrawingStylePanel'

const KIND_ICONS: Record<DrawingKind, string> = {
  text: 'T',
  curvedText: '⌒',
  pin: '📍',
  line: '╱',
  polygon: '▱',
  rectangle: '▭',
  circle: '◯',
  route: '↝',
}

function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      {visible ? <circle cx="12" cy="12" r="3" /> : <path d="M4 4l16 16" />}
    </svg>
  )
}

function RenameInput({ drawing, onDone }: { drawing: Drawing; onDone: () => void }) {
  const name = displayName(drawing)
  const [value, setValue] = useState(name)
  const update = useDrawingStore((state) => state.update)
  function commit() {
    const next = value.trim()
    if (next && next !== name) update(drawing.id, { name: next, named: true })
    onDone()
  }
  return (
    <input
      autoFocus
      aria-label={`Rename ${name}`}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        if (event.key === 'Escape') {
          event.preventDefault()
          onDone()
        }
      }}
      className="min-w-0 flex-1 rounded border border-ui-edge bg-ui-field px-1 text-sm"
    />
  )
}

export default function DrawingsPanel() {
  const drawings = useDrawingStore((state) => state.drawings)
  const selectedIds = useDrawingStore((state) => state.selectedIds)
  const { select, toggleSelected, update, move } = useDrawingStore.getState()
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  if (drawings.length === 0) {
    return <p className="p-3 text-sm text-ui-muted">Pick a tool below the map to start drawing.</p>
  }

  return (
    <div className="flex flex-col">
      <h2 className="px-3 pt-3 text-xs font-medium uppercase tracking-wide text-ui-muted">Drawings</h2>
      <div role="listbox" aria-label="Drawings" className="flex flex-col gap-1 p-2">
        {drawings.map((drawing, index) => {
          const name = displayName(drawing)
          const warning = drawing.kind === 'route' ? unroutedMessage(drawing.legs) : null
          const selected = selectedIds.includes(drawing.id)
          return (
            <div
              key={drawing.id}
              role="option"
              aria-selected={selected}
              draggable={renamingId !== drawing.id}
              onDragStart={(event) => {
                setDragId(drawing.id)
                event.dataTransfer.setData('text/plain', drawing.id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(event) => {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
              }}
              onDrop={(event) => {
                event.preventDefault()
                const id = dragId ?? event.dataTransfer.getData('text/plain')
                if (id && id !== drawing.id) move(id, index)
                setDragId(null)
              }}
              onClick={(event) => {
                if (event.shiftKey || event.ctrlKey || event.metaKey) toggleSelected(drawing.id)
                else select(drawing.id)
              }}
              onDoubleClick={() => setRenamingId(drawing.id)}
              className={`flex items-center gap-2 rounded px-2 py-1 text-sm text-ui-ink ${
                selected ? 'bg-ui-hover outline outline-1 outline-ui-primary' : 'hover:bg-ui-hover'
              } ${drawing.hidden ? 'opacity-50' : ''}`}
            >
              <span aria-hidden="true" className="w-4 text-center">{KIND_ICONS[drawing.kind]}</span>
              {renamingId === drawing.id
                ? <RenameInput drawing={drawing} onDone={() => setRenamingId(null)} />
                : <span className="min-w-0 flex-1 truncate">{name}</span>}
              {warning && <span title={warning} className="text-amber-500" aria-label={warning}>⚠</span>}
              <button
                type="button"
                aria-label={`${drawing.hidden ? 'Show' : 'Hide'} ${name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  update(drawing.id, { hidden: !drawing.hidden })
                }}
                className="rounded p-0.5 text-ui-muted hover:text-ui-ink"
              >
                <EyeIcon visible={!drawing.hidden} />
              </button>
            </div>
          )
        })}
      </div>
      <DrawingStylePanel />
    </div>
  )
}
