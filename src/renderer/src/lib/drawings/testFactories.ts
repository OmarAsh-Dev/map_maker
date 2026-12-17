import {
  DEFAULT_AREA_STYLE,
  DEFAULT_PIN_STYLE,
  DEFAULT_STROKE_STYLE,
  DEFAULT_TEXT_STYLE,
} from './model'
import type { Drawing, LngLat, RouteLeg } from './model'

type Of<K extends Drawing['kind']> = Extract<Drawing, { kind: K }>
type Base = { id?: string; name?: string; named?: boolean; hidden?: boolean }

let counter = 0
function base(opts: Base, fallbackName: string) {
  counter += 1
  return {
    id: opts.id ?? `d${counter}`,
    name: opts.name ?? fallbackName,
    named: opts.named ?? false,
    hidden: opts.hidden ?? false,
  }
}

export function textDrawing(opts: Base & Partial<Pick<Of<'text'>, 'at' | 'text' | 'style'>> = {}): Of<'text'> {
  return { ...base(opts, 'Text 1'), kind: 'text', at: opts.at ?? [0, 0], text: opts.text ?? 'Label', style: opts.style ?? DEFAULT_TEXT_STYLE }
}

export function pinDrawing(opts: Base & Partial<Pick<Of<'pin'>, 'at' | 'label' | 'style'>> = {}): Of<'pin'> {
  return { ...base(opts, 'Marker 1'), kind: 'pin', at: opts.at ?? [0, 0], label: opts.label ?? '', style: opts.style ?? DEFAULT_PIN_STYLE }
}

export function lineDrawing(opts: Base & Partial<Pick<Of<'line'>, 'points' | 'curves' | 'style'>> = {}): Of<'line'> {
  return { ...base(opts, 'Line 1'), kind: 'line', points: opts.points ?? [[0, 0], [1, 1]], ...(opts.curves && { curves: opts.curves }), style: opts.style ?? DEFAULT_STROKE_STYLE }
}

export function polygonDrawing(opts: Base & Partial<Pick<Of<'polygon'>, 'points' | 'curves' | 'style'>> = {}): Of<'polygon'> {
  return { ...base(opts, 'Area 1'), kind: 'polygon', points: opts.points ?? [[0, 0], [1, 0], [1, 1]], ...(opts.curves && { curves: opts.curves }), style: opts.style ?? DEFAULT_AREA_STYLE }
}

export function rectangleDrawing(opts: Base & Partial<Pick<Of<'rectangle'>, 'corners' | 'rotation' | 'style'>> = {}): Of<'rectangle'> {
  return { ...base(opts, 'Rectangle 1'), kind: 'rectangle', corners: opts.corners ?? [[0, 1], [1, 0]], ...(opts.rotation !== undefined && { rotation: opts.rotation }), style: opts.style ?? DEFAULT_AREA_STYLE }
}

export function circleDrawing(opts: Base & Partial<Pick<Of<'circle'>, 'center' | 'radiiM' | 'rotation' | 'style'>> = {}): Of<'circle'> {
  return { ...base(opts, 'Circle 1'), kind: 'circle', center: opts.center ?? [0, 0], radiiM: opts.radiiM ?? [100, 100], ...(opts.rotation !== undefined && { rotation: opts.rotation }), style: opts.style ?? DEFAULT_AREA_STYLE }
}

export function routeDrawing(opts: Base & { stops?: LngLat[]; path?: LngLat[]; legs?: RouteLeg[]; style?: Of<'route'>['style'] } = {}): Of<'route'> {
  const stops = opts.stops ?? [[0, 0], [1, 1]]
  return {
    ...base(opts, 'Route 1'),
    kind: 'route',
    stops,
    path: opts.path ?? stops,
    legs: opts.legs ?? stops.slice(1).map(() => ({ routed: true })),
    style: opts.style ?? DEFAULT_STROKE_STYLE,
  }
}

export function curvedTextDrawing(opts: Base & Partial<Pick<Of<'curvedText'>, 'points' | 'curves' | 'text' | 'style'>> = {}): Of<'curvedText'> {
  return {
    ...base(opts, 'Curved text 1'), kind: 'curvedText', points: opts.points ?? [[0, 0], [1, 0], [2, 1]], ...(opts.curves && { curves: opts.curves }),
    text: opts.text ?? 'Label', style: opts.style ?? DEFAULT_TEXT_STYLE,
  }
}
