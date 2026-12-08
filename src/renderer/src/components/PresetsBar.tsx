import { useCallback, useEffect, useState } from 'react'
import type { StyleSpecification } from 'maplibre-gl'
import type { PresetMeta } from '../../../preload'
import { useMapStore } from '../stores/mapStore'

const presetButton = 'h-7 shrink-0 rounded border border-ui-edge px-2 text-xs text-ui-ink hover:bg-ui-hover disabled:opacity-40'

function hasApi(): boolean {
  return typeof window !== 'undefined' && typeof window.api !== 'undefined'
}

export default function PresetsBar() {
  const [name, setName] = useState('')
  const [presets, setPresets] = useState<PresetMeta[]>([])
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null)
  const hasStyle = useMapStore((state) => state.style !== null)

  const refresh = useCallback(async () => {
    if (!hasApi()) return
    setPresets(await window.api.listPresets())
  }, [])

  useEffect(() => {
    void refresh().catch(() => setFeedback({ text: 'Could not open the saved presets.', error: true }))
  }, [refresh])

  async function runPresetAction(action: () => Promise<void>) {
    if (!hasApi() || busy) return
    setBusy(true)
    setFeedback(null)
    try {
      await action()
    } catch (error) {
      const text = error instanceof Error
        ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
        : 'Could not complete the preset action.'
      setFeedback({ text, error: true })
    } finally {
      setBusy(false)
    }
  }

  function applyPreset(raw: string) {
    useMapStore.getState().presetLoaded(JSON.parse(raw) as StyleSpecification)
  }

  const handleSave = () => {
    const style = useMapStore.getState().style
    const trimmed = name.trim()
    if (!style || !trimmed) return
    return runPresetAction(async () => {
      await window.api.savePreset(trimmed, JSON.stringify(style))
      setName('')
      await refresh()
      setFeedback({ text: `Saved ${trimmed}.` })
    })
  }

  const handleImport = () => runPresetAction(async () => {
    const preset = await window.api.importPreset()
    if (!preset) return
    applyPreset(preset.styleJson)
    await refresh()
    setFeedback({ text: `Imported ${preset.name}.` })
  })

  const handleLoad = (presetName: string) => runPresetAction(async () => {
    const raw = await window.api.loadPreset(presetName)
    if (raw === null) throw new Error('This preset no longer exists.')
    applyPreset(raw)
  })

  const handleExport = (presetName: string) => runPresetAction(async () => {
    if (await window.api.exportPreset(presetName)) {
      setFeedback({ text: `Exported ${presetName}.` })
    }
  })

  const handleExportCurrent = () => runPresetAction(async () => {
    const { style } = useMapStore.getState()
    if (style && await window.api.exportCurrentStyle(JSON.stringify(style))) {
      setFeedback({ text: 'Exported the current map style.' })
    }
  })

  const handleDelete = (presetName: string) => runPresetAction(async () => {
    await window.api.deletePreset(presetName)
    await refresh()
  })

  return (
    <section aria-label="Style presets" className="border-b border-ui-line px-3 py-2">
      <div className="flex items-center gap-2">
        <input
          aria-label="Preset name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Preset name"
          className="h-7 min-w-0 flex-1 rounded border border-ui-edge bg-ui-field px-2 text-sm placeholder:text-ui-muted"
        />
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!hasStyle || name.trim().length === 0 || busy}
          className="h-7 shrink-0 rounded bg-ui-secondary px-2.5 text-xs font-medium text-white hover:bg-ui-secondary-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          Save preset
        </button>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => void handleImport()} disabled={busy || !hasApi()} className={presetButton}>
          Import JSON
        </button>
        <button
          type="button"
          onClick={() => void handleExportCurrent()}
          disabled={busy || !hasStyle || !hasApi()}
          className={presetButton}
        >
          Export style JSON
        </button>
      </div>
      {presets.length > 0 && (
        <ul className="mt-2 space-y-1">
          {presets.map((preset) => (
            <li key={preset.name} className="flex items-center gap-1.5 text-sm text-ui-ink">
              <span title={preset.name} className="min-w-0 flex-1 truncate">{preset.name}</span>
              <button
                type="button"
                aria-label={`Load preset ${preset.name}`}
                onClick={() => void handleLoad(preset.name)}
                disabled={busy}
                className={presetButton}
              >
                Load
              </button>
              <button
                type="button"
                aria-label={`Export preset ${preset.name}`}
                onClick={() => void handleExport(preset.name)}
                disabled={busy}
                className={presetButton}
              >
                Export JSON
              </button>
              <button
                type="button"
                aria-label={`Delete preset ${preset.name}`}
                onClick={() => void handleDelete(preset.name)}
                disabled={busy}
                className="h-7 shrink-0 rounded border border-ui-edge px-2 text-xs text-ui-danger-ink hover:bg-ui-danger-wash disabled:opacity-40"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {feedback && (
        <p role={feedback.error ? 'alert' : 'status'} className={`mt-2 break-words text-xs ${feedback.error ? 'text-ui-danger-ink' : 'text-ui-muted'}`}>
          {feedback.text}
        </p>
      )}
    </section>
  )
}
