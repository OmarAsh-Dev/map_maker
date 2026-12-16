import { useEffect } from 'react'
import { CONTROL_SECTIONS } from '../../lib/drawings/controls'

/** A list of every tool's mouse actions and keys. Esc or Close closes it. */
export default function ControlsGuide({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Controls" onClick={(event) => event.stopPropagation()}
        className="max-h-[85vh] w-[min(46rem,92vw)] overflow-y-auto rounded-lg bg-ui-surface p-4 text-ui-ink shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Controls</h2>
          <button type="button" onClick={onClose}
            className="rounded px-2 py-0.5 text-sm text-ui-muted hover:bg-ui-hover">Close</button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {CONTROL_SECTIONS.map(({ title, items }) => (
            <section key={title}>
              <h3 className="mb-1 text-sm font-semibold">{title}</h3>
              <dl className="space-y-0.5 text-xs">
                {items.map(({ keys, action }) => (
                  <div key={keys + action} className="flex justify-between gap-3">
                    <dt className="text-ui-muted">{keys}</dt>
                    <dd className="text-right">{action}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
