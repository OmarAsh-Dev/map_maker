import { CONTROL_SECTIONS } from '../../lib/drawings/controls'

/** Every tool's mouse actions and keys, shown in the sidebar's Controls tab. */
export default function ControlsGuide() {
  return (
    <section aria-label="Controls" className="space-y-4 p-3">
      {CONTROL_SECTIONS.map(({ title, items }) => (
        <div key={title}>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ui-muted">{title}</h3>
          <dl className="space-y-1 text-sm">
            {items.map(({ keys, action }) => (
              <div key={keys + action} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                <dt className="font-medium text-ui-ink">{keys}</dt>
                <dd className="text-ui-muted">{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  )
}
