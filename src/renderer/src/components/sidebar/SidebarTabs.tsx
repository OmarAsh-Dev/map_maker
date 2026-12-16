import { useDrawingStore } from '../../stores/drawingStore'
import type { SidebarTab } from '../../stores/drawingStore'

const TABS: { id: SidebarTab; label: string; panel: string }[] = [
  { id: 'style', label: 'Style', panel: 'map-settings' },
  { id: 'draw', label: 'Draw', panel: 'drawings-panel' },
  { id: 'controls', label: 'Controls', panel: 'controls-panel' },
]

export default function SidebarTabs() {
  const tab = useDrawingStore((state) => state.sidebarTab)
  const setTab = useDrawingStore((state) => state.setSidebarTab)
  return (
    <div role="tablist" aria-label="Sidebar" className="flex shrink-0 gap-1 border-b border-ui-line bg-ui-field p-1.5">
      {TABS.map(({ id, label, panel }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`sidebar-tab-${id}`}
          aria-selected={tab === id}
          aria-controls={panel}
          onClick={() => setTab(id)}
          className={`flex-1 rounded px-2 py-1 text-sm font-medium ${
            tab === id ? 'bg-ui-primary text-white' : 'text-ui-ink hover:bg-ui-hover'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
