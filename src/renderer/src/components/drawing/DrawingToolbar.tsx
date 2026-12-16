import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { canRoute } from '../../lib/drawings/routing'
import { isTypingTarget } from '../../lib/drawings/keys'
import { TOOL_KEYS } from '../../lib/drawings/controls'
import ControlsGuide from './ControlsGuide'
import { useDrawingStore } from '../../stores/drawingStore'
import type { Tool } from '../../stores/drawingStore'
import { useMapStore } from '../../stores/mapStore'

const ROUTE_DISABLED = 'Routes need a map basemap'

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

const ICONS: Record<Tool, ReactNode> = {
  select: <Icon><path d="M5 3l14 8-6 2-2 6z" /></Icon>,
  text: <Icon><path d="M5 5h14M12 5v14" /></Icon>,
  curvedText: <Icon><path d="M4 17c3-7 13-7 16 0" /><path d="M9 9.5l1 3M15 9.5l-1 3" /></Icon>,
  pin: <Icon><path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z" /><circle cx="12" cy="10" r="2" /></Icon>,
  line: <Icon><path d="M5 19L19 5" /></Icon>,
  polygon: <Icon><path d="M12 3l8 6-3 11H7L4 9z" /></Icon>,
  rectangle: <Icon><rect x="4" y="6" width="16" height="12" rx="1" /></Icon>,
  circle: <Icon><circle cx="12" cy="12" r="8" /></Icon>,
  route: <Icon><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6" /></Icon>,
}

const TOOLS = TOOL_KEYS.map((entry) => ({ ...entry, icon: ICONS[entry.tool] }))

export default function DrawingToolbar() {
  const active = useDrawingStore((state) => state.tool)
  const setTool = useDrawingStore((state) => state.setTool)
  const routable = canRoute(useMapStore((state) => state.style))
  const [guideOpen, setGuideOpen] = useState(false)
  const guideOpenRef = useRef(false)
  guideOpenRef.current = guideOpen
  const closeGuide = useCallback(() => setGuideOpen(false), [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
      if (isTypingTarget(event.target)) return
      // The guide takes the keys while it is open (it closes itself on Esc).
      if (guideOpenRef.current) return
      // '؟' is what Shift+/ types on an Arabic keyboard.
      if (event.key === '?' || event.key === '؟' || (event.code === 'Slash' && event.shiftKey)) {
        event.preventDefault()
        setGuideOpen(true)
        return
      }
      if (event.key === 'Escape') {
        if (useDrawingStore.getState().tool !== 'select') setTool('select')
        return
      }
      const match = TOOLS.find(({ key }) => key === event.key.toLowerCase())
      if (!match || (match.tool === 'route' && !routable)) return
      setTool(match.tool)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setTool, routable])

  return (
    <div role="toolbar" aria-label="Drawing tools"
      className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 gap-1 rounded-lg bg-ui-surface p-1.5 shadow">
      {guideOpen && <ControlsGuide onClose={closeGuide} />}
      {TOOLS.map(({ tool, label, key, icon }) => {
        const disabled = tool === 'route' && !routable
        return (
          <button
            key={tool}
            type="button"
            aria-label={label}
            aria-pressed={active === tool}
            disabled={disabled}
            title={disabled ? ROUTE_DISABLED : `${label} (${key.toUpperCase()})`}
            onClick={() => setTool(tool)}
            className={`flex h-8 w-8 items-center justify-center rounded ${
              active === tool ? 'bg-ui-primary text-white' : 'text-ui-ink hover:bg-ui-hover'
            } disabled:cursor-not-allowed disabled:opacity-40`}
          >
            {icon}
          </button>
        )
      })}
      <button type="button" aria-label="Controls (?)" title="Controls (?)" onClick={() => setGuideOpen(true)}
        className="flex h-8 w-8 items-center justify-center rounded text-sm font-semibold text-ui-ink hover:bg-ui-hover">
        ?
      </button>
    </div>
  )
}
