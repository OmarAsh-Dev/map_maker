import { useState } from 'react'
import { ICONS, searchIcons, type IconName } from '../../lib/markers/icons'

interface IconPickerProps {
  value: IconName | null
  onPick: (icon: IconName | null) => void
  allowNone?: boolean
}

export default function IconPicker({ value, onPick, allowNone = false }: IconPickerProps) {
  const [query, setQuery] = useState('')
  const results = searchIcons(query)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <input
          type="search"
          aria-label="Search icons"
          placeholder="Search icons…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-full rounded border border-ui-edge bg-ui-field px-2 py-1 text-xs text-ui-ink"
        />
        {allowNone && (
          <button
            type="button"
            aria-pressed={value === null}
            onClick={() => onPick(null)}
            className={`shrink-0 rounded border px-2 py-1 text-xs ${
              value === null
                ? 'border-ui-primary bg-ui-primary/15 text-ui-ink'
                : 'border-ui-edge bg-ui-field text-ui-muted hover:border-ui-primary'
            }`}
          >
            No icon
          </button>
        )}
      </div>
      <div className="grid max-h-36 grid-cols-6 gap-1 overflow-y-auto rounded border border-ui-line bg-ui-field/50 p-1">
        {results.map((name) => {
          const icon = ICONS[name]
          const selected = value === name
          return (
            <button
              key={name}
              type="button"
              aria-label={icon.label}
              title={icon.label}
              aria-pressed={selected}
              onClick={() => onPick(name)}
              className={`flex h-7 items-center justify-center rounded border ${
                selected
                  ? 'border-ui-primary bg-ui-primary/20 text-ui-ink'
                  : 'border-transparent text-ui-ink hover:border-ui-edge hover:bg-ui-hover'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                width={15}
                height={15}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {icon.svg.map((d, i) => (
                  <path key={i} d={d} />
                ))}
              </svg>
            </button>
          )
        })}
        {results.length === 0 && (
          <p className="col-span-6 py-2 text-center text-xs text-ui-muted">No matching icons</p>
        )}
      </div>
    </div>
  )
}
