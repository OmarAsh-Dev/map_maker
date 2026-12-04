import { useEffect, useId, useState } from 'react'
import type { UpdateStatus } from '../../../main/updateController'
import { useExportStore } from '../stores/exportStore'

function describeStatus(status: UpdateStatus): string {
  switch (status.state) {
    case 'checking': return 'Checking GitHub for updates…'
    case 'downloading': return `Downloading Map Maker ${status.version}…`
    case 'ready': return `Map Maker ${status.version} is ready to install.`
    case 'up-to-date': return 'Map Maker is up to date.'
    case 'installing': return 'Restarting to install the update…'
    case 'error': return 'The update could not be completed. Try checking again.'
    default: return 'Check GitHub for a new version of Map Maker.'
  }
}

export default function UpdateControl() {
  const updates = window.api?.updates
  const panelId = useId()
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const exporting = useExportStore((state) => state.exporting)

  useEffect(() => {
    if (!updates) return
    let listening = true
    let receivedStatus = false
    const unsubscribe = updates.onStatus((next) => {
      receivedStatus = true
      setStatus(next)
    })
    void updates.getStatus().then((initial) => {
      if (listening && !receivedStatus) setStatus(initial)
    }).catch(() => {
      if (listening && !receivedStatus) setStatus({ state: 'error' })
    })
    return () => {
      listening = false
      unsubscribe()
    }
  }, [updates])

  if (!updates || !status || status.state === 'unsupported') return null

  const ready = status.state === 'ready'
  const busy = status.state === 'checking' || status.state === 'downloading' || status.state === 'installing'

  async function check() {
    setActionError(null)
    try {
      await updates?.check()
    } catch {
      setActionError('Could not check for updates. Try again.')
    }
  }

  async function restart() {
    setActionError(null)
    try {
      if (await updates?.install()) return
      setActionError('Wait for any export to finish, then try installing again.')
    } catch {
      setActionError('Could not start the update. Try again.')
    }
  }

  return (
    <div className="relative" onKeyDown={(event) => {
      if (event.key === 'Escape') setOpen(false)
    }}>
      <button
        type="button"
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`rounded-md px-3 py-1.5 text-sm font-medium shadow ${ready
          ? 'bg-ui-primary text-white hover:bg-ui-primary-hover'
          : 'bg-ui-surface text-ui-ink hover:bg-ui-hover'}`}
      >
        {ready ? 'Update ready' : 'Updates'}
      </button>
      <section
        id={panelId}
        hidden={!open}
        aria-label="App updates"
        className="absolute right-0 top-full mt-2 w-64 rounded-lg border border-ui-line bg-ui-surface p-3 text-sm text-ui-ink shadow-lg"
      >
        <p role="status">{describeStatus(status)}</p>
        {status.state === 'downloading' && (
          <progress className="mt-2 w-full accent-ui-primary" aria-label="Update download progress" max={100} value={status.percent} />
        )}
        {ready && (
          <p className="mt-2 text-xs text-ui-muted">
            {exporting ? 'Finish or cancel your export before restarting.' : 'Save any map style changes as a preset before restarting.'}
          </p>
        )}
        {actionError && <p role="alert" className="mt-2 text-xs text-ui-danger-ink">{actionError}</p>}
        {!busy && (
          <button
            type="button"
            disabled={ready && exporting}
            onClick={() => void (ready ? restart() : check())}
            className="mt-3 rounded-md bg-ui-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-ui-primary-hover disabled:opacity-40"
          >
            {ready ? 'Restart and install' : 'Check for updates'}
          </button>
        )}
      </section>
    </div>
  )
}
