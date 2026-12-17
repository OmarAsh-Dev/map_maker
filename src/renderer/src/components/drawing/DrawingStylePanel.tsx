import { useRef } from 'react'
import type { ReactNode } from 'react'
import { useDrawingStore } from '../../stores/drawingStore'
import type { AreaStyle, Dash, Drawing, FontWeight, LabelPosition, PinShape, StrokeStyle, TextBackground, TextStyle } from '../../lib/drawings/model'
import { CITY_PRESET, DEFAULT_SHADOW, TEXT_PRESETS } from '../../lib/drawings/presets'
import MarkerFields from './MarkerFields'
import MarkerGallery from './MarkerGallery'

/**
 * One undo step per gesture: the first change after focus or pointer-down
 * records a checkpoint, later changes in the same gesture are transient.
 */
export function useGesture() {
  const started = useRef(false)
  const end = () => { started.current = false }
  const begin = () => {
    if (started.current) return
    useDrawingStore.getState().checkpoint()
    started.current = true
  }
  const apply = (id: string, patch: Partial<Drawing>) => {
    begin()
    useDrawingStore.getState().update(id, patch, { transient: true })
  }
  /** As apply, for several drawings at once. */
  const applyMany = (next: Drawing[]) => {
    begin()
    useDrawingStore.getState().updateMany(next, { transient: true })
  }
  return { apply, applyMany, gestureProps: { onPointerDown: end, onPointerUp: end, onFocus: end, onBlur: end } }
}

export function Row({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="text-sm text-ui-ink">{label}</label>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

export function fieldId(label: string): string {
  return `drawing-${label.toLowerCase().replace(/\s+/g, '-')}`
}

interface ColorProps {
  label: string
  value: string
  onChange: (value: string) => void
  gestureProps: ReturnType<typeof useGesture>['gestureProps']
}
export function ColorInput({ label, value, onChange, gestureProps }: ColorProps) {
  const id = fieldId(label)
  const hex6 = value.startsWith('#') && value.length > 7 ? value.slice(0, 7) : value
  return (
    <Row label={label} htmlFor={id}>
      <input id={id} type="color" value={hex6} {...gestureProps}
        onChange={(event) => onChange(event.target.value)}
        className="h-6 w-9 cursor-pointer rounded border border-ui-edge bg-ui-field p-0.5" />
    </Row>
  )
}

interface RangeProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
  gestureProps: ReturnType<typeof useGesture>['gestureProps']
}
function RangeInput({ label, value, min, max, step, format, onChange, gestureProps }: RangeProps) {
  const id = fieldId(label)
  return (
    <Row label={label} htmlFor={id}>
      <span className="w-10 text-right text-xs tabular-nums text-ui-muted">{format(value)}</span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} {...gestureProps}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-24 accent-ui-primary" />
    </Row>
  )
}

interface SelectProps<T extends string> { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }
export function SelectInput<T extends string>({ label, value, options, onChange }: SelectProps<T>) {
  const id = fieldId(label)
  return (
    <Row label={label} htmlFor={id}>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)}
        className="rounded border border-ui-edge bg-ui-field px-1 py-0.5 text-sm">
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </Row>
  )
}

const px = (value: number) => `${value} px`
const percent = (value: number) => `${Math.round(value * 100)}%`
const times = (value: number) => `${value}×`

export const DASH_OPTIONS: [Dash, string][] = [['none', 'None'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]
export const FONT_OPTIONS: [FontWeight, string][] = [['regular', 'Regular'], ['bold', 'Bold'], ['italic', 'Italic']]
export const SHAPE_OPTIONS: [PinShape, string][] = [['pin', 'Pin'], ['dot', 'Dot'], ['ring', 'Ring'], ['square', 'Square'], ['star', 'Star']]
const BACKGROUND_OPTIONS: [TextBackground, string][] = [['none', 'None'], ['tape', 'Tape'], ['box', 'Box']]
const POSITION_OPTIONS: [LabelPosition, string][] = [['right', 'Right'], ['above', 'Above']]
const em = (value: number) => `${value} em`
const degrees = (value: number) => `${value}°`

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Row label={label} htmlFor={fieldId(label)}>
      <input id={fieldId(label)} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </Row>
  )
}

