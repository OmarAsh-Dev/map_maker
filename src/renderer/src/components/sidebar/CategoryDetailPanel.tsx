import type { ReactNode } from 'react'
import { CATEGORY_GROUPS } from '../../lib/categories'
import { MAX_WIDTH_SCALE, MIN_WIDTH_SCALE, readCategory } from '../../lib/styleMap'
import type { Val } from '../../lib/styleMap'
import { useMapStore } from '../../stores/mapStore'

const MIXED_LABEL = 'Mixed'
const NEUTRAL_COLOR = '#ffffff'
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i

function categoryLabelOf(id: string): string {
  for (const group of CATEGORY_GROUPS) {
    if (group.id === id) return group.label
    for (const child of group.children) {
      if (child.id === id) return child.label
    }
  }
  return id
}

function hexColorOf(value: Val<string>): string | null {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value) ? value : null
}

function percentOf(value: Val<number>): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : null
}

function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.75" />
      {!visible && <line x1="4" y1="4" x2="20" y2="20" />}
    </svg>
  )
}

interface SectionProps {
  title: string
  eyeLabel: string
  visible: boolean
  available: boolean
  onToggle: () => void
  children: ReactNode
}

function Section({ title, eyeLabel, visible, available, onToggle, children }: SectionProps) {
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-ui-muted">{title}</h3>
        <button
          type="button"
          aria-label={eyeLabel}
          aria-pressed={!visible}
          disabled={!available}
          className="rounded p-1 text-ui-muted hover:bg-ui-hover hover:text-ui-ink disabled:opacity-40"
          onClick={onToggle}
        >
          <EyeIcon visible={visible} />
        </button>
      </div>
      <div className="mt-2 space-y-2">{children}</div>
    </div>
  )
}

interface ColorFieldProps {
  label: string
  inputLabel: string
  testId: string
  value: Val<string>
  available: boolean
  onChange: (value: string) => void
}

function ColorField({ label, inputLabel, testId, value, available, onChange }: ColorFieldProps) {
  const hex = hexColorOf(value)
  const mixed = hex === null
  return (
    <div data-testid={testId} className="flex items-center justify-between gap-2">
      <span className="text-sm text-ui-ink">{label}</span>
      <div className="flex items-center gap-2">
        {!available && <span className="text-xs text-ui-muted">Unavailable</span>}
        {available && mixed && (
          <>
            <span className="text-xs text-ui-muted">{MIXED_LABEL}</span>
            <button
              type="button"
              aria-label={`Set ${inputLabel} to white`}
              onClick={() => onChange(NEUTRAL_COLOR)}
              className="rounded px-1 py-0.5 text-xs text-ui-ink underline hover:bg-ui-hover"
            >
              Set white
            </button>
          </>
        )}
        <input
          type="color"
          aria-label={inputLabel}
          disabled={!available}
          value={mixed ? NEUTRAL_COLOR : hex}
          onChange={(event) => onChange(event.target.value)}
          className="h-6 w-9 cursor-pointer rounded border border-ui-edge bg-ui-field p-0.5 disabled:opacity-40"
        />
      </div>
    </div>
  )
}

interface OpacityFieldProps {
  label: string
  inputLabel: string
  testId: string
  value: Val<number>
  available: boolean
  onChange: (value: number) => void
}

function OpacityField({ label, inputLabel, testId, value, available, onChange }: OpacityFieldProps) {
  const percent = percentOf(value)
  const mixed = percent === null
  return (
    <div data-testid={testId} className="flex items-center justify-between gap-2">
      <span className="text-sm text-ui-ink">{label}</span>
      <div className="flex items-center gap-2">
        {!available || mixed ? (
          <span className="text-xs text-ui-muted">{available ? MIXED_LABEL : 'Unavailable'}</span>
        ) : (
          <span className="w-8 text-right text-xs tabular-nums text-ui-muted">{percent}%</span>
        )}
        {available && mixed && (
          <button
            type="button"
            aria-label={`Set ${inputLabel} to 100%`}
            onClick={() => onChange(1)}
            className="rounded px-1 py-0.5 text-xs text-ui-ink underline hover:bg-ui-hover"
          >
            Set 100%
          </button>
        )}
        <input
          type="range"
          aria-label={inputLabel}
          disabled={!available}
          min={0}
          max={100}
          step={1}
          value={mixed ? 100 : percent}
          onChange={(event) => onChange(Number(event.target.value) / 100)}
          className="w-24 accent-ui-primary disabled:opacity-40"
        />
      </div>
    </div>
  )
}

interface WidthFieldProps {
  value: Val<number>
  onChange: (value: number) => void
}

