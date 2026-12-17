import type { PinDrawing } from '../drawings/model'
import { fail, isColor as isAnyColor, isNum, isRecord } from '../drawings/validate'
import { isIconName, type IconName } from './icons'

export type { IconName }

export const MARKER_FONTS = ['Segoe UI', 'Bahnschrift', 'Arial', 'Georgia', 'Trebuchet MS', 'Impact', 'Consolas'] as const
export type MarkerFont = (typeof MARKER_FONTS)[number]

export interface MarkerText {
  font: MarkerFont
  weight: 'regular' | 'bold'
  size: number
  color: string
  uppercase: boolean
  letterSpacing: number
}
/** zoom >= 1; x and y in -1..1 pan the picture inside its frame. */
export interface MarkerPhoto { src: string; zoom: number; x: number; y: number }
export interface Shadow { on: boolean; color: string; blur: number; offsetY: number }
export type CardSide = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

const DEFAULT_CARD_OFFSET_X = 76
const DEFAULT_CARD_OFFSET_Y = 54
const CARD_SIDE_SIGNS: Record<CardSide, readonly [number, number]> = {
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
  nw: [-1, -1],
}

export function defaultCardOffset(side: CardSide): { x: number; y: number } {
  const [dx, dy] = CARD_SIDE_SIGNS[side]
  return { x: dx * DEFAULT_CARD_OFFSET_X, y: dy * DEFAULT_CARD_OFFSET_Y }
}

type BadgeShape = 'circle' | 'rounded' | 'hexagon'

export type MarkerSettings =
  | { design: 'photoCircle'; photo: MarkerPhoto | null; ringColor: string; ringWidth: number; shadow: Shadow; labelSide: 'below' | 'right'; text: MarkerText }
  | { design: 'pulseCallout'; dotColor: string; ringColor: string; leader: 'elbow' | 'straight' | 'none'; cardSide: CardSide; cardOffset: { x: number; y: number }; cardColor: string; radius: number; glow: boolean; arrow: boolean; text: MarkerText }
  | { design: 'iconBadge'; icon: IconName; shape: BadgeShape; iconColor: string; border: { width: number; color: string }; shadow: Shadow }
  | { design: 'iconPill'; icon: IconName | null; shape: 'pill' | 'box' | 'tag'; outline: { width: number; color: string }; tail: boolean; text: MarkerText }
  | { design: 'photoPin'; photo: MarkerPhoto | null; icon: IconName | null; groundShadow: boolean; text: MarkerText }
  | { design: 'numberedStop'; number: { auto: true } | { auto: false; value: string }; letters: boolean; shape: BadgeShape; numberColor: string; text: MarkerText }
  | { design: 'glassChip'; dotColor: string; glow: boolean; tint: string; tintOpacity: number; subtitle: string; text: MarkerText; subtext: MarkerText }
  | { design: 'infoCard'; photo: MarkerPhoto | null; detail: string; theme: 'light' | 'dark'; tailSide: 'bottom' | 'left' | 'right' | 'top'; text: MarkerText; subtext: MarkerText }
  | { design: 'flag'; flagShape: 'swallowtail' | 'straight'; poleHeight: number; text: MarkerText }
  | { design: 'spotlight'; radiusM: number; dim: number; ring: 'solid' | 'dashed'; ringColor: string; ringWidth: number; text: MarkerText }
  | { design: 'logoBadge'; image: MarkerPhoto | null; emoji: string; tile: 'circle' | 'rounded' | 'square'; tileColor: string; tail: boolean }
  | { design: 'pulseDot'; rings: 1 | 2 | 3; glow: boolean }

export type MarkerDesign = 'classic' | MarkerSettings['design']