/** One-click looks; each applies in one undo step and keeps the drawing's words and place. */
function Presets({ names, onPick }: { names: string[]; onPick: (name: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Presets">
      {names.map((name) => (
        <button key={name} type="button" onClick={() => onPick(name)}
          className="rounded border border-ui-edge bg-ui-field px-2 py-0.5 text-xs text-ui-ink hover:border-ui-primary">
          {name}
        </button>
      ))}
    </div>
  )
}

/** A slider bound to one numeric style key, with its own undo gesture. */
export function Slider(props: Omit<RangeProps, 'gestureProps' | 'onChange'> & { onValue: (apply: (patch: Partial<Drawing>) => void, value: number) => void; id: string }) {
  const gesture = useGesture()
  const { onValue, id, ...range } = props
  return <RangeInput {...range} gestureProps={gesture.gestureProps}
    onChange={(value) => onValue((patch) => gesture.apply(id, patch), value)} />
}

function TextStyleFields({ id, style, prefix, setStyle, rotatable = false }: {
  id: string
  style: TextStyle
  prefix: string
  setStyle: (next: TextStyle, apply?: (patch: Partial<Drawing>) => void) => void
  /** Rotation and background: text drawings only. */
  rotatable?: boolean
}) {
  const label = (text: string) => (prefix ? `${prefix} ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text)
  const gestureColor = useGesture()
  const gestureHalo = useGesture()
  const gestureShadow = useGesture()
  const gestureBackground = useGesture()
  const { shadow } = style
  return (
    <>
      <SelectInput label={label('Font')} value={style.font} options={FONT_OPTIONS}
        onChange={(font) => setStyle({ ...style, font })} />
      <Slider id={id} label={label('Size')} value={style.size} min={8} max={200} step={1} format={px}
        onValue={(apply, size) => setStyle({ ...style, size }, apply)} />
      <ColorInput label={label('Color')} value={style.color} gestureProps={gestureColor.gestureProps}
        onChange={(color) => setStyle({ ...style, color }, (patch) => gestureColor.apply(id, patch))} />
      <ColorInput label={label('Halo color')} value={style.haloColor} gestureProps={gestureHalo.gestureProps}
        onChange={(haloColor) => setStyle({ ...style, haloColor }, (patch) => gestureHalo.apply(id, patch))} />
      <Slider id={id} label={label('Halo width')} value={style.haloWidth} min={0} max={10} step={0.5} format={px}
        onValue={(apply, haloWidth) => setStyle({ ...style, haloWidth }, apply)} />
      <Slider id={id} label={label('Opacity')} value={style.opacity} min={0} max={1} step={0.01} format={percent}
        onValue={(apply, opacity) => setStyle({ ...style, opacity }, apply)} />
      <Checkbox label={label('All capitals')} checked={style.uppercase}
        onChange={(uppercase) => setStyle({ ...style, uppercase })} />
      <Slider id={id} label={label('Letter spacing')} value={style.letterSpacing} min={0} max={1} step={0.05} format={em}
        onValue={(apply, letterSpacing) => setStyle({ ...style, letterSpacing }, apply)} />
      {rotatable && (
        <Slider id={id} label={label('Rotation')} value={style.rotation} min={-180} max={180} step={1} format={degrees}
          onValue={(apply, rotation) => setStyle({ ...style, rotation }, apply)} />
      )}
      <Checkbox label={label('Shadow')} checked={shadow !== null}
        onChange={(on) => setStyle({ ...style, shadow: on ? DEFAULT_SHADOW : null })} />
      {shadow && (
        <>
          <ColorInput label={label('Shadow color')} value={shadow.color} gestureProps={gestureShadow.gestureProps}
            onChange={(color) => setStyle({ ...style, shadow: { ...shadow, color } }, (patch) => gestureShadow.apply(id, patch))} />
          <Slider id={id} label={label('Shadow opacity')} value={shadow.opacity} min={0} max={1} step={0.01} format={percent}
            onValue={(apply, opacity) => setStyle({ ...style, shadow: { ...shadow, opacity } }, apply)} />
          <Slider id={id} label={label('Shadow X')} value={shadow.offsetX} min={-20} max={20} step={1} format={px}
            onValue={(apply, offsetX) => setStyle({ ...style, shadow: { ...shadow, offsetX } }, apply)} />
          <Slider id={id} label={label('Shadow Y')} value={shadow.offsetY} min={-20} max={20} step={1} format={px}
            onValue={(apply, offsetY) => setStyle({ ...style, shadow: { ...shadow, offsetY } }, apply)} />
          <Slider id={id} label={label('Shadow blur')} value={shadow.blur} min={0} max={20} step={1} format={px}
            onValue={(apply, blur) => setStyle({ ...style, shadow: { ...shadow, blur } }, apply)} />
        </>
      )}
      {rotatable && (
        <SelectInput label={label('Background')} value={style.background} options={BACKGROUND_OPTIONS}
          onChange={(background) => setStyle({ ...style, background })} />
      )}
      {rotatable && style.background !== 'none' && (
        <ColorInput label={label('Background color')} value={style.backgroundColor} gestureProps={gestureBackground.gestureProps}
          onChange={(backgroundColor) => setStyle({ ...style, backgroundColor }, (patch) => gestureBackground.apply(id, patch))} />
      )}
    </>
  )
}

function StrokeFields({ drawing, style }: { drawing: Drawing; style: StrokeStyle }) {
  const update = useDrawingStore((state) => state.update)
  const color = useGesture()
  const set = (next: StrokeStyle, apply?: (patch: Partial<Drawing>) => void) =>
    (apply ?? ((patch) => update(drawing.id, patch)))({ style: next } as Partial<Drawing>)
  return (
    <>
      <ColorInput label="Color" value={style.color} gestureProps={color.gestureProps}
        onChange={(value) => set({ ...style, color: value }, (patch) => color.apply(drawing.id, patch))} />
      <Slider id={drawing.id} label="Width" value={style.width} min={0.5} max={40} step={0.5} format={px}
        onValue={(apply, width) => set({ ...style, width }, apply)} />
      <SelectInput label="Dashes" value={style.dash} options={DASH_OPTIONS} onChange={(dash) => set({ ...style, dash })} />
      <Slider id={drawing.id} label="Opacity" value={style.opacity} min={0} max={1} step={0.01} format={percent}
        onValue={(apply, opacity) => set({ ...style, opacity }, apply)} />
      <Row label="Arrowhead" htmlFor={fieldId('Arrowhead')}>
        <input id={fieldId('Arrowhead')} type="checkbox" checked={style.arrow}
          onChange={(event) => set({ ...style, arrow: event.target.checked })} />
      </Row>
    </>
  )
}

function AreaFields({ drawing, style }: { drawing: Drawing; style: AreaStyle }) {
  const update = useDrawingStore((state) => state.update)
  const fill = useGesture()
  const stroke = useGesture()
  const set = (next: AreaStyle, apply?: (patch: Partial<Drawing>) => void) =>
    (apply ?? ((patch) => update(drawing.id, patch)))({ style: next } as Partial<Drawing>)
  return (
    <>
      <ColorInput label="Fill color" value={style.fillColor} gestureProps={fill.gestureProps}
        onChange={(value) => set({ ...style, fillColor: value }, (patch) => fill.apply(drawing.id, patch))} />
      <Slider id={drawing.id} label="Fill opacity" value={style.fillOpacity} min={0} max={1} step={0.01} format={percent}
        onValue={(apply, fillOpacity) => set({ ...style, fillOpacity }, apply)} />
      <ColorInput label="Stroke color" value={style.strokeColor} gestureProps={stroke.gestureProps}
        onChange={(value) => set({ ...style, strokeColor: value }, (patch) => stroke.apply(drawing.id, patch))} />
      <Slider id={drawing.id} label="Stroke width" value={style.strokeWidth} min={0} max={40} step={0.5} format={px}
        onValue={(apply, strokeWidth) => set({ ...style, strokeWidth }, apply)} />
      <SelectInput label="Dashes" value={style.dash} options={DASH_OPTIONS} onChange={(dash) => set({ ...style, dash })} />
    </>
  )
}

export function TextContent({ drawing, field, label }: { drawing: Drawing; field: 'text' | 'label'; label: string }) {
  const gesture = useGesture()
  const id = fieldId(label)
  const value = (drawing as unknown as Record<string, string>)[field]
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm text-ui-ink">{label}</label>
      <textarea id={id} rows={field === 'text' ? 2 : 1} value={value}
        onFocus={gesture.gestureProps.onFocus} onBlur={gesture.gestureProps.onBlur}
        onChange={(event) => gesture.apply(drawing.id, { [field]: event.target.value } as Partial<Drawing>)}
        className="w-full rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm" />
    </div>
  )
}

/** The style bar's "⋯" scrolls here. */
export const DRAWING_STYLE_ID = 'drawing-style'

export default function DrawingStylePanel() {
  const drawing = useDrawingStore((state) => state.drawings.find((d) => d.id === state.selectedId) ?? null)
  const selectedCount = useDrawingStore((state) => state.selectedIds.length)
  const update = useDrawingStore((state) => state.update)
  const remove = useDrawingStore((state) => state.remove)
  const pinColor = useGesture()
  if (selectedCount > 1) {
    return (
      <section id={DRAWING_STYLE_ID} aria-label="Drawing style" className="border-t border-ui-line p-3 text-sm text-ui-muted">
        {selectedCount} drawings selected — use the style bar for shared settings
      </section>
    )
  }
  if (!drawing) return null

  const setStyle = (style: Drawing['style'], apply?: (patch: Partial<Drawing>) => void) =>
    (apply ?? ((patch) => update(drawing.id, patch)))({ style } as Partial<Drawing>)

  let fields: ReactNode
  switch (drawing.kind) {
    case 'text':
    case 'curvedText': {
      const curved = drawing.kind === 'curvedText'
      const presets = curved ? TEXT_PRESETS.filter(({ name }) => name === 'Country') : TEXT_PRESETS
      fields = (
        <>
          <Presets names={presets.map(({ name }) => name)}
            onPick={(name) => setStyle(presets.find((preset) => preset.name === name)!.style)} />
          <TextContent drawing={drawing} field="text" label="Text" />
          <TextStyleFields id={drawing.id} style={drawing.style} prefix="" setStyle={setStyle} rotatable={!curved} />
        </>
      )
      break
    }
    case 'pin': {
      const { style } = drawing
      fields = (
        <>
          <MarkerGallery drawing={drawing} />
          {style.marker === null ? (
            <>
              <Presets names={['City']} onPick={() => setStyle(CITY_PRESET)} />
              <SelectInput label="Shape" value={style.shape} options={SHAPE_OPTIONS}
                onChange={(shape) => setStyle({ ...style, shape })} />
              <ColorInput label="Color" value={style.color} gestureProps={pinColor.gestureProps}
                onChange={(color) => setStyle({ ...style, color }, (patch) => pinColor.apply(drawing.id, patch))} />
              <Slider id={drawing.id} label="Size" value={style.size} min={0.5} max={4} step={0.1} format={times}
                onValue={(apply, size) => setStyle({ ...style, size }, apply)} />
              <TextContent drawing={drawing} field="label" label="Label" />
              <SelectInput label="Label position" value={style.labelPosition} options={POSITION_OPTIONS}
                onChange={(labelPosition) => setStyle({ ...style, labelPosition })} />
              <TextStyleFields id={drawing.id} style={style.label} prefix="Label"
                setStyle={(label, apply) => setStyle({ ...style, label }, apply)} />
            </>
          ) : (
            <MarkerFields drawing={drawing} />
          )}
        </>
      )
      break
    }
    case 'line':
    case 'route':
      fields = <StrokeFields drawing={drawing} style={drawing.style} />
      break
    default:
      fields = <AreaFields drawing={drawing} style={drawing.style} />
  }

  return (
    <section id={DRAWING_STYLE_ID} aria-label="Drawing style" className="space-y-2 border-t border-ui-line p-3">
      {fields}
      <button type="button" onClick={() => remove(drawing.id)}
        className="mt-2 w-full rounded border border-ui-edge px-2 py-1 text-sm text-ui-ink hover:bg-ui-hover">
        Delete
      </button>
    </section>
  )
}