function WidthField({ value, onChange }: WidthFieldProps) {
  const mixed = typeof value !== 'number'
  return (
    <div data-testid="field-road-width" className="flex items-center justify-between gap-2">
      <span className="text-sm text-ui-ink">Width</span>
      <div className="flex items-center gap-2">
        {mixed ? (
          <span className="text-xs text-ui-muted">{MIXED_LABEL}</span>
        ) : (
          <span className="w-10 text-right text-xs tabular-nums text-ui-muted">{value.toFixed(2)}×</span>
        )}
        {(mixed || value !== 1) && (
          <button
            type="button"
            aria-label="Reset road width"
            onClick={() => onChange(1)}
            className="rounded px-1 py-0.5 text-xs text-ui-ink underline hover:bg-ui-hover"
          >
            Reset
          </button>
        )}
        <input
          type="range"
          aria-label="Road width"
          min={MIN_WIDTH_SCALE}
          max={MAX_WIDTH_SCALE}
          step={0.05}
          value={mixed ? 1 : value}
          onChange={(event) => onChange(Number(event.target.value))}
          className="w-24 accent-ui-primary"
        />
      </div>
    </div>
  )
}

export default function CategoryDetailPanel() {
  const selectedId = useMapStore((state) => state.selectedCategoryId)
  const style = useMapStore((state) => state.style)
  const layerMap = useMapStore((state) => state.layerMap)
  const patchCategory = useMapStore((state) => state.patchCategory)

  if (selectedId === null || !style) return null

  const state = readCategory(style, layerMap, selectedId)
  const isRoadCategory = selectedId === 'road' || selectedId.startsWith('road.')

  return (
    <section
      data-testid="category-detail-panel"
      aria-label="Category details"
      className="border-t border-ui-line bg-ui-surface px-3 pb-4 pt-2"
    >
      <h2 className="text-sm font-semibold text-ui-ink">{categoryLabelOf(selectedId)}</h2>
      {!state.hasGeometry && !state.hasLabels && (
        <p className="mt-2 text-xs text-ui-muted">No layers in this basemap.</p>
      )}

      <Section
        title="Geometry"
        eyeLabel="Toggle Geometry visibility"
        visible={state.geometryVisible}
        available={state.hasGeometry}
        onToggle={() => patchCategory(selectedId, { geometryVisible: !state.geometryVisible })}
      >
        <ColorField
          label="Fill"
          inputLabel="Geometry fill"
          testId="field-geometry-fill"
          value={state.geometryFill}
          available={state.canSetFill}
          onChange={(value) => patchCategory(selectedId, { geometryFill: value })}
        />
        <ColorField
          label="Stroke"
          inputLabel="Geometry stroke"
          testId="field-geometry-stroke"
          value={state.geometryStroke}
          available={state.canSetStroke}
          onChange={(value) => patchCategory(selectedId, { geometryStroke: value })}
        />
        <OpacityField
          label="Opacity"
          inputLabel="Geometry opacity"
          testId="field-geometry-opacity"
          value={state.geometryOpacity}
          available={state.hasGeometry}
          onChange={(value) => patchCategory(selectedId, { geometryOpacity: value })}
        />
        {isRoadCategory && state.canSetWidth && (
          <WidthField
            value={state.widthScale}
            onChange={(value) => patchCategory(selectedId, { widthScale: value })}
          />
        )}
      </Section>

      <Section
        title="Label text"
        eyeLabel="Toggle Label text visibility"
        visible={state.labelVisible}
        available={state.hasText}
        onToggle={() => patchCategory(selectedId, { labelVisible: !state.labelVisible })}
      >
        <ColorField
          label="Fill"
          inputLabel="Label text fill"
          testId="field-label-text-fill"
          value={state.labelFill}
          available={state.hasText}
          onChange={(value) => patchCategory(selectedId, { labelFill: value })}
        />
        <ColorField
          label="Stroke"
          inputLabel="Label text stroke"
          testId="field-label-text-stroke"
          value={state.labelStroke}
          available={state.hasText}
          onChange={(value) => patchCategory(selectedId, { labelStroke: value })}
        />
        <OpacityField
          label="Opacity"
          inputLabel="Label text opacity"
          testId="field-label-text-opacity"
          value={state.labelOpacity}
          available={state.hasText}
          onChange={(value) => patchCategory(selectedId, { labelOpacity: value })}
        />
      </Section>

      <Section
        title="Label icon"
        eyeLabel="Toggle Label icon visibility"
        visible={state.labelIconVisible}
        available={state.hasIcons}
        onToggle={() => patchCategory(selectedId, { labelIconVisible: !state.labelIconVisible })}
      >
        <ColorField
          label="Color"
          inputLabel="Label icon color"
          testId="field-label-icon-color"
          value={state.labelIconColor}
          available={state.hasIcons}
          onChange={(value) => patchCategory(selectedId, { labelIconColor: value })}
        />
      </Section>
    </section>
  )
}