export const MARKER_DESIGNS: { id: MarkerDesign; name: string }[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'photoCircle', name: 'Photo circle' },
  { id: 'pulseCallout', name: 'Pulse callout' },
  { id: 'iconBadge', name: 'Icon badge' },
  { id: 'iconPill', name: 'Icon pill' },
  { id: 'photoPin', name: 'Photo pin' },
  { id: 'numberedStop', name: 'Numbered stop' },
  { id: 'glassChip', name: 'Glass chip' },
  { id: 'infoCard', name: 'Info card' },
  { id: 'flag', name: 'Flag' },
  { id: 'spotlight', name: 'Spotlight' },
  { id: 'logoBadge', name: 'Logo badge' },
  { id: 'pulseDot', name: 'Pulse dot' },
]

const INK = '#0f172a'
const WHITE = '#ffffff'

export const INFO_CARD_THEME_COLORS = {
  dark: { text: WHITE, subtext: '#cbd5e1' },
  light: { text: INK, subtext: '#475569' },
} as const

const text = (over: Partial<MarkerText> = {}): MarkerText =>
  ({ font: 'Segoe UI', weight: 'bold', size: 14, color: INK, uppercase: false, letterSpacing: 0, ...over })
const shadow = (on = true): Shadow => ({ on, color: '#00000066', blur: 6, offsetY: 2 })

export const MARKER_DEFAULTS: { [D in MarkerSettings['design']]: Extract<MarkerSettings, { design: D }> } = {
  photoCircle: { design: 'photoCircle', photo: null, ringColor: WHITE, ringWidth: 4, shadow: shadow(), labelSide: 'below', text: text() },
  pulseCallout: { design: 'pulseCallout', dotColor: '#e11d48', ringColor: WHITE, leader: 'elbow', cardSide: 'ne', cardOffset: defaultCardOffset('ne'), cardColor: INK, radius: 8, glow: true, arrow: false, text: text({ color: WHITE }) },
  iconBadge: { design: 'iconBadge', icon: 'star', shape: 'circle', iconColor: WHITE, border: { width: 3, color: WHITE }, shadow: shadow() },
  iconPill: { design: 'iconPill', icon: 'star', shape: 'pill', outline: { width: 2, color: WHITE }, tail: true, text: text({ color: WHITE }) },
  photoPin: { design: 'photoPin', photo: null, icon: 'star', groundShadow: true, text: text() },
  numberedStop: { design: 'numberedStop', number: { auto: true }, letters: false, shape: 'circle', numberColor: WHITE, text: text() },
  glassChip: { design: 'glassChip', dotColor: '#38bdf8', glow: true, tint: INK, tintOpacity: 0.7, subtitle: '', text: text({ color: WHITE }), subtext: text({ weight: 'regular', size: 11, color: '#cbd5e1' }) },
  infoCard: { design: 'infoCard', photo: null, detail: '', theme: 'dark', tailSide: 'bottom', text: text({ color: INFO_CARD_THEME_COLORS.dark.text }), subtext: text({ weight: 'regular', size: 11, color: INFO_CARD_THEME_COLORS.dark.subtext }) },
  flag: { design: 'flag', flagShape: 'swallowtail', poleHeight: 40, text: text({ color: WHITE }) },
  spotlight: { design: 'spotlight', radiusM: 500, dim: 0.35, ring: 'solid', ringColor: WHITE, ringWidth: 3, text: text() },
  logoBadge: { design: 'logoBadge', image: null, emoji: '⭐', tile: 'rounded', tileColor: WHITE, tail: true },
  pulseDot: { design: 'pulseDot', rings: 2, glow: true },
}

// ---- validation -------------------------------------------------------

/** Marker colors are hex (#rgb to #rrggbbaa), so a name like "red" is rejected. */
const isColor = (v: unknown): boolean => isAnyColor(v) && /^#[0-9a-f]{3,8}$/i.test(v as string)
const bool = (v: unknown): v is boolean => typeof v === 'boolean'
const str = (v: unknown): v is string => typeof v === 'string'
const oneOf = (...values: readonly unknown[]) => (v: unknown): boolean => values.includes(v)
const range = (min: number, max: number) => (v: unknown): boolean => isNum(v) && v >= min && v <= max
const nonNeg = (v: unknown): boolean => isNum(v) && v >= 0

