import { useMapStore } from '../../stores/mapStore'

export default function LabelsToggle() {
  const labelsHidden = useMapStore((state) => state.labelsHidden)
  const hasStyle = useMapStore((state) => state.style !== null)
  return (
    <label className="flex cursor-pointer items-center justify-between border-b border-ui-line px-3 py-2 text-sm font-medium text-ui-ink">
      <span>Labels</span>
      <input
        type="checkbox"
        aria-label="Show labels"
        checked={!labelsHidden}
        disabled={!hasStyle}
        onChange={(event) => useMapStore.getState().setLabelsHidden(!event.target.checked)}
      />
    </label>
  )
}
