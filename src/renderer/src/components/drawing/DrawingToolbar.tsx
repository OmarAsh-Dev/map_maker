import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { canRoute } from '../../lib/drawings/routing'
import { isTypingTarget } from '../../lib/drawings/keys'
import { TOOL_GROUPS, TOOL_KEYS } from '../../lib/drawings/controls'
import { useDrawingStore } from '../../stores/drawingStore'
import type { Tool } from '../../stores/drawingStore'
import { useMapStore } from '../../stores/mapStore'

const HOLD_MS = 300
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
const BY_TOOL = Object.fromEntries(TOOLS.map((entry) => [entry.tool, entry])) as Record<Tool, (typeof TOOLS)[number]>
type GroupId = (typeof TOOL_GROUPS)[number]['id']

export default function DrawingToolbar() {
  const active = useDrawingStore((state) => state.tool)
  const setTool = useDrawingStore((state) => state.setTool)
  const routable = canRoute(useMapStore((state) => state.style))
  const openGuide = () => useDrawingStore.getState().showControls()
  const [lastUsed, setLastUsed] = useState<Record<string, Tool>>({})
  const [menu, setMenu] = useState<GroupId | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)

  // Remember the tool each group last used, however it was picked (button, menu or key).
  useEffect(() => {
    const group = TOOL_GROUPS.find(({ tools }) => tools.includes(active))
    if (group) setLastUsed((prev) => (prev[group.id] === active ? prev : { ...prev, [group.id]: active }))
  }, [active])

  useEffect(() => {
    if (!menu) return
    function onPointerDown(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [menu])

  useEffect(() => () => clearTimeout(holdTimer.current), [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
      if (isTypingTarget(event.target)) return
      // '؟' is what Shift+/ types on an Arabic keyboard.
      if (event.key === '?' || event.key === '؟' || (event.code === 'Slash' && event.shiftKey)) {
        event.preventDefault()
        useDrawingStore.getState().showControls()
        return
      }
      if (event.key === 'Escape') {
        if (menu) {
          setMenu(null)
          return
        }
        if (useDrawingStore.getState().tool !== 'select') setTool('select')
        return
      }
      // The physical key too, so the keys work on other keyboard layouts (e.g. Arabic).
      const match = TOOLS.find(({ key }) => key === event.key.toLowerCase() || event.code === `Key${key.toUpperCase()}`)
      if (!match || (match.tool === 'route' && !routable)) return
      setTool(match.tool)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setTool, routable, menu])

  function pick(tool: Tool) {
    setTool(tool)
    setMenu(null)
  }

  return (
    <div ref={root} role="toolbar" aria-label="Drawing tools"
      className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-stretch gap-1 rounded-lg bg-ui-surface p-1.5 shadow">
      {TOOL_GROUPS.map((group, index) => {
        const shown = BY_TOOL[group.tools.includes(active) ? active : lastUsed[group.id] ?? group.tools[0]]
        const pressed = group.tools.includes(active)
        const multi = group.tools.length > 1
        const disabled = shown.tool === 'route' && !routable
        return (
          <div key={group.id} className={`relative flex ${index === 1 ? 'ml-1 border-l border-ui-line pl-2' : ''}`}>
            <button
              type="button"
              aria-label={shown.label}
              aria-pressed={pressed}
              disabled={disabled}
              title={disabled ? ROUTE_DISABLED : `${shown.label} (${shown.key.toUpperCase()})`}
              onPointerDown={() => {
                held.current = false
                if (!multi) return
                clearTimeout(holdTimer.current)
                holdTimer.current = setTimeout(() => {
                  held.current = true
                  setMenu(group.id)
                }, HOLD_MS)
              }}
              onPointerUp={() => clearTimeout(holdTimer.current)}
              onPointerLeave={() => clearTimeout(holdTimer.current)}
              onContextMenu={(event) => {
                if (!multi) return
                event.preventDefault()
                setMenu(group.id)
              }}
              onClick={() => {
                if (held.current) {
                  held.current = false
                  return
                }
                setMenu(null)
                setTool(shown.tool)
              }}
              className={`relative flex h-10 w-12 flex-col items-center justify-center gap-0.5 rounded ${
                pressed ? 'bg-ui-primary text-white' : 'text-ui-ink hover:bg-ui-hover'
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {shown.icon}
              <span className="text-[10px] leading-none">{group.label}</span>
            </button>
            {multi && (
              <button
                type="button"
                aria-label={`More ${group.label} tools`}
                aria-haspopup="menu"
                aria-expanded={menu === group.id}
                onClick={() => setMenu(menu === group.id ? null : group.id)}
                className="absolute bottom-0.5 right-0.5 flex h-3 w-3 items-center justify-center rounded-sm text-[8px] leading-none text-current opacity-70 hover:opacity-100"
              >
                <svg viewBox="0 0 8 8" className="h-2 w-2" aria-hidden="true"><path d="M7 1v6H1z" fill="currentColor" /></svg>
              </button>
            )}
            {menu === group.id && (
              <div role="menu" aria-label={`${group.label} tools`}
                className="absolute bottom-full left-0 mb-2 flex min-w-44 flex-col rounded-lg bg-ui-surface p-1 shadow">
                {group.tools.map((tool) => {
                  const item = BY_TOOL[tool]
                  const itemDisabled = tool === 'route' && !routable
                  return (
                    <button
                      key={tool}
                      type="button"
                      role="menuitemradio"
                      aria-checked={shown.tool === tool}
                      disabled={itemDisabled}
                      title={itemDisabled ? ROUTE_DISABLED : undefined}
                      onClick={() => pick(tool)}
                      className={`flex items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${
                        shown.tool === tool ? 'bg-ui-hover font-semibold' : ''
                      } text-ui-ink hover:bg-ui-hover disabled:cursor-not-allowed disabled:opacity-40`}
                    >
                      {item.icon}
                      <span className="flex-1">{item.label}</span>
                      <kbd className="text-xs opacity-60">{item.key.toUpperCase()}</kbd>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
      <button type="button" aria-label="Controls (?)" title="Controls (?)" onClick={openGuide}
        className="ml-1 flex h-10 w-12 flex-col items-center justify-center gap-0.5 rounded border-l border-ui-line text-ui-ink hover:bg-ui-hover">
        <span className="text-sm font-semibold leading-none">?</span>
        <span className="text-[10px] leading-none">Keys</span>
      </button>
    </div>
  )
}
