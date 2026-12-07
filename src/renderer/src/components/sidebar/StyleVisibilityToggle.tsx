import { useMapStore } from '../../stores/mapStore'

interface Props {
  feature: 'Labels' | 'Strokes'
}

export default function StyleVisibilityToggle({ feature }: Props) {
  const isLabels = feature === 'Labels'
  const hidden = useMapStore((state) => isLabels ? state.labelsHidden : state.strokesHidden)
  const setHidden = useMapStore((state) => isLabels ? state.setLabelsHidden : state.setStrokesHidden)
  const hasStyle = useMapStore((state) => state.style !== null)
  return (
    <label className="flex cursor-pointer items-center justify-between border-b border-ui-line px-3 py-2 text-sm font-medium text-ui-ink">
      <span>{feature}</span>
      <input
        type="checkbox"
        aria-label={`Show ${feature.toLowerCase()}`}
        checked={!hidden}
        disabled={!hasStyle}
        onChange={(event) => setHidden(!event.target.checked)}
      />
    </label>
  )
}
