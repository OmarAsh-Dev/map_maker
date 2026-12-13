# Search, road widths and selection shortcuts: design

Date: 2026-12-13 · Status: approved in conversation, pending doc review

Three small features for Map Maker. The After Effects project export is a separate project with its own design; it comes next.

## Why

The user builds styled map exports for motion graphics. Getting to a place currently means panning by hand. Roads can be recolored but not thickened or thinned. The crop selection has no keyboard modifiers, while the user's muscle memory is Photoshop's marquee tool.

## Goals

1. **Search and glide.** Type a place name, pick a result, and the map glides there and frames it.
2. **Road width.** Each road type gets a width control that carries through to every export.
3. **Selection shortcuts.** Photoshop marquee modifiers while drawing or resizing the crop.

## Non-goals

- Reverse geocoding, saved places, or search history.
- Width controls for categories other than roads. The width code should be reusable, but only road categories get the slider now.
- Rebinding the shortcuts.

## Anti-goals

- Search must not need an API key or account (the project rule for OpenFreeMap applies in spirit).
- Width changes must not break existing presets or flatten the zoom-dependent width curves in the basemap styles.
- Alt must not pop up the Electron menu bar mid-drag.

## Approaches considered

**Search provider.**
- **Photon (`https://photon.komoot.io/api/`), chosen.** It's free, needs no key, is built on OSM data, and is meant for search-as-you-type.
- Nominatim: free, but its usage policy forbids autocomplete, so it would only work as submit-to-search.
- A bundled offline place list: no network needed, but it only covers cities, and it's heavy.

**Width control.**
- **A multiplier (0.25×–4×, default 1×), chosen.** It scales the basemap's existing `line-width` values, including the outputs of zoom interpolations, so roads still taper with zoom.
- A fixed pixel width: simpler to explain, but it replaces the zoom curve, so roads look wrong when you zoom out.

**Shortcuts:** match Photoshop rather than invent our own, as the user asked.

## Design

### 1. Search and glide
- A search box overlaid at the top-left of the map:
  ```
  ┌──────────────────────────────┐
  │ 🔍 Search a place…           │
  │  Cairo, Egypt                │
  │  Cairo, Illinois, USA        │
  └──────────────────────────────┘
  ```
- It queries Photon after 3+ characters, debounced about 300 ms, with `limit=6` and `lang` = the UI default. It cancels a request still in flight when a new one starts, and calls `fetch` from the renderer (there is no CSP in `index.html`; nothing in main needs to change).
- Each result shows its name plus city/state/country. Pick a result with a click or with ↑/↓ and Enter.
- On pick: if Photon returns an `extent`, call `map.fitBounds(extent, { padding, duration ≈ 2s })`; otherwise call `map.flyTo({ center, zoom by type })`, using about 16 for street or house results and about 12 for cities. The animated glide is the point.
- Esc clears and closes the list. A network failure shows "Search unavailable" in the list and nothing else.
- It doesn't touch the crop selection. If a crop exists, it stays where it was in geographic coordinates (current behavior on pan).

### 2. Road width
- `CategoryDetailPanel` shows a **Width** slider (0.25×–4×, step 0.05, with a numeric readout and a reset to 1×) for the `road` group and each `road.*` child.
- Implementation: a new `CategoryPatch.widthScale`. `applyCategoryPatch` multiplies `line-width` on the category's line layers, **fill and casing** both, so outlines stay proportional. It reuses the expression-aware scaling in `scaleStyle.ts` (`scaleValue`).
- **Idempotent:** on first change, store the layer's original `line-width` in `layer.metadata` (the same pattern as `STROKE_COLOR`), and always compute from original × scale. Store the scale in metadata too, so `readCategory` can show it.
- Presets are style JSON, so the metadata rides along. Old presets without it read as 1×.
- Exports already scale `line-width` by the export/view ratio, so widths need no export changes. Add a test that confirms export scaling composes with the width scale.

### 3. Selection shortcuts (`CropOverlay`)
| Key | While drawing a new crop | While resizing by a handle |
|---|---|---|
| Alt | grow from the start point as center | resize symmetrically around the center |
| Shift | constrain to square, or to the locked ratio if one is set | keep the current aspect ratio, or the locked ratio |
| Alt+Shift | both | both |
| Space (hold) | move the rectangle being drawn; drawing resumes on release | — |
| Esc | cancel the in-progress drag and restore the previous crop | same |

- Read modifiers from pointer events (`altKey`, `shiftKey`), so pressing or releasing a key mid-drag updates live, as in Photoshop. Track Space and Esc with window `keydown`/`keyup` while a drag is active.
- **Alt and the menu bar:** `src/main/index.ts` uses `autoHideMenuBar: true`, so pressing Alt alone shows the menu bar. The app has no menu the user needs, so remove it (`win.removeMenu()` or `Menu.setApplicationMenu(null)`). Check that this doesn't break dev shortcuts the team relies on (devtools via F12 or Ctrl+Shift+I); re-add those as explicit shortcuts if needed.
- `preventDefault` on Space during a drag, so the page doesn't scroll and focused buttons don't activate.
- Keep the output clamped to the 16,384 px cap and the map bounds.

## Constraints

- No new dependencies. Photon is plain `fetch`; everything else is existing code.
- Tests: vitest with a per-file `// @vitest-environment jsdom` header. Mock `fetch` for search, unit-test the width math on expression styles, and test modifier geometry in `CropOverlay.test.tsx`.

## Left to the builder
- Exact zoom levels per Photon result type, and the debounce timing.
- The slider's visual design, matching the existing sidebar controls.
- Whether the search box collapses to an icon on narrow windows.
