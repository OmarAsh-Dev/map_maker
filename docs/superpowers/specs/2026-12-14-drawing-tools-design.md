# Drawing tools: design

Date: 2026-12-14 · Status: pending user approval

## Why

Artists who make map comps for motion graphics need their own marks on the map, not just a restyled basemap: a highlighted district, a labelled landmark, a route from A to B. Today Map Maker has no way to add them, and the user then has to redraw them in Photoshop or After Effects and line them up by hand. The user wants **labels, shapes, polygons and routes drawn in Map Maker and carried into every export**: PNG, PSD and After Effects. This was in the original vision ("overlays: markers, lines, shapes, text"; roadmap v1.3).

It comes **before** the approved After Effects export (`2026-12-14-after-effects-export-design.md`), so that export ships with drawings included. Order agreed with the user: drawing tools design → build drawing tools → build the AE export.

## Goals

1. Eight tools: **Select, Text, Pin, Line, Polygon, Rectangle, Circle, Route**.
2. Drawings are pinned to real map positions (longitude/latitude), so they stay in place when panning, zooming or changing the crop.
3. Drawings can be styled, selected, moved, reshaped, renamed, hidden, reordered, deleted, and undone/redone.
4. Drawings appear in **every export**: flat PNG, layered PSD and PNG folder, and (once it's built) After Effects.
5. Routes follow the roads from A to B (to C…), worked out inside Map Maker with no online service.

## Non-goals (this version)

- Click-to-highlight countries and states, and GeoJSON/GPX/KML/CSV import (roadmap v1.3; later).
- Free-hand drawing, curves (bezier), images or custom SVG pins.
- Map fonts other than those the style's glyph server provides (on screen and in PNG/PSD). The AE export may use any installed font.
- Routing across areas that aren't loaded (for example across a country), and turn restrictions or one-way streets.
- Drawings in style presets.

## Anti-goals

- A drawing that is in a different place, size or stacking order in an export than on screen.
- Drawings leaking into style presets, so a preset carries one city's marks onto another.
- Losing drawings: they must survive save/open of a map area and an app restart if the area was saved.
- A route that silently goes somewhere wrong. A leg that can't be routed is shown as such.

## Approaches

The user picked **A**.

- **A. Drawings as MapLibre layers, with our own editing (picked).** Each drawing is a GeoJSON feature rendered by MapLibre layers added on top of the style. Exports get drawings for free through the existing chunked renderer, and per-drawing PSD layers reuse the pass-mask mechanism. Editing handles are drawn in a React overlay, like the crop handles. No new libraries. Cost: on-map text is limited to the style's glyph fonts (Noto Sans Regular, Bold, Italic on OpenFreeMap).
- **B. As A, with the Terra Draw library for editing.** Less editing code, but a new dependency (needs approval) and its own interaction model, which conflicts with the crop tool's Shift/Alt behaviour.
- **C. An SVG layer over the map.** Easiest editing and any font on screen, but the 16K export would need a second renderer for drawings, chunked and kept aligned with the map: the most work and the most drift risk.

## Layout (user decision: "the mix")

- **Toolbar** at the bottom center of the map: Select · Text · Pin · Line · Polygon · Rectangle · Circle · Route. Always visible. Keys (*our call*): V, T, P, L, G (polygon), R, C, U (route); Esc returns to Select.
- **Sidebar tabs "Style | Draw"** at the top of the sidebar. Style is today's sidebar. Draw holds:
  - the **drawings list**: icon, name, eye (hide); click selects; double-click renames; drag to reorder (top of list draws on top);
  - the **selected drawing's style** below the list.
- **Automatic switching:** choosing a tool other than Select, or selecting a drawing (on the map or in the list), switches to Draw. Clicking a map category in Style stays on Style. The user can switch tabs by hand at any time.
- Nothing floats over the map apart from the toolbar and the selected drawing's handles.

Mockup: `.superpowers/brainstorm/145-1797201759/content/drawing-layout-mix.html` (not committed).

## Drawing each type (user-approved)

| Tool | How you draw it | Style |
|---|---|---|
| Text | click to place, type, Enter or click away to finish | font (Regular/Bold/Italic), size, color, halo color and width, opacity |
| Pin | click to place | shape (*our call:* classic pin, dot, ring, square), color, size; optional label shown beside it (same text style as Text) |
| Line | click points; double-click or Enter finishes; Backspace removes the last point | color, width, dashes (none, dashed, dotted), opacity, optional arrowhead at the end |
| Polygon | click points; click the first point or Enter closes | fill color and opacity; stroke color, width, dashes |
| Rectangle | drag; Shift = square, Alt = from center (same as the crop tool) | as Polygon |
| Circle | drag; Shift = circle (otherwise ellipse), Alt = from center | as Polygon |
| Route | click A, B, more stops; Enter finishes | as Line |

- **Default names** (*our call*): "Text 1", "Pin 1", "Line 1", "Area 1" (polygon), "Rectangle 1", "Circle 1", "Route 1". Text drawings are named after their text until renamed.
- **Default style** (*our call*): one accent color, `#e11d48`, 3 px strokes, 25 % fills, white halos; the last-used style per tool is remembered for the session.
- **Sizes:** widths and text sizes are in screen pixels at the zoom the drawing was made, and scale with the export factor like map lines do today (`scaleStyle`), so exports match the screen. *Builder's call:* whether drawings also scale with map zoom on screen; whatever is chosen, export must match the screen at the crop's reference zoom.
- **Rectangles and circles** are stored as their defining parameters (two corners; center plus radii in metres), and turned into polygons for rendering. A circle's radius is in metres so it stays the same ground size.

## Editing (user-approved)

- **Select tool** (and Esc after drawing): click a drawing on the map to select it (topmost wins); drag to move; drag handles to reshape:
  - Line, polygon: vertex handles; drag a midpoint handle to add a vertex; Alt-click (*our call*) a vertex to remove it.
  - Rectangle, circle: corner and edge handles with the same Shift/Alt rules as drawing.
  - Route: stop handles; dragging a stop re-routes.
  - Text, pin: move only.
- **Delete / Backspace** removes the selected drawing (when focus isn't in a text field).
- **Undo / Redo:** Ctrl+Z, Ctrl+Y (and Ctrl+Shift+Z) for drawing changes: add, delete, move, reshape, restyle, rename, reorder, hide. *Our call:* undo history covers drawings only, not map styling, and holds the last 100 steps.
- The crop tool and drawing tools don't run at once: entering crop mode sets the tool to Select; drawing a new shape leaves crop mode.

## Routes

- **Road graph:** built from road line features in the loaded tiles (`querySourceFeatures('openmaptiles', {sourceLayer: 'transportation'})`), with segment endpoints snapped together (*builder's call* on tolerance, about 1 m) into a graph of nodes and weighted edges (length in metres). Classes used: all motor roads plus `path`, `track` and `service` (*our call*); not rail, ferry or aerialway.
- **Shortest path:** Dijkstra or A* between the nodes nearest each stop, run per leg. Stops snap to the nearest road point.
- **Reusable:** the graph code is shared with the After Effects export, which collects and joins roads the same way (see that design's "Room for drawings"). Put it in its own module (`roadGraph.ts`, *our call* on the name).
- **When a leg can't be routed** (no connection inside the loaded tiles, or a stop off the road network by more than about 200 m, *our call*): that leg is drawn as a straight dashed line, and the route shows a warning in the list ("1 leg isn't on roads: zoom out or pan to load the area between stops").
- **Stored:** the stops *and* the computed path coordinates, so a saved route reopens identically even if tiles change. Re-routing only happens when a stop moves.
- **Loaded area:** the graph only knows tiles MapLibre has loaded. When computing, *builder's call*: either use what is loaded, or briefly fit the stops' bounds to load tiles first. Must not leave the camera moved.

## Data model

```ts
type DrawingKind = 'text' | 'pin' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'route'

interface Drawing {
  id: string            // uuid
  kind: DrawingKind
  name: string
  hidden: boolean
  geometry: ...         // per kind: [lng, lat] point(s); rectangle corners; circle center + radii (m) + rotation 0; route stops + path
  style: ...            // per kind, as in the table above
  label?: string        // text, pin
}
```

- **Store:** a new zustand store `drawingStore` (*our call*) holding the ordered list, selection, active tool, and undo history.
- **Saved with the map area:** `MapArea` (`src/main/mapArea.ts`) gains an optional `drawings: Drawing[]`. Version stays 1; older files without it open with no drawings. Validation rejects malformed drawings with a clear error. The 17 MB file limit still applies.
- **Not in presets:** drawings never enter the MapLibre style that presets save; they live only in the drawing store and are added to the map as runtime layers (below).

## Rendering

- One GeoJSON source per drawing, `map-maker-drawing:<id>`, and the layers it needs (fill, line, symbol, circle), placed **above all style layers**, in list order (top of list = top layer).
- Layer metadata marks them (`map-maker:drawing: <id>`), so style editing, the category panel, `layerMapBuilder` and presets ignore them.
- **Pins:** small SDF images added with `map.addImage` (one per shape), tinted with `icon-color`, so any color works with no extra images.
- **Arrowheads:** a symbol at the line's last point, rotated to the last segment (*builder's call* on the exact method).
- **Text and labels:** symbol layers with `text-allow-overlap` and `text-ignore-placement` on, so drawn text never disappears in collisions.
- **Style changes** (basemap swap, preset import) re-add the drawing layers on top.

## Export

- **Export style = map style + drawing layers**, built by one function (*our call:* `withDrawings(style, drawings)`), used for both the screen and every export, so they can't differ. Pin images are registered in the offscreen export map too.
- **Flat PNG:** drawings rendered with everything else, under the attribution.
- **Layered PSD and PNG folder:**
  - A new top group **"Drawings"**, above all map groups, with **one layer per visible drawing**, named as in the list, in list order.
  - A new pass kind `{ type: 'drawing'; id }` masks everything except that drawing's layers, like category passes. Map passes mask all drawing layers.
  - Hidden drawings are left out of every export.
- **After Effects** (built later, per its design): drawings go into `MAP_MAKER_DATA.overlays`, each as a native layer above the map layers: lines, polygons, rectangles, circles and routes as shape layers with Trim Paths (routes ordered A → B); text as text layers; pins as a shape layer plus a text layer. Not built in this project, but the data must carry everything AE needs (geometry in lng/lat, style, name, order).

## Constraints

- No new dependencies and no new top-level folders (project rule). Routing is our own code.
- No API keys or online services: tiles stay OpenFreeMap; routing is local.
- Windows desktop app; tests with vitest, jsdom per file.
- Exports up to 16,384 px must place drawings exactly where they are on screen at the crop.

## Risks

1. **Route quality:** road segments from vector tiles may not share exact endpoints across tile edges, breaking the graph. Plan's first task: a throwaway check on a real Cairo area, routing a few known A → B pairs and drawing the result.
2. **Pass count:** many drawings mean many PSD passes, each a full chunked render. If 30 drawings make the export too slow, the builder may render all drawings in a single pass and split them per drawing by masking in that pass only, and must measure first.
3. **Editing feel** without a library: hit-testing thin lines and small vertices needs tolerance (about 6 px). Use `queryRenderedFeatures` with a padded box on drawing layers.

## Left to the builder

- Component and file breakdown, toolbar icons, exact handle visuals.
- Graph snapping tolerance and the search algorithm.
- How arrowheads are drawn.
- Whether drawings scale with zoom on screen (export must match the screen at the reference zoom either way).
- Tile loading for routes, as long as the camera ends where it started.
