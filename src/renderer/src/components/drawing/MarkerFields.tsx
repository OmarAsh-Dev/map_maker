import { useState } from 'react'
import type { Drawing, PinDrawing } from '../../lib/drawings/model'
import type { IconName } from '../../lib/markers/icons'
import {
  INFO_CARD_THEME_COLORS,
  MARKER_FONTS,
  defaultCardOffset,
  type CardSide,
  type MarkerFont,
  type MarkerPhoto,
  type MarkerSettings,
  type MarkerText,
  type Shadow,
} from '../../lib/markers/model'
import { shrinkImage } from '../../lib/markers/photo'
import { useDrawingStore } from '../../stores/drawingStore'
import {
  Checkbox,
  ColorInput,
  Row,
  SelectInput,
  Slider,
  TextContent,
  fieldId,
  useGesture,
} from './DrawingStylePanel'
import IconPicker from './IconPicker'

type DesignId = MarkerSettings['design']

type FieldSpec =
  | { kind: 'mainColor'; label: string }
  | { kind: 'label'; label: string }
  | { kind: 'color'; key: string; label: string }
  | { kind: 'range'; key: string; label: string; min: number; max: number; step: number; format: (v: number) => string }
  | { kind: 'select'; key: string; label: string; options: [string, string][] }
  | { kind: 'bool'; key: string; label: string }
  | { kind: 'string'; key: string; label: string; maxLength?: number; maxGraphemes?: number }
  | { kind: 'photo'; key: 'photo' | 'image'; label: string }
  | { kind: 'icon'; key: 'icon'; label: string; allowNone: boolean }
  | { kind: 'stroke'; key: 'border' | 'outline'; widthLabel: string; colorLabel: string; max: number }
  | { kind: 'shadow'; key: 'shadow'; label: string }
  | { kind: 'stopNumber' }
  | { kind: 'rings' }

const px = (v: number) => `${v} px`
const metres = (v: number) => `${Math.round(v)} m`
const percent = (v: number) => `${Math.round(v * 100)}%`
const times = (v: number) => `${v}×`

