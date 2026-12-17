# Marker Gallery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Pin tool into a Marker tool with a gallery of 12 ready-made, full-color, customizable marker designs (plus Classic). Markers look the same on screen and in every export up to 16K.

**Architecture:**
- **Data:** each `pin` drawing keeps its kind, label, color and size. It gains `style.marker`, a typed, design-tagged settings object; `null` means Classic.
- **Drawing:** a pure canvas renderer draws each marker's picture from its settings at a given scale and pixel ratio.
- **Preview and export:** pictures are prepared asynchronously, cached, and added to MapLibre as full-color images (`sdf: false`). Each map (the preview, and the export's chunk map) gets them at its own pixel ratio, so a 16K export has full detail.
- **Spotlight:** its dimming and ring are real map layers (a fill with a hole, and a line), because they scale with the map.

**Tech Stack:** React, TypeScript, Zustand, MapLibre GL JS, Canvas 2D, Electron IPC, Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-17-pro-drawing-and-markers-design.md`, section 3 "Marker gallery", "Data model changes" and "Risks". The drawing-feel work it builds on is merged into `main` (`7add263`).

## Global Constraints

- No new npm dependencies.
- Icon shapes are copied from **Lucide** (ISC license) into one source file, together with Lucide's license notice.
- Each marker is drawn by Map Maker on a canvas and added to MapLibre as a full-color image: `sdf: false`, anchored at the marked spot, in a symbol layer with `icon-allow-overlap: true` and `icon-ignore-placement: true`. Markers keep their size on screen as the map zooms.
- Picking a design keeps the marker's position, name/text (`label`) and main color (`style.color`). Everything else takes that design's defaults.
- Every design also has **size** and **opacity**. Text inside designs has **font, weight, size, color and uppercase**.
- Fonts in designs: `Segoe UI`, `Bahnschrift`, `Arial`, `Georgia`, `Trebuchet MS`, `Impact`, `Consolas`; default `Segoe UI`. Classic markers keep the map's Noto Sans label (today's code, unchanged).
- Images are chosen from PNG, JPG, WebP or SVG, shrunk to at most **1024 px** on the long side, and stored in the drawing as a data URL. SVGs are rasterized at the same size.
- The map area file cap rises from **17 MB to 64 MB**. Larger areas are refused with "Choose a map area file no larger than 64 MB."
- Saved maps open unchanged: version 1 areas, and version 2 areas without `marker`, load as Classic. Area files stay `version: 2`.
- Every action is one undo step: a design switch, a setting change gesture, choosing a photo, a radius drag.
- Keys unchanged (V, T, K, P, L, G, R, C, U, Esc, ?). The P key picks the Marker tool, as it picks Pin today.
- Export margins include a picture's full extent: shadows, glows, cards and leaders.
- A picture larger than **4096 px** on a side is drawn at a lower pixel ratio so it fits, and the export reports that in a warning.
- Commits use conventional messages with no `Co-Authored-By` or "Generated with" lines.
- The full suite runs with `npx vitest run --maxWorkers=4`.

## Review Focus

1. **Arabic and other right-to-left text in cards, pills and labels.** People expect correct shaping, nothing reversed or cut off, and a card wide enough for the text. Test in Task 3: the text reaches `fillText` unchanged, and the card width comes from `measureText`.
2. **Very long text.** A 300-character title must not make a picture thousands of px wide. Text is capped at 480 logical px and ends in "…". Test in Task 3.
3. **A photo that fails to decode** (corrupt data URL, or an SVG that won't rasterize). The marker still draws, with a grey placeholder and an image icon, and nothing throws. Test in Task 4.
4. **Opening older areas.** A version 1 area, and a version 2 area from the drawing-feel build (pins without `marker`), open as Classic and render exactly as before. Test in Task 1.
5. **A 16K export of a large card at a high pixel ratio.** The picture is capped at 4096 px, the export finishes, and a warning names the marker. Test in Task 7.

---

## File Structure

New folder `src/renderer/src/lib/markers/` (inside the renderer, not a new top-level folder):
- `model.ts`: marker types, the design list, defaults, validation and `switchDesign`.
- `icons.ts`: about 30 Lucide icons as path data, the Lucide license notice, and `searchIcons`.
- `render.ts`: the pure renderer, drawing on a `MarkerContext` (a subset of `CanvasRenderingContext2D`), with layout helpers.
- `designs/*.ts`: one file per group of designs, each exporting draw and measure functions that `render.ts` dispatches to.
- `numbering.ts`: automatic numbers for numbered stops.
- `images.ts`: the picture cache, photo decoding, `prepareMarkerImages` and `markerImageId`.
- `spotlight.ts`: the spotlight's dim polygon with a hole, and its ring.
- `photo.ts`: shrinking a chosen file to at most 1024 px.

Modified:
- `lib/drawings/model.ts`: `PinStyle` gains `opacity` and `marker`, plus validation and defaults.
- `lib/drawings/layers.ts`: the pin branch for designed markers and spotlight layers.
- `lib/drawings/images.ts`: `addDrawingImages` also adds cached marker pictures.
- `lib/drawings/syncDrawings.ts` and `components/drawing/DrawingLayers.tsx`: prepare pictures, then sync.
- `lib/exportEngine.ts`: prepare pictures on the chunk map, margins, and warnings.
- `lib/chunkRenderer.ts`: expose the chunk map for preparation.
- `components/ExportDialog.tsx`: show warnings.
- `components/drawing/DrawingStylePanel.tsx`: the gallery and per-design fields.
- New components in `components/drawing/`: `MarkerGallery.tsx`, `MarkerFields.tsx`, `IconPicker.tsx`.
- `components/drawing/StyleBar.tsx`, `components/drawing/DrawingHandles.tsx` (spotlight radius handle), `lib/drawings/controls.ts` (guide text).
- `src/main/mapArea.ts` (64 MB), `src/main/index.ts` and `src/preload/index.ts` (image picker IPC).

---

### Task 1: Marker data model

**Files:**
- Create: `src/renderer/src/lib/markers/model.ts`
- Modify: `src/renderer/src/lib/drawings/model.ts` (`PinStyle`, `DEFAULT_PIN_STYLE`, the `pin` case of `checkDrawing`, `withDefaults`)
- Test: `src/renderer/src/lib/markers/model.test.ts`, `src/renderer/src/lib/drawings/model.test.ts`

**Interfaces:**
- Produces, in `lib/markers/model.ts`:

```ts
export const MARKER_FONTS = ['Segoe UI', 'Bahnschrift', 'Arial', 'Georgia', 'Trebuchet MS', 'Impact', 'Consolas'] as const
export type MarkerFont = (typeof MARKER_FONTS)[number]
export interface MarkerText { font: MarkerFont; weight: 'regular' | 'bold'; size: number; color: string; uppercase: boolean; letterSpacing: number }
export interface MarkerPhoto { src: string; zoom: number; x: number; y: number }  // zoom ≥ 1; x, y in -1..1 (pan inside the frame)
export type IconName = /* the 30 names from Task 2's ICON_NAMES */ string
export interface Shadow { on: boolean; color: string; blur: number; offsetY: number }

export type MarkerSettings =
  | { design: 'photoCircle'; photo: MarkerPhoto | null; ringColor: string; ringWidth: number; shadow: Shadow; labelSide: 'below' | 'right'; text: MarkerText }
  | { design: 'pulseCallout'; dotColor: string; ringColor: string; leader: 'elbow' | 'straight' | 'none'; cardSide: CardSide; cardColor: string; radius: number; glow: boolean; arrow: boolean; text: MarkerText }
  | { design: 'iconBadge'; icon: IconName; shape: 'circle' | 'rounded' | 'hexagon'; iconColor: string; border: { width: number; color: string }; shadow: Shadow }
  | { design: 'iconPill'; icon: IconName | null; shape: 'pill' | 'box' | 'tag'; outline: { width: number; color: string }; tail: boolean; text: MarkerText }
  | { design: 'photoPin'; photo: MarkerPhoto | null; icon: IconName | null; groundShadow: boolean; text: MarkerText }
  | { design: 'numberedStop'; number: { auto: true } | { auto: false; value: string }; letters: boolean; shape: 'circle' | 'rounded' | 'hexagon'; numberColor: string; text: MarkerText }
  | { design: 'glassChip'; dotColor: string; glow: boolean; tint: string; tintOpacity: number; subtitle: string; text: MarkerText; subtext: MarkerText }
  | { design: 'infoCard'; photo: MarkerPhoto | null; detail: string; theme: 'light' | 'dark'; tailSide: 'bottom' | 'left' | 'right' | 'top'; text: MarkerText; subtext: MarkerText }
  | { design: 'flag'; flagShape: 'swallowtail' | 'straight'; poleHeight: number; text: MarkerText }
  | { design: 'spotlight'; radiusM: number; dim: number; ring: 'solid' | 'dashed'; ringColor: string; ringWidth: number; text: MarkerText }
  | { design: 'logoBadge'; image: MarkerPhoto | null; emoji: string; tile: 'circle' | 'rounded' | 'square'; tileColor: string; tail: boolean }
  | { design: 'pulseDot'; rings: 1 | 2 | 3; glow: boolean }

export type CardSide = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
export type MarkerDesign = 'classic' | MarkerSettings['design']
export const MARKER_DESIGNS: { id: MarkerDesign; name: string }[]  // 13 entries in gallery order: Classic, then the spec's table order 1–12
export const MARKER_DEFAULTS: { [D in MarkerSettings['design']]: Extract<MarkerSettings, { design: D }> }
export function checkMarker(value: unknown): void         // throws Error('Invalid drawing data.') like model.ts's fail()
export function switchDesign(drawing: PinDrawing, design: MarkerDesign): PinDrawing
```

  - The main color is `style.color` for every design: photo ring fallback, callout card, badge fill, pill fill, pin body, stop badge, glass dot, card accent, flag, spotlight ring, logo tile, pulse dot.
  - The main text is `drawing.label`.
  - Size and opacity are `style.size` and `style.opacity`.
- Produces, in `lib/drawings/model.ts`: `export type PinDrawing = Extract<Drawing, { kind: 'pin' }>`. `PinStyle` gains `opacity: number` (default 1) and `marker: MarkerSettings | null` (default `null` = Classic). `DEFAULT_PIN_STYLE` gains both.
- Consumes: nothing new.

- [ ] **Step 1: Write the failing tests**

```ts
// lib/markers/model.test.ts
it('has 13 designs, Classic first, each non-classic with defaults that validate', () => {
  expect(MARKER_DESIGNS.map((d) => d.id)).toEqual(['classic', 'photoCircle', 'pulseCallout', 'iconBadge', 'iconPill', 'photoPin',
    'numberedStop', 'glassChip', 'infoCard', 'flag', 'spotlight', 'logoBadge', 'pulseDot'])
  for (const settings of Object.values(MARKER_DEFAULTS)) expect(() => checkMarker(settings)).not.toThrow()
  for (const s of Object.values(MARKER_DEFAULTS)) if ('text' in s) expect(s.text.font).toBe('Segoe UI')
})
it('switching design keeps position, label and color and takes the new defaults', () => {
  const pin = pinDrawing({ at: [31, 30], label: 'Najm', style: { ...DEFAULT_PIN_STYLE, color: '#123456', size: 2 } })
  const next = switchDesign(pin, 'pulseCallout')
  expect(next).toMatchObject({ at: [31, 30], label: 'Najm', style: { color: '#123456', size: 2, marker: MARKER_DEFAULTS.pulseCallout } })
  expect(switchDesign(next, 'classic').style.marker).toBeNull()
})
it('rejects a marker with a bad design, a font outside the list or a bad color', () => {
  expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, design: 'nope' })).toThrow('Invalid drawing data.')
  expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, text: { ...MARKER_DEFAULTS.iconPill.text, font: 'Comic Sans MS' } })).toThrow()
  expect(() => checkMarker({ ...MARKER_DEFAULTS.flag, text: { ...MARKER_DEFAULTS.flag.text, color: 'red' } })).toThrow()
})
// lib/drawings/model.test.ts
it('opens pins saved before markers existed as Classic with opacity 1', () => {
  const [pin] = normalizeDrawings([{ id: 'p', name: 'Pin 1', named: false, hidden: false, kind: 'pin', at: [31, 30], label: '',
    style: { shape: 'star', color: '#e11d48', size: 1, label: DEFAULT_TEXT_STYLE } }])
  expect(pin).toMatchObject({ style: { shape: 'star', marker: null, opacity: 1 } })
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/renderer/src/lib/markers src/renderer/src/lib/drawings/model.test.ts`. Expected: FAIL, with module `./model` not found under `markers` and `marker` undefined.

- [ ] **Step 3: Implement `lib/markers/model.ts` and the `PinStyle` changes**

`checkMarker` checks every field's type and enum against the union above. Use `isColor`/`isNum` as model.ts does (export them from model.ts). `MARKER_DEFAULTS` values are the builder's call: match the reference screenshots and the mockups at `.superpowers/brainstorm/1309-1797502394/content/marker-styles.html` if that file exists; otherwise pick restrained dark-card and white-ring looks. `IconName` comes from Task 2. Until then, type it as `string`, and validate it with `isIconName` once Task 2 lands. Task 2 tightens the type.

In drawings/model.ts:
- The `pin` case calls `checkMarker(style.marker)` when it is present and not null.
- It accepts `opacity` as optional.
- `withDefaults` fills `opacity: 1` and `marker: null` when they are missing, and fills a marker's missing optional keys from `MARKER_DEFAULTS[design]`.

- [ ] **Step 4: Run them and see them pass, then the drawing suite**

Run: `npx vitest run src/renderer/src/lib`. Expected: PASS.

- [ ] **Step 5: Commit**: `feat: marker designs and settings in the drawing model`

---

### Task 2: Lucide icons

**Files:**
- Create: `src/renderer/src/lib/markers/icons.ts`, `src/renderer/src/lib/markers/icons.test.ts`

**Interfaces:**
- Produces: `export const ICON_NAMES` (a readonly tuple of 30 names), `export type IconName = (typeof ICON_NAMES)[number]`, `export const ICONS: Record<IconName, { label: string; svg: string[] }>`, `export function isIconName(v: unknown): v is IconName`, and `export function searchIcons(query: string): IconName[]`.
  - `svg` is a list of SVG path `d` strings in Lucide's 24×24 viewBox, stroked with a 2-px width and round caps/joins. Convert circles and rects to path data, so the renderer only uses `Path2D`.
  - The 30 icons, with the Lucide name to copy each from:
    - hotel `hotel`, hospital `hospital`, pharmacy `pill`, shop `store`, mall `shopping-bag`, restaurant `utensils`, café `coffee`, school `school`, university `graduation-cap`, museum `landmark`
    - mosque `moon-star`, church `church`, park `trees`, beach `umbrella`, airport `plane`, train `train-front`, bus `bus`, metro `tram-front`, parking `square-parking`, fuel `fuel`
    - bank `banknote`, office `building-2`, home `house`, stadium `trophy`, gym `dumbbell`, viewpoint `binoculars`, star `star`, heart `heart`, flag `flag`, info `info`
  - Our names are the first word of each entry (`hotel`, `hospital`, `pharmacy` …), except café, which is `cafe`.
- Update `IconName` in Task 1's model to import from here, and use `isIconName` in `checkMarker`.

- [ ] **Step 1: Write the failing test**: `ICON_NAMES` has 30 entries. Every icon has at least one path, and `new Path2D(d)` would accept it (check with a regex `/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/`). `searchIcons('caf')` equals `['cafe']`. `searchIcons('')` returns all 30. Searching is case-insensitive over name and label.
- [ ] **Step 2: Run it and see it fail** (`npx vitest run src/renderer/src/lib/markers/icons.test.ts`): module not found.
- [ ] **Step 3: Implement `icons.ts`.** Copy each icon's SVG elements from the Lucide repository at a fixed release tag, from `https://raw.githubusercontent.com/lucide-icons/lucide/<tag>/icons/<name>.svg`. Record the tag in a header comment. Put Lucide's full `LICENSE` text in a block comment at the top: ISC, with the MIT notice for the Feather-derived portion. If the network is unavailable, report BLOCKED. Do not draw icons from memory.
- [ ] **Step 4: Run it and see it pass**, then `npm run typecheck`.
- [ ] **Step 5: Commit**: `feat: Lucide place icons for markers`

---

### Task 3: Marker renderer core and the text-led designs

**Files:**
- Create: `src/renderer/src/lib/markers/render.ts`, `src/renderer/src/lib/markers/designs/badges.ts` (iconBadge, numberedStop, pulseDot), `src/renderer/src/lib/markers/designs/labels.ts` (iconPill, pulseCallout, glassChip, flag, and the spotlight label)
- Test: `src/renderer/src/lib/markers/render.test.ts`, plus `src/renderer/src/lib/markers/testContext.ts` (a recording fake context)

**Interfaces:**
- Produces, in `render.ts`:

```ts
export type MarkerContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'closePath' | 'moveTo' | 'lineTo' | 'arc' | 'arcTo' | 'bezierCurveTo' | 'rect' | 'fill' | 'stroke'
  | 'clip' | 'fillText' | 'measureText' | 'drawImage' | 'translate' | 'scale' | 'setLineDash'> & {
  fillStyle: string | CanvasGradient; strokeStyle: string; lineWidth: number; font: string; globalAlpha: number
  shadowColor: string; shadowBlur: number; shadowOffsetY: number; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline
  letterSpacing: string; direction: CanvasDirection; lineCap: CanvasLineCap; lineJoin: CanvasLineJoin
  createRadialGradient: CanvasRenderingContext2D['createRadialGradient']
}
export interface MarkerInput { settings: MarkerSettings; color: string; label: string; size: number; opacity: number; stopText?: string }
export interface MarkerLayout { width: number; height: number; anchorX: number; anchorY: number }  // logical px, already multiplied by input.size
export interface DrawOptions { scale: number; photos: Map<string, CanvasImageSource | 'failed'>; drawPath: (ctx: MarkerContext, d: string) => void }
export function measureMarker(ctx: MarkerContext, input: MarkerInput): MarkerLayout
export function drawMarker(ctx: MarkerContext, input: MarkerInput, layout: MarkerLayout, opts: DrawOptions): void
export const MAX_TEXT_PX = 480
export function fitText(ctx: MarkerContext, text: string, maxPx: number): string   // adds '…' when cut
export function cssFont(text: MarkerText, scale: number): string                   // e.g. 'bold 14px "Segoe UI"'
```

  - `measureMarker` returns the picture's full extent, including shadows, glows, leaders and the pulse rings' outer edge, with the anchor at the marked spot.
  - `drawMarker` draws at `ctx` scale `opts.scale`; the caller sizes the canvas to `ceil(width × scale)` × `ceil(height × scale)`.
  - Icons are drawn with `opts.drawPath`. In production that is `(ctx, d) => ctx.stroke(new Path2D(d))`; in tests it is a recorder.
  - Text is drawn with `direction: 'inherit'` and never reversed or reshaped by our code. `uppercase` applies `toLocaleUpperCase()`.
- Produces: `designs/*.ts` export `measure*(ctx, input)` and `draw*(ctx, input, layout, opts)` functions per design. `render.ts` dispatches on `settings.design`.
- Consumes: Task 1's types, and Task 2's `ICONS`.

- [ ] **Step 1: Write the failing tests.** The fake context records calls and measures text as `text.length × size × 0.6`.

```ts
it('keeps Arabic text unchanged and sizes the pill to the measured text', () => {
  const ctx = recordingContext()
  const input = { settings: { ...MARKER_DEFAULTS.iconPill, icon: null }, color: '#111827', label: 'فندق ضحى', size: 1, opacity: 1 }
  const layout = measureMarker(ctx, input)
  drawMarker(ctx, input, layout, testOpts())
  expect(ctx.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['فندق ضحى'])
  expect(layout.width).toBeGreaterThan(8 * MARKER_DEFAULTS.iconPill.text.size * 0.6)
})
it('cuts very long text at 480 px with an ellipsis', () => {
  const ctx = recordingContext()
  const text = fitText(ctx, 'x'.repeat(300), MAX_TEXT_PX)
  expect(text.endsWith('…')).toBe(true)
  expect(ctx.measureText(text).width).toBeLessThanOrEqual(MAX_TEXT_PX)
})
it('uppercases callout text and places the card on the chosen side of the dot', () => {
  const ctx = recordingContext()
  const settings = { ...MARKER_DEFAULTS.pulseCallout, cardSide: 'ne' as const, text: { ...MARKER_DEFAULTS.pulseCallout.text, uppercase: true } }
  const layout = measureMarker(ctx, { settings, color: '#0f172a', label: 'Najm', size: 1, opacity: 1 })
  expect(layout.anchorX).toBeLessThan(layout.width / 2)      // card to the right
  expect(layout.anchorY).toBeGreaterThan(layout.height / 2)  // card above
  drawMarker(ctx, { settings, color: '#0f172a', label: 'Najm', size: 1, opacity: 1 }, layout, testOpts())
  expect(ctx.calls.some((c) => c.name === 'fillText' && c.args[0] === 'NAJM')).toBe(true)
})
it('scales the layout with size, and a pulse dot with 3 rings is wider than one with 1', () => {
  const ctx = recordingContext()
  const dot = (rings: 1 | 3, size: number) => measureMarker(ctx, { settings: { ...MARKER_DEFAULTS.pulseDot, rings }, color: '#e11d48', label: '', size, opacity: 1 })
  expect(dot(1, 2).width).toBeCloseTo(dot(1, 1).width * 2)
  expect(dot(3, 1).width).toBeGreaterThan(dot(1, 1).width)
})
it('numbered stop draws its stop text, or "?" when none is resolved', () => { /* stopText '3' → fillText '3'; undefined → '?' */ })
it('icon badge strokes every path of its icon', () => { /* drawPath called ICONS.hotel.svg.length times */ })
```

- [ ] **Step 2: Run them and see them fail** (`npx vitest run src/renderer/src/lib/markers/render.test.ts`).
- [ ] **Step 3: Implement `render.ts` and the two design files.**
  - Shapes and shadows use canvas shadow properties. Glows use `createRadialGradient`.
  - Opacity is `globalAlpha`.
  - The spotlight's picture is only its label, placed below the spot. Its ring and dimming are map layers (Task 6).
  - Draw each design to look like the reference screenshots: the ringed dot with an elbow leader to a dark card reading "NAJM ↗" in spaced capitals; dark icon badges; the "Dahra Residence Hotel" icon pill.
- [ ] **Step 4: Run them and see them pass**, then `npx vitest run src/renderer/src/lib`.
- [ ] **Step 5: Commit**: `feat: marker renderer with badge, pill, callout, chip, flag and dot designs`

---

### Task 4: Photo designs and image decoding

**Files:**
- Create: `src/renderer/src/lib/markers/designs/photos.ts` (photoCircle, photoPin, infoCard, logoBadge)
- Modify: `src/renderer/src/lib/markers/render.ts` (dispatch)
- Test: `src/renderer/src/lib/markers/render.test.ts`

**Interfaces:**
- Consumes: Task 3's `MarkerContext`, `DrawOptions.photos` (keyed by `MarkerPhoto.src`; the value `'failed'` marks an image that didn't decode).
- Produces: measure and draw functions for the four designs.
  - The photo is clipped to its frame (a circle, a pin head, a card thumbnail, a tile). It is scaled by `zoom` and panned by `x`/`y` × the spare width or height.
  - `logoBadge` draws `emoji` with `fillText` when `image` is null.

- [ ] **Step 1: Write the failing tests**
  - A photo circle with a decoded photo calls `arc`, then `clip`, then `drawImage` once.
  - With `photos` holding `'failed'` for its src, it draws no image and draws a grey placeholder fill and the `info` icon. It must not throw.
  - A photo circle with `labelSide: 'below'` has `anchorY` above the label: the label sits under the anchor.
  - An info card in the `dark` theme fills the card with a dark color (luminance < 0.2); in `light`, the fill's luminance is > 0.8.
  - A logo badge with `image: null, emoji: '🏨'` calls `fillText('🏨', …)`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement `designs/photos.ts`.**
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Commit**: `feat: photo circle, photo pin, info card and logo badge markers`

---

### Task 5: Marker pictures on the map

**Files:**
- Create: `src/renderer/src/lib/markers/images.ts`, `src/renderer/src/lib/markers/numbering.ts`
- Modify: `src/renderer/src/lib/drawings/layers.ts` (the pin branch), `src/renderer/src/lib/drawings/images.ts` (`addDrawingImages`, `registerDrawingImages`), `src/renderer/src/lib/drawings/syncDrawings.ts`, `src/renderer/src/components/drawing/DrawingLayers.tsx`
- Test: `src/renderer/src/lib/markers/images.test.ts`, `src/renderer/src/lib/markers/numbering.test.ts`, `src/renderer/src/lib/drawings/layers.test.ts`, `src/renderer/src/lib/drawings/syncDrawings.test.ts`

**Interfaces:**
- Produces, in `numbering.ts`: `export function stopTexts(drawings: Drawing[]): Map<string, string>`.
  - It covers visible numbered stops: automatic ones count from the **bottom of the drawings list** (the first placed is 1, or A with `letters`). Set values are used as they are, and the automatic count skips nothing.
  - *Plan ruling:* the list is newest-first, so counting from the bottom numbers stops 1, 2, 3 in the order they were placed. Reordering the list renumbers.
- Produces, in `markers/images.ts`:

```ts
export const MARKER_IMAGE_PREFIX = 'map-maker-marker:'
export const MAX_PICTURE_PX = 4096
export function markerImageId(drawing: PinDrawing, sizeScale: number, stopText?: string): string   // prefix + stable hash of design, settings, color, label, size, opacity, sizeScale, stopText
export function markerLayout(drawing: PinDrawing, sizeScale: number, stopText?: string): MarkerLayout  // measureMarker's layout × sizeScale, via a shared measuring context
export async function prepareMarkerImages(drawings: Drawing[], sizeScale: number, pixelRatio: number): Promise<string[]>  // returns warnings
export function cachedMarkerImage(id: string, pixelRatio: number): { image: ImageData | { width: number; height: number; data: Uint8ClampedArray }; pixelRatio: number } | null
export function setCanvasFactory(make: (w: number, h: number) => { getContext(type: '2d'): MarkerContext | null; } & CanvasImageSource): void  // tests swap in a fake
```

  - `prepareMarkerImages` decodes every photo src once, with `createImageBitmap` of a Blob from the data URL, cached by src; a failure is stored as `'failed'`. It renders each marker that isn't cached yet at `pixelRatio`.
  - If `ceil(markerLayout(...).width × pixelRatio)` or the height would pass `MAX_PICTURE_PX`, it lowers that marker's ratio to fit. It then adds a warning: `` `${drawing.name} is drawn at reduced detail (its picture would be wider than 4096 px).` ``
  - The cache keeps at most 300 pictures, dropping the oldest first.
- Modifies `drawingLayers(drawing, sizeScale, withText, stopText?)`: a pin with `style.marker !== null` gets one symbol layer, `${source}:marker`:
  - `icon-image`: `markerImageId(...)`, `icon-size`: 1, `icon-anchor`: `'top-left'`, `icon-offset`: `[-anchorX, -anchorY]` of `markerLayout(drawing, sizeScale, stopText)`. The picture's logical size already includes size and sizeScale, and `icon-allow-overlap` and `icon-ignore-placement` both true.
  - It has no `icon-color` and no MapLibre text layer: the label is in the picture. Classic pins are unchanged.
- Modifies `addDrawingImages(map, ids)`: for ids starting with `MARKER_IMAGE_PREFIX`, it uses `cachedMarkerImage(id, map.getPixelRatio())` and adds the image with `{ sdf: false, pixelRatio }`. It skips ids not in the cache yet.
- Modifies `syncDrawings(map, drawings, sizeScale)`: it computes `stopTexts` and passes each stop's text to `drawingLayers`. It also adds `'getPixelRatio'` to `SyncMap`.
- Modifies `DrawingLayers.tsx`: before each sync, it `await`s `prepareMarkerImages(visible drawings, sizeScale, map.getPixelRatio())`. Only then does it call `syncDrawings`, so a symbol never lays out before its image. A newer change cancels an older pending prepare (keep a counter).

- [ ] **Step 1: Write the failing tests**
  - numbering: three auto stops in list order `[c, b, a]` (a placed first) give `a → '1', b → '2', c → '3'`. With `letters`, they give `A, B, C`. A stop set by hand to `'9'` keeps `'9'`, and the others are numbered `1, 2`. A hidden stop isn't counted.
  - layers: a `pulseDot` pin gives exactly one layer with `'icon-anchor': 'top-left'` and no `icon-color`. A Classic pin still gives today's layers (keep the existing tests passing).
  - images: with a fake canvas factory, `prepareMarkerImages` then `cachedMarkerImage(id, 2)` returns pixel data `ceil(layout.width × 2)` wide. Two pins with the same settings share one id. Changing the label changes the id.
  - images: a callout whose picture would be 5000 px wide at ratio 4 returns one warning naming the drawing, and its cached width is ≤ 4096.
  - syncDrawings: a designed pin whose image is cached adds the image with `sdf: false` before its layer is added (reuse the order test at syncDrawings.test.ts:131).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** In production the canvas factory is `new OffscreenCanvas(w, h)`, or `document.createElement('canvas')` with width and height set. Pixel data comes from `getImageData`.
- [ ] **Step 4: Run them and see them pass**, then `npx vitest run src/renderer/src/lib src/renderer/src/components/drawing`.
- [ ] **Step 5: Commit**: `feat: show gallery markers on the map as full-color pictures`

---

### Task 6: Spotlight

**Files:**
- Create: `src/renderer/src/lib/markers/spotlight.ts`
- Modify: `src/renderer/src/lib/drawings/layers.ts` (`drawingSourceData` and `drawingLayers` for a spotlight pin), `src/renderer/src/lib/drawings/geometry.ts` (`drawingBounds` includes the radius), `src/renderer/src/components/drawing/DrawingHandles.tsx` (radius handle)
- Test: `src/renderer/src/lib/markers/spotlight.test.ts`, `src/renderer/src/lib/drawings/layers.test.ts`, `src/renderer/src/components/drawing/DrawingHandles.test.tsx`

**Interfaces:**
- Produces: `export function spotlightRing(center: LngLat, radiusM: number): LngLat[]`, a closed 128-point ring using `metresPerDegree` from geometry.ts. Also `export function spotlightDim(center: LngLat, radiusM: number): GeoJSON.Polygon`, whose outer ring is the world `[-180, -85.0511]…[180, 85.0511]` and whose hole is the ring.
- Layers for a spotlight pin, bottom to top:
  - `${source}:dim`, a fill, with `fill-color` `#000000` and `fill-opacity` `settings.dim × style.opacity`
  - `${source}:ring`, a line, with `line-color` `settings.ringColor`, `line-width` `settings.ringWidth × sizeScale`, and `line-dasharray` `[3, 2]` when dashed
  - then the marker picture layer from Task 5, which holds the label
- The source data carries three features with a `part` property (`'dim'`, `'ring'`, `'spot'`), and each layer filters on `part`.
- Radius handle: when exactly one spotlight is selected, a round handle sits on the ring's east point. Dragging it sets `radiusM` to the distance from the center in metres, at least 10. Each drag is one undo step: `checkpoint` once, then transient updates. Shift is not used.
- `drawingBounds` of a spotlight is the ring's bounds. The dim area is clipped to the export by its nature, so it is not included in bounds.

- [ ] **Step 1: Write the failing tests**
  - `spotlightRing([31, 30], 1000)` has 129 points, the first equal to the last, and every point is 1000 ± 1 m from the center (use the haversine helper from geometry if there is one; otherwise compute with `metresPerDegree`).
  - `spotlightDim` has two rings, and the second equals `spotlightRing`.
  - layers: a spotlight pin gives layer ids ending `:dim`, `:ring`, `:marker` in that order. With `ring: 'dashed'`, the ring has `line-dasharray`.
  - handles: dragging the radius handle 50 px east changes `radiusM`, and one `undo()` restores the old value.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Commit**: `feat: spotlight marker with dimmed surroundings and a radius handle`

---

### Task 7: Markers in exports

**Files:**
- Modify: `src/renderer/src/lib/exportEngine.ts` (prepare pictures, margins, warnings), `src/renderer/src/lib/chunkRenderer.ts` (a hook to prepare images on its map), `src/renderer/src/components/ExportDialog.tsx` (show warnings), `src/renderer/src/lib/drawings/layers.ts` (`withDrawings` passes stop texts)
- Test: `src/renderer/src/lib/exportEngine.test.ts`, `src/renderer/src/components/ExportDialog.test.tsx`

**Interfaces:**
- Consumes: Task 5's `prepareMarkerImages`, `markerLayout` and `stopTexts`.
- `RunExportOptions` gains `onWarning?: (message: string) => void`.
- Before the first chunk renders, `runExport` awaits `prepareMarkerImages(opts.drawings, drawingScale, exportPixelRatio)`, where `exportPixelRatio` is the pixel ratio the chunk map renders at (`ChunkRenderer`'s `pixelRatio`, × `factor` when the plan zoom is above the reference zoom, as the existing code computes). It passes each warning to `onWarning`.
- `ChunkRenderer.createMap` already calls `registerDrawingImages`. Because Task 5 made `addDrawingImages` read the cache at `map.getPixelRatio()`, the chunk map gets full-detail pictures with no further change. Verify this with a test rather than adding code.
- `drawingReachPx` for a pin with a marker is `max(width, height)` of `markerLayout(drawing, 1)`, which already includes `style.size`. For a spotlight, it is the picture reach only, since the ring is covered by bounds.
- `withDrawings(style, drawings, sizeScale, layoutZoom)` computes `stopTexts(drawings)` and passes each to `drawingLayers`. This applies to both flat exports and per-drawing passes.
- `ExportDialog` lists warnings under the progress bar in the same style as the attribution warning, and clears them when a new export starts.

- [ ] **Step 1: Write the failing tests**
  - exportEngine: a layered export of a pulse-callout pin gives its drawing pass a `marginPx` of at least `markerLayout(drawing, 1).width × drawingScale × factor`.
  - exportEngine: with a fake renderer and a fake canvas factory, `prepareMarkerImages` is called with the export's ratio before the first `renderChunk`, and a reduced-detail warning reaches `onWarning`.
  - ExportDialog: a warning given to `onWarning` shows as text in the dialog.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and see them pass.** Then run `npx vitest run --maxWorkers=4` and `npm run typecheck`.
- [ ] **Step 5: Commit**: `feat: export gallery markers at full detail with their full extent`

---

### Task 8: Choosing photos and the 64 MB area cap

**Files:**
- Create: `src/renderer/src/lib/markers/photo.ts`, `src/renderer/src/lib/markers/photo.test.ts`
- Modify: `src/main/mapArea.ts` (`MAX_AREA_BYTES`, `AREA_SIZE_ERROR`), `src/main/mapArea.test.ts`, `src/main/index.ts` (IPC `marker-image:choose`), `src/preload/index.ts` and its type declaration (`chooseMarkerImage`)

**Interfaces:**
- Main: `ipcMain.handle('marker-image:choose', …)` opens `dialog.showOpenDialog` with filters `[{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }]`. It returns `null` if cancelled. Otherwise it returns `{ name: string; mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'; base64: string }`, refusing files over 40 MB with `Error('Choose an image no larger than 40 MB.')`. The MIME type comes from the extension.
- Preload: `chooseMarkerImage(): Promise<{ name: string; mime: string; base64: string } | null>`.
- Renderer, `photo.ts`: `export async function shrinkImage(file: { mime: string; base64: string }, maxPx = 1024): Promise<string>`.
  - It returns a data URL: PNG for PNG, WebP and SVG input, so transparency is kept; JPEG at quality 0.9 for JPEG input.
  - The long side is at most `maxPx` and never upscaled. SVG is rasterized through an `Image` element at a long side of `maxPx`.
  - It throws `Error('This image could not be read.')` on a decode failure.
  - Tests inject the decoder and canvas through an optional second parameter, `deps`.
- mapArea: `MAX_AREA_BYTES = 64 * 1024 * 1024` and `AREA_SIZE_ERROR = 'Choose a map area file no larger than 64 MB.'`.

- [ ] **Step 1: Write the failing tests**
  - mapArea: a 40 MB area serializes and saves; a 65 MB one throws the new message.
  - photo: a 4000×2000 PNG gives a 1024×512 canvas draw. A 300×200 JPEG stays 300×200 and comes back as `image/jpeg`. An SVG gives a PNG data URL. A decoder that rejects gives the error message.
- [ ] **Step 2: Run them and see them fail** (`npx vitest run src/main/mapArea.test.ts src/renderer/src/lib/markers/photo.test.ts`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and see them pass**, then `npm run typecheck`.
- [ ] **Step 5: Commit**: `feat: choose marker photos and allow map areas up to 64 MB`

---

### Task 9: Gallery and design settings in the style panel

**Files:**
- Create: `src/renderer/src/components/drawing/MarkerGallery.tsx`, `src/renderer/src/components/drawing/MarkerFields.tsx`, `src/renderer/src/components/drawing/IconPicker.tsx`, `src/renderer/src/components/drawing/MarkerGallery.test.tsx`, `src/renderer/src/components/drawing/MarkerFields.test.tsx`
- Modify: `src/renderer/src/components/drawing/DrawingStylePanel.tsx` (the `pin` case)

**Interfaces:**
- Consumes:
  - `switchDesign` and `MARKER_DESIGNS`/`MARKER_FONTS` (Task 1)
  - `ICONS`/`searchIcons` (Task 2)
  - `measureMarker`/`drawMarker` (Tasks 3–4) for thumbnails
  - `window.api.chooseMarkerImage` and `shrinkImage` (Task 8)
  - the store's `update(id, patch, { transient })` and `checkpoint`, and `DrawingStylePanel`'s `useGesture`, `ColorInput`, `Slider`, `SelectInput` and `TextContent`
- `MarkerGallery({ drawing })`:
  - A `role="radiogroup"` labelled "Marker design", holding 13 `role="radio"` buttons named by `MARKER_DESIGNS[i].name`. Each shows a canvas thumbnail of that design, drawn with the marker's current color and label at 48 px. In jsdom, skip drawing when `getContext` returns null.
  - Picking a design is one `update` call, so it is one undo step.
- `MarkerFields({ drawing })` shows, for the current design:
  - the spec's settings for that design, in table order
  - then Size (0.5–4 ×) and Opacity (0–100 %)
  - then, for designs with text, the text block: Font (the 7 fonts), Weight, Size, Color, Uppercase, and Letter spacing
  - The label text uses the existing `TextContent`. Field labels are plain words ("Ring color", "Leader", "Card side" …).
- Photo fields: a "Choose image…" button calls `chooseMarkerImage` then `shrinkImage`, and sets `photo` (or `image`) with `zoom: 1, x: 0, y: 0` in one `update`. Zoom, horizontal and vertical sliders follow, and a "Remove image" button. Errors show inline as text under the button.
- `IconPicker({ value, onPick, allowNone })`: a search box and a grid of icon buttons, each named by the icon's label. It filters with `searchIcons`. "No icon" is offered when `allowNone`.
- Numbered stop: an "Automatic" checkbox; with it off, a text field (at most 3 characters) sets `number: { auto: false, value }`. A "Letters" checkbox follows.
- Classic keeps today's fields exactly (Shape, Color, Size, Label, Label position, Label text style). The gallery shows above them.

- [ ] **Step 1: Write the failing tests**
  - The gallery shows 13 designs with Classic checked for a new pin. Clicking "Pulse callout" sets `style.marker.design` to `'pulseCallout'`, keeps the label and color, and one `undo()` returns to Classic.
  - With a pulse callout, the fields "Leader", "Card side", "Card color", "Corner radius", "Glow", "Arrow", "Font", "Size" and "Opacity" are present. Setting Card side to "North-east" sets `cardSide: 'ne'`.
  - The icon picker: typing "caf" shows one icon button, "Café". Picking it sets `icon: 'cafe'`.
  - The photo: with `window.api.chooseMarkerImage` mocked to return a PNG and `shrinkImage` mocked to return `'data:image/png;base64,AA'`, clicking "Choose image…" sets `photo.src` to that value in one undo step.
  - The numbered stop: unchecking Automatic and typing `7` sets `number: { auto: false, value: '7' }`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** Keep each design's field list as data, `MARKER_FIELDS: Record<design, FieldSpec[]>` in `MarkerFields.tsx`, rendered by one loop, rather than 12 hand-written forms.
- [ ] **Step 4: Run them and see them pass**, then `npx vitest run src/renderer/src/components`.
- [ ] **Step 5: Commit**: `feat: marker gallery and design settings in the style panel`

---

### Task 10: Style bar, Marker tool and controls guide

**Files:**
- Modify: `src/renderer/src/components/drawing/StyleBar.tsx` (the `pin` controls), `src/renderer/src/lib/drawings/shared.ts`, `src/renderer/src/lib/drawings/model.ts` (`KIND_NAMES.pin` → `'Marker'`), `src/renderer/src/lib/drawings/controls.ts`, and their tests

**Interfaces:**
- StyleBar with one marker selected:
  - a "Design" select with the 13 names (one undo step, through `switchDesign`)
  - Color and Size
  - Opacity, for designed markers
  - Classic keeps Shape, Color and Size
- With several markers, shared Size stays (all of them are multipliers, ruling R14 of the drawing plan), and shared Color sets `style.color`.
- New markers are named "Marker 1", "Marker 2" … (`KIND_NAMES.pin = 'Marker'`). Existing names in saved files are not renamed.
- Controls guide, under Marker:
  - "Click the map: Place a marker"
  - "Pick a design in the style panel: Change the marker's look"
  - for spotlights, "Drag the round handle on the ring: Change the radius"

- [ ] **Step 1: Write the failing tests**
  - StyleBar: a selected Classic pin shows "Design". Choosing "Icon badge" sets `marker.design: 'iconBadge'` in one undo step.
  - A new marker placed with the Marker tool is named "Marker 1".
  - The controls guide's Marker section contains "Place a marker".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** Update older tests that expect "Pin 1" for newly placed markers.
- [ ] **Step 4: Run them and see them pass**, then the full suite and typecheck.
- [ ] **Step 5: Commit**: `feat: marker design in the style bar and Marker naming`

---

### Task 11: Full check

**Files:** none (fix only what this finds, in the task that owns it)

- [ ] **Step 1:** Run `npx vitest run --maxWorkers=4` and `npm run typecheck`. Both must pass.
- [ ] **Step 2: Real app** (`npm run dev`). Place one marker of each of the 13 designs. Check that:
  - Arabic text in a pill and a card reads correctly
  - a photo circle with a chosen JPG works, and a logo badge works with an SVG
  - a spotlight's radius handle works
  - switching designs keeps the label and color
  - undo steps back once per action
  - saving and reopening the area keeps everything
- [ ] **Step 3: Exports.** Export a crop holding several designs:
  - a 4K PNG
  - a layered PSD, where each marker should be its own layer
  - a 16K PNG
  
  Check each image: the markers are sharp, nothing is clipped at chunk edges, the spotlight's dimming covers the export outside the circle, and any reduced-detail warning is shown.
- [ ] **Step 4:** Open an area saved before this work (a version 1 file, or a version 2 file without markers). Pins must look exactly as before.

---

## Self-review notes

- **Spec coverage:**
  - Designs table: Tasks 1, 3, 4 and 6.
  - Numbering ruling: Task 5.
  - Spotlight as a fill with a hole: Task 6.
  - Fonts: Tasks 1 and 9.
  - Icons: Task 2.
  - Rendering approach A (full-color, `sdf: false`, overlap, cache, export redraw, margins, per-marker PSD layer): Tasks 5 and 7. The per-marker PSD layer already exists for every drawing; Task 11 verifies it.
  - Photos (1024 px, data URL, SVG) and the 64 MB cap: Tasks 8 and 9.
  - Old areas: Task 1.
  - Risk 3, the size cap and its warning: Tasks 5 and 7.
- **Rulings made in this plan:**
  - Automatic stop numbers count from the bottom of the list, in placement order (Task 5).
  - Area files stay version 2, with `marker` optional (Global Constraints).
  - The text cap is 480 px with an ellipsis (Task 3).
  - The picture cap is 4096 px (Task 5).
  - The image file limit is 40 MB before shrinking (Task 8).
  - New markers are named "Marker N" (Task 10).
- **Glass chip:** a see-through tint, with no backdrop blur (spec non-goal).