const isTextSettings = (v: unknown): boolean =>
  isRecord(v) && oneOf(...MARKER_FONTS)(v.font) && oneOf('regular', 'bold')(v.weight) && range(1, 200)(v.size) &&
  isColor(v.color) && bool(v.uppercase) && isNum(v.letterSpacing)

const isPhoto = (v: unknown): boolean => v === null || (isRecord(v) && str(v.src) && isNum(v.zoom) && v.zoom >= 1 &&
  range(-1, 1)(v.x) && range(-1, 1)(v.y))
const isShadow = (v: unknown): boolean => isRecord(v) && bool(v.on) && isColor(v.color) && nonNeg(v.blur) && isNum(v.offsetY)
const isStroke = (v: unknown): boolean => isRecord(v) && nonNeg(v.width) && isColor(v.color)
const isOptionalIcon = (v: unknown): boolean => v === null || isIconName(v)
const isNumber = (v: unknown): boolean =>
  isRecord(v) && (v.auto === true || (v.auto === false && str(v.value)))

const CARD_SIDES = oneOf('n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw')
const BADGE_SHAPES = oneOf('circle', 'rounded', 'hexagon')

type Field = (v: unknown) => boolean
const FIELDS: { [D in MarkerSettings['design']]: Record<Exclude<keyof Extract<MarkerSettings, { design: D }>, 'design'>, Field> } = {
  photoCircle: { photo: isPhoto, ringColor: isColor, ringWidth: nonNeg, shadow: isShadow, labelSide: oneOf('below', 'right'), text: isTextSettings },
  pulseCallout: { dotColor: isColor, ringColor: isColor, leader: oneOf('elbow', 'straight', 'none'), cardSide: CARD_SIDES, cardOffset: (v) => v === undefined || (isRecord(v) && isNum(v.x) && isNum(v.y)), cardColor: isColor, radius: nonNeg, glow: bool, arrow: bool, text: isTextSettings },
  iconBadge: { icon: isIconName, shape: BADGE_SHAPES, iconColor: isColor, border: isStroke, shadow: isShadow },
  iconPill: { icon: isOptionalIcon, shape: oneOf('pill', 'box', 'tag'), outline: isStroke, tail: bool, text: isTextSettings },
  photoPin: { photo: isPhoto, icon: isOptionalIcon, groundShadow: bool, text: isTextSettings },
  numberedStop: { number: isNumber, letters: bool, shape: BADGE_SHAPES, numberColor: isColor, text: isTextSettings },
  glassChip: { dotColor: isColor, glow: bool, tint: isColor, tintOpacity: range(0, 1), subtitle: str, text: isTextSettings, subtext: isTextSettings },
  infoCard: { photo: isPhoto, detail: str, theme: oneOf('light', 'dark'), tailSide: oneOf('bottom', 'left', 'right', 'top'), text: isTextSettings, subtext: isTextSettings },
  flag: { flagShape: oneOf('swallowtail', 'straight'), poleHeight: nonNeg, text: isTextSettings },
  spotlight: { radiusM: (v) => isNum(v) && v > 0, dim: range(0, 1), ring: oneOf('solid', 'dashed'), ringColor: isColor, ringWidth: nonNeg, text: isTextSettings },
  logoBadge: { image: isPhoto, emoji: str, tile: oneOf('circle', 'rounded', 'square'), tileColor: isColor, tail: bool },
  pulseDot: { rings: oneOf(1, 2, 3), glow: bool },
}

/** Throws "Invalid drawing data." unless every field of the design is present and valid. */
export function checkMarker(value: unknown): void {
  if (!isRecord(value) || !Object.hasOwn(FIELDS, value.design as string)) fail()
  const fields = FIELDS[value.design as MarkerSettings['design']] as Record<string, Field>
  for (const [key, check] of Object.entries(fields)) if (!check(value[key])) fail()
}

/** Picks a design: position, label, color and size stay; everything else takes the design's defaults. */
export function switchDesign(drawing: PinDrawing, design: MarkerDesign): PinDrawing {
  const marker = design === 'classic' ? null : structuredClone(MARKER_DEFAULTS[design])
  return { ...drawing, style: { ...drawing.style, marker } }
}