const BADGE_SHAPES: [string, string][] = [
  ['circle', 'Circle'],
  ['rounded', 'Rounded square'],
  ['hexagon', 'Hexagon'],
]
const CARD_SIDES: [CardSide, string][] = [
  ['n', 'North'],
  ['ne', 'North-east'],
  ['e', 'East'],
  ['se', 'South-east'],
  ['s', 'South'],
  ['sw', 'South-west'],
  ['w', 'West'],
  ['nw', 'North-west'],
]
const LEADER_OPTIONS: [string, string][] = [
  ['elbow', 'Elbow'],
  ['straight', 'Straight'],
  ['none', 'None'],
]
const PILL_SHAPES: [string, string][] = [
  ['pill', 'Pill'],
  ['box', 'Box'],
  ['tag', 'Tag'],
]
const LABEL_SIDES: [string, string][] = [
  ['below', 'Below'],
  ['right', 'Right'],
]
const CARD_THEMES: [string, string][] = [
  ['light', 'Light'],
  ['dark', 'Dark'],
]
const TAIL_SIDES: [string, string][] = [
  ['bottom', 'Bottom'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['top', 'Top'],
]
const FLAG_SHAPES: [string, string][] = [
  ['swallowtail', 'Swallowtail'],
  ['straight', 'Straight'],
]
const RING_STYLES: [string, string][] = [
  ['solid', 'Solid'],
  ['dashed', 'Dashed'],
]
const TILE_SHAPES: [string, string][] = [
  ['circle', 'Circle'],
  ['rounded', 'Rounded square'],
  ['square', 'Square'],
]
const RINGS_OPTIONS: [string, string][] = [
  ['1', '1'],
  ['2', '2'],
  ['3', '3'],
]
const MARKER_FONT_OPTIONS: [MarkerFont, string][] = MARKER_FONTS.map((f) => [f, f])
const WEIGHT_OPTIONS: ['regular' | 'bold', string][] = [
  ['regular', 'Regular'],
  ['bold', 'Bold'],
]

export const MARKER_FIELDS: Record<DesignId, FieldSpec[]> = {
  photoCircle: [
    { kind: 'photo', key: 'photo', label: 'Photo' },
    { kind: 'mainColor', label: 'Ring color' },
    { kind: 'range', key: 'ringWidth', label: 'Ring width', min: 0, max: 12, step: 0.5, format: px },
    { kind: 'shadow', key: 'shadow', label: 'Shadow' },
    { kind: 'label', label: 'Label' },
    { kind: 'select', key: 'labelSide', label: 'Label side', options: LABEL_SIDES },
  ],
  pulseCallout: [
    { kind: 'color', key: 'dotColor', label: 'Dot color' },
    { kind: 'color', key: 'ringColor', label: 'Ring color' },
    { kind: 'select', key: 'leader', label: 'Leader', options: LEADER_OPTIONS },
    { kind: 'select', key: 'cardSide', label: 'Card side', options: CARD_SIDES },
    { kind: 'mainColor', label: 'Card color' },
    { kind: 'range', key: 'radius', label: 'Corner radius', min: 0, max: 24, step: 1, format: px },
    { kind: 'bool', key: 'glow', label: 'Glow' },
    { kind: 'label', label: 'Label' },
    { kind: 'bool', key: 'arrow', label: 'Arrow' },
  ],
  iconBadge: [
    { kind: 'icon', key: 'icon', label: 'Icon', allowNone: false },
    { kind: 'select', key: 'shape', label: 'Badge shape', options: BADGE_SHAPES },
    { kind: 'mainColor', label: 'Badge color' },
    { kind: 'color', key: 'iconColor', label: 'Icon color' },
    { kind: 'stroke', key: 'border', widthLabel: 'Border width', colorLabel: 'Border color', max: 8 },
    { kind: 'shadow', key: 'shadow', label: 'Shadow' },
  ],
  iconPill: [
    { kind: 'icon', key: 'icon', label: 'Icon', allowNone: true },
    { kind: 'label', label: 'Label' },
    { kind: 'select', key: 'shape', label: 'Shape', options: PILL_SHAPES },
    { kind: 'mainColor', label: 'Fill color' },
    { kind: 'stroke', key: 'outline', widthLabel: 'Outline width', colorLabel: 'Outline color', max: 6 },
    { kind: 'bool', key: 'tail', label: 'Pointer tail' },
  ],
  photoPin: [
    { kind: 'photo', key: 'photo', label: 'Photo' },
    { kind: 'icon', key: 'icon', label: 'Icon', allowNone: true },
    { kind: 'mainColor', label: 'Pin color' },
    { kind: 'bool', key: 'groundShadow', label: 'Ground shadow' },
    { kind: 'label', label: 'Label' },
  ],
  numberedStop: [
    { kind: 'stopNumber' },
    { kind: 'select', key: 'shape', label: 'Badge shape', options: BADGE_SHAPES },
    { kind: 'mainColor', label: 'Badge color' },
    { kind: 'color', key: 'numberColor', label: 'Number color' },
    { kind: 'label', label: 'Label' },
  ],
  glassChip: [
    { kind: 'mainColor', label: 'Dot color' },
    { kind: 'bool', key: 'glow', label: 'Glow' },
    { kind: 'color', key: 'tint', label: 'Tint color' },
    { kind: 'range', key: 'tintOpacity', label: 'Tint opacity', min: 0, max: 1, step: 0.05, format: percent },
    { kind: 'label', label: 'Title' },
    { kind: 'string', key: 'subtitle', label: 'Subtitle' },
  ],
  infoCard: [
    { kind: 'photo', key: 'photo', label: 'Photo' },
    { kind: 'label', label: 'Title' },
    { kind: 'string', key: 'detail', label: 'Detail' },
    { kind: 'select', key: 'theme', label: 'Card theme', options: CARD_THEMES },
    { kind: 'mainColor', label: 'Accent color' },
    { kind: 'select', key: 'tailSide', label: 'Tail side', options: TAIL_SIDES },
  ],
  flag: [
    { kind: 'label', label: 'Label' },
    { kind: 'mainColor', label: 'Flag color' },
    { kind: 'select', key: 'flagShape', label: 'Flag shape', options: FLAG_SHAPES },
    { kind: 'range', key: 'poleHeight', label: 'Pole height', min: 20, max: 120, step: 2, format: px },
  ],
  spotlight: [
    { kind: 'range', key: 'radiusM', label: 'Radius', min: 10, max: 10000, step: 10, format: metres },
    { kind: 'range', key: 'dim', label: 'Dim', min: 0, max: 1, step: 0.05, format: percent },
    { kind: 'select', key: 'ring', label: 'Ring style', options: RING_STYLES },
    { kind: 'mainColor', label: 'Ring color' },
    { kind: 'range', key: 'ringWidth', label: 'Ring width', min: 1, max: 12, step: 0.5, format: px },
    { kind: 'label', label: 'Label' },
  ],
  logoBadge: [
    { kind: 'photo', key: 'image', label: 'Image' },
    { kind: 'string', key: 'emoji', label: 'Emoji', maxGraphemes: 1 },
    { kind: 'select', key: 'tile', label: 'Tile shape', options: TILE_SHAPES },
    { kind: 'mainColor', label: 'Tile color' },
    { kind: 'bool', key: 'tail', label: 'Pointer tail' },
  ],
  pulseDot: [
    { kind: 'mainColor', label: 'Color' },
    { kind: 'rings' },
    { kind: 'bool', key: 'glow', label: 'Glow' },
  ],
}

function PhotoField({
  drawingId,
  label,
  photo,
  onSet,
  onGesture,
}: {
  drawingId: string
  label: string
  photo: MarkerPhoto | null
  onSet: (next: MarkerPhoto | null) => void
  onGesture: (apply: (patch: Partial<Drawing>) => void, next: MarkerPhoto) => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function choose() {
    setError(null)
    if (!window.api?.chooseMarkerImage) return
    setBusy(true)
    try {
      const picked = await window.api.chooseMarkerImage()
      if (!picked) return
      const src = await shrinkImage(picked)
      onSet({ src, zoom: 1, x: 0, y: 0 })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This image could not be read.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-ui-ink">{label}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void choose()}
            className="rounded border border-ui-edge bg-ui-field px-2 py-0.5 text-xs text-ui-ink hover:border-ui-primary disabled:opacity-40"
          >
            Choose image…
          </button>
          {photo && (
            <button
              type="button"
              onClick={() => {
                setError(null)
                onSet(null)
              }}
              className="rounded border border-ui-edge px-2 py-0.5 text-xs text-ui-muted hover:bg-ui-hover hover:text-ui-ink"
            >
              Remove image
            </button>
          )}
        </div>
      </div>
      {error && <p className="text-xs text-ui-danger">{error}</p>}
      {photo && (
        <div className="space-y-1.5 pl-2">
          <Slider
            id={drawingId}
            label="Zoom"
            value={photo.zoom}
            min={1}
            max={4}
            step={0.05}
            format={times}
            onValue={(apply, zoom) => onGesture(apply, { ...photo, zoom })}
          />
          <Slider
            id={drawingId}
            label="Horizontal"
            value={photo.x}
            min={-1}
            max={1}
            step={0.05}
            format={percent}
            onValue={(apply, x) => onGesture(apply, { ...photo, x })}
          />
          <Slider
            id={drawingId}
            label="Vertical"
            value={photo.y}
            min={-1}
            max={1}
            step={0.05}
            format={percent}
            onValue={(apply, y) => onGesture(apply, { ...photo, y })}
          />
        </div>
      )}
    </div>
  )
}

let graphemeSegmenter: Intl.Segmenter | null = null

function limitGraphemes(value: string, max: number): string {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return Array.from(value).slice(0, max).join('')
  }
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  let out = ''
  let count = 0
  for (const { segment } of graphemeSegmenter.segment(value)) {
    if (count >= max) break
    out += segment
    count++
  }
  return out
}

function StringField({
  drawingId,
  label,
  value,
  maxLength,
  maxGraphemes,
  onValue,
}: {
  drawingId: string
  label: string
  value: string
  maxLength?: number
  maxGraphemes?: number
  onValue: (apply: (patch: Partial<Drawing>) => void, next: string) => void
}) {
  const gesture = useGesture()
  const id = fieldId(label)
  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={maxGraphemes === undefined ? maxLength : undefined}
        onFocus={gesture.gestureProps.onFocus}
        onBlur={gesture.gestureProps.onBlur}
        onChange={(event) => {
          const next =
            maxGraphemes !== undefined ? limitGraphemes(event.target.value, maxGraphemes) : event.target.value
          onValue((patch) => gesture.apply(drawingId, patch), next)
        }}
        className="w-32 rounded border border-ui-edge bg-ui-field px-2 py-0.5 text-sm text-ui-ink"
      />
    </Row>
  )
}

function ColorField({
  drawingId,
  label,
  value,
  onValue,
}: {
  drawingId: string
  label: string
  value: string
  onValue: (apply: (patch: Partial<Drawing>) => void, next: string) => void
}) {
  const gesture = useGesture()
  return (
    <ColorInput
      label={label}
      value={value}
      gestureProps={gesture.gestureProps}
      onChange={(color) => onValue((patch) => gesture.apply(drawingId, patch), color)}
    />
  )
}

function MarkerTextBlock({
  drawingId,
  text,
  heading,
  prefix = '',
  onChange,
}: {
  drawingId: string
  text: MarkerText
  heading?: string
  prefix?: string
  onChange: (next: MarkerText, apply?: (patch: Partial<Drawing>) => void) => void
}) {
  const label = (name: string) => (prefix ? `${prefix} ${name.charAt(0).toLowerCase()}${name.slice(1)}` : name)
  return (
    <div className="space-y-2 border-t border-ui-line pt-2">
      {heading && <p className="text-xs font-medium text-ui-muted">{heading}</p>}
      <SelectInput
        label={label('Font')}
        value={text.font}
        options={MARKER_FONT_OPTIONS}
        onChange={(font) => onChange({ ...text, font })}
      />
      <SelectInput
        label={label('Weight')}
        value={text.weight}
        options={WEIGHT_OPTIONS}
        onChange={(weight) => onChange({ ...text, weight })}
      />
      <Slider
        id={drawingId}
        label={prefix ? label('Size') : 'Text size'}
        value={text.size}
        min={8}
        max={72}
        step={1}
        format={px}
        onValue={(apply, size) => onChange({ ...text, size }, apply)}
      />
      <ColorField
        drawingId={drawingId}
        label={prefix ? label('Color') : 'Text color'}
        value={text.color}
        onValue={(apply, color) => onChange({ ...text, color }, apply)}
      />
      <Checkbox
        label={label('Uppercase')}
        checked={text.uppercase}
        onChange={(uppercase) => onChange({ ...text, uppercase })}
      />
      <Slider
        id={drawingId}
        label={label('Letter spacing')}
        value={text.letterSpacing}
        min={0}
        max={12}
        step={0.5}
        format={px}
        onValue={(apply, letterSpacing) => onChange({ ...text, letterSpacing }, apply)}
      />
    </div>
  )
}

export default function MarkerFields({ drawing }: { drawing: PinDrawing }) {
  const update = useDrawingStore((state) => state.update)
  const marker = drawing.style.marker
  if (!marker) return null

  const patchStyle = (
    nextStyle: PinDrawing['style'],
    apply?: (patch: Partial<Drawing>) => void,
  ) => (apply ?? ((p) => update(drawing.id, p)))({ style: nextStyle } as Partial<Drawing>)

  const patchMarker = (
    patch: Record<string, unknown>,
    apply?: (p: Partial<Drawing>) => void,
  ) => patchStyle({ ...drawing.style, marker: { ...marker, ...patch } as MarkerSettings }, apply)

  const record = marker as unknown as Record<string, unknown>
  const specs = MARKER_FIELDS[marker.design]

  return (
    <div className="space-y-2">
      {specs.map((spec, index) => {
        const key = `${marker.design}-${spec.kind}-${index}`
        switch (spec.kind) {
          case 'mainColor':
            return (
              <ColorField
                key={key}
                drawingId={drawing.id}
                label={spec.label}
                value={drawing.style.color}
                onValue={(apply, color) => patchStyle({ ...drawing.style, color }, apply)}
              />
            )
          case 'label':
            return <TextContent key={key} drawing={drawing} field="label" label={spec.label} />
          case 'color':
            return (
              <ColorField
                key={key}
                drawingId={drawing.id}
                label={spec.label}
                value={record[spec.key] as string}
                onValue={(apply, val) => patchMarker({ [spec.key]: val }, apply)}
              />
            )
          case 'range':
            return (
              <Slider
                key={key}
                id={drawing.id}
                label={spec.label}
                value={record[spec.key] as number}
                min={spec.min}
                max={spec.max}
                step={spec.step}
                format={spec.format}
                onValue={(apply, val) => patchMarker({ [spec.key]: val }, apply)}
              />
            )
          case 'select': {
            let value = record[spec.key] as string
            let options = spec.options
            if (marker.design === 'pulseCallout' && spec.key === 'cardSide') {
              const def = defaultCardOffset(marker.cardSide)
              const off = marker.cardOffset ?? def
              if (off.x !== def.x || off.y !== def.y) {
                value = 'custom'
                options = [['custom', 'Custom'], ...spec.options]
              }
            }
            return (
              <SelectInput
                key={key}
                label={spec.label}
                value={value}
                options={options}
                onChange={(val) => {
                  if (marker.design === 'pulseCallout' && spec.key === 'cardSide') {
                    if (val === 'custom') return
                    patchMarker({ cardSide: val, cardOffset: defaultCardOffset(val as CardSide) })
                  } else if (marker.design === 'infoCard' && spec.key === 'theme') {
                    const colors = INFO_CARD_THEME_COLORS[val as 'light' | 'dark']
                    patchMarker({
                      theme: val,
                      text: { ...marker.text, color: colors.text },
                      subtext: { ...marker.subtext, color: colors.subtext },
                    })
                  } else {
                    patchMarker({ [spec.key]: val })
                  }
                }}
              />
            )
          }
          case 'bool':
            return (
              <Checkbox
                key={key}
                label={spec.label}
                checked={record[spec.key] as boolean}
                onChange={(val) => patchMarker({ [spec.key]: val })}
              />
            )
          case 'string':
            return (
              <StringField
                key={key}
                drawingId={drawing.id}
                label={spec.label}
                value={record[spec.key] as string}
                maxLength={spec.maxLength}
                maxGraphemes={spec.maxGraphemes}
                onValue={(apply, val) => patchMarker({ [spec.key]: val }, apply)}
              />
            )
          case 'photo':
            return (
              <PhotoField
                key={key}
                drawingId={drawing.id}
                label={spec.label}
                photo={record[spec.key] as MarkerPhoto | null}
                onSet={(next) => patchMarker({ [spec.key]: next })}
                onGesture={(apply, next) => patchMarker({ [spec.key]: next }, apply)}
              />
            )
          case 'icon':
            return (
              <div key={key} className="space-y-1">
                <span className="text-sm text-ui-ink">{spec.label}</span>
                <IconPicker
                  value={record[spec.key] as IconName | null}
                  allowNone={spec.allowNone}
                  onPick={(icon) => patchMarker({ [spec.key]: icon })}
                />
              </div>
            )
          case 'stroke': {
            const stroke = record[spec.key] as { width: number; color: string }
            return (
              <div key={key} className="space-y-2">
                <Slider
                  id={drawing.id}
                  label={spec.widthLabel}
                  value={stroke.width}
                  min={0}
                  max={spec.max}
                  step={0.5}
                  format={px}
                  onValue={(apply, width) => patchMarker({ [spec.key]: { ...stroke, width } }, apply)}
                />
                <ColorField
                  drawingId={drawing.id}
                  label={spec.colorLabel}
                  value={stroke.color}
                  onValue={(apply, color) => patchMarker({ [spec.key]: { ...stroke, color } }, apply)}
                />
              </div>
            )
          }
          case 'shadow': {
            const shadow = record[spec.key] as Shadow
            return (
              <div key={key} className="space-y-2">
                <Checkbox
                  label={spec.label}
                  checked={shadow.on}
                  onChange={(on) => patchMarker({ [spec.key]: { ...shadow, on } })}
                />
                {shadow.on && (
                  <>
                    <Slider
                      id={drawing.id}
                      label="Shadow blur"
                      value={shadow.blur}
                      min={0}
                      max={20}
                      step={1}
                      format={px}
                      onValue={(apply, blur) => patchMarker({ [spec.key]: { ...shadow, blur } }, apply)}
                    />
                    <Slider
                      id={drawing.id}
                      label="Shadow Y"
                      value={shadow.offsetY}
                      min={-12}
                      max={16}
                      step={1}
                      format={px}
                      onValue={(apply, offsetY) => patchMarker({ [spec.key]: { ...shadow, offsetY } }, apply)}
                    />
                  </>
                )}
              </div>
            )
          }
          case 'stopNumber': {
            const stop = marker as Extract<MarkerSettings, { design: 'numberedStop' }>
            return (
              <div key={key} className="space-y-2">
                <Checkbox
                  label="Automatic"
                  checked={stop.number.auto}
                  onChange={(auto) =>
                    patchMarker({ number: auto ? { auto: true } : { auto: false, value: '1' } })
                  }
                />
                {!stop.number.auto && (
                  <StringField
                    drawingId={drawing.id}
                    label="Stop value"
                    value={stop.number.value}
                    maxLength={3}
                    onValue={(apply, value) => patchMarker({ number: { auto: false, value } }, apply)}
                  />
                )}
                <Checkbox
                  label="Letters"
                  checked={stop.letters}
                  onChange={(letters) => patchMarker({ letters })}
                />
              </div>
            )
          }
          case 'rings': {
            const dot = marker as Extract<MarkerSettings, { design: 'pulseDot' }>
            return (
              <SelectInput
                key={key}
                label="Rings"
                value={String(dot.rings)}
                options={RINGS_OPTIONS}
                onChange={(val) => patchMarker({ rings: Number(val) as 1 | 2 | 3 })}
              />
            )
          }
        }
      })}

      <div className="space-y-2 border-t border-ui-line pt-2">
        <Slider
          id={drawing.id}
          label="Size"
          value={drawing.style.size}
          min={0.5}
          max={4}
          step={0.1}
          format={times}
          onValue={(apply, size) => patchStyle({ ...drawing.style, size }, apply)}
        />
        <Slider
          id={drawing.id}
          label="Opacity"
          value={drawing.style.opacity}
          min={0}
          max={1}
          step={0.01}
          format={percent}
          onValue={(apply, opacity) => patchStyle({ ...drawing.style, opacity }, apply)}
        />
      </div>

      {'text' in marker && (
        <MarkerTextBlock
          drawingId={drawing.id}
          text={marker.text}
          onChange={(text, apply) => patchMarker({ text }, apply)}
        />
      )}

      {'subtext' in marker && (
        <MarkerTextBlock
          drawingId={drawing.id}
          text={marker.subtext}
          heading="Detail text"
          prefix="Detail"
          onChange={(subtext, apply) => patchMarker({ subtext }, apply)}
        />
      )}
    </div>
  )
}
