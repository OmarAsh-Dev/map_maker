# After Effects project export: design

Date: 2026-12-14 · Status: pending user approval (artist features 1–7 added; drawings come in a later project)

## Why

The user makes motion graphics from Map Maker exports. Today the layered PSD gives one raster layer per category, so a single road can't be animated or restyled on its own in After Effects. The user wants to **animate roads drawing on** (Trim Paths) and **restyle them** (stroke color and width) in AE, **with no manual steps**: one click in Map Maker should leave a ready `.aep` open in AE.

## Goals

1. A new export format, **After Effects**, in the existing Export dialog.
2. The export produces a **Map precomp** at the export size, inside a **main comp** at the delivery size. **Each road is its own vector shape layer**, styled from the current Map Maker style and ready for Trim Paths. Everything else comes in as picture layers, as in the layered PSD.
3. Map Maker finds After Effects and drives it: no script to run, no import step.
4. In the dialog, the user chooses **New project** or **Add to open project**.
5. In the dialog, the user chooses how roads are grouped: **One layer per street** or **One layer per road type**.
6. **Built for artists** (features 1–7 the user approved; see "Artist features" below):
   1. A main comp at the delivery size, with the map as a precomp.
   2. A Map Controls layer that drives colors, widths and draw-on.
   3. Paths drawn outward from an origin.
   4. Place names as editable text layers.
   5. Optional borders, rivers and rail as vectors.
   6. Location marker nulls.
   7. A stagger control.

## Non-goals

- Vectors for areas (water bodies, parks, buildings) and for street-name labels along curves: these stay pictures.
- Keyframed animation. The controls are set up so one keyframed slider animates everything, but the export adds no keyframes.
- **User drawings** (text, shapes, polygons drawn in Map Maker): the next project. This design only reserves room for them (see "Room for drawings").
- macOS support. The AE detection and launch here are Windows-only, like the app's release target.
- Writing the `.aep` binary format ourselves (it's undocumented). AE itself saves the project.

## Anti-goals

- Road shapes that don't line up with the picture layers (for example, labels drifting off their street).
- Silently replacing or closing the user's open AE project.
- A user left staring at AE with no idea whether the export finished or failed.

## Constraints and proven facts

- **AE launch (tested on AE 2027 / 27.0.1 on this machine):**
  - `AfterFX.exe -r file.jsx` does **nothing** when AE is already open.
  - `AfterFX.exe -s "$.evalFile(new File('<path>'))"` runs at once, both when AE is open and on launch (the launch case still needs confirming; see Risks).
  - Scripts may write files, and no prompt appeared.
  - 303 shape layers were built in 2.6 s and saved in 0.3 s.
  - Spike scripts, copied into the repo: `docs/superpowers/specs/assets/ae-spike.jsx` and `run-spike.ps1`. In `run-spike.ps1`, use the `-s` line; `-r` didn't work. The working shape-layer recipe is in `ae-spike.jsx`; note that AE invalidates property references after `addProperty`, so re-fetch the `Contents` group each time.
- **ExtendScript is ES3**, with no `JSON` object to rely on. Pass data as a generated `.jsxinc` file that assigns a JS literal (`var MAP_MAKER_DATA = {...};`) and is loaded with `$.evalFile`.
- **Finding AE:**
  - Scan `%ProgramFiles%\Adobe\Adobe After Effects *\Support Files\AfterFX.exe`, plus the registry: `HKLM\SOFTWARE\Adobe\After Effects\<version>\InstallPath`, which holds the `Support Files` folder.
  - Pick the newest version. Both methods found the install in the spike.
- **Tile data:**
  - OpenFreeMap's `openmaptiles` source has a maximum zoom of 14.
  - Named road lines are in `transportation_name` (it has `name`, `class` and other fields). All road segments are in `transportation`, which has `class` but no name.
  - Tiles clip lines at tile edges and include a buffer, so a feature appears in pieces and overlaps itself.
- **Road category mapping:** reuse `ROAD_CLASSES` and the class matching in `src/renderer/src/lib/layerMapBuilder.ts`. A class not listed there goes to `road.others`, as on the map.
- No new dependencies. Everything uses MapLibre, Electron, Node and the existing export code.

## Approaches considered

**How the project gets into AE** (decided early, with a spike):
- **A generated script that AE runs, launched by Map Maker (chosen).** It produces real shape layers, AE saves a real `.aep`, and the user takes no manual steps.
- An SVG or Illustrator file: AE puts everything into one layer of groups, so roads can't be selected individually.
- One PNG per road: no restyling, no draw-on, and very heavy.

**Where the road shapes come from** (chosen by the user):
- **Read them from the map Map Maker already renders for the export (chosen).** It needs no new libraries or services, and it's the same data as the picture layers, so everything lines up.
- Download and decode tiles directly: needs new libraries and duplicates what the map does.
- OpenStreetMap Overpass: rate limits, slow for big crops, and its data doesn't match the tiles exactly.

**When AE already has a project open** (chosen by the user): **ask in the export dialog**, choosing between "New project" and "Add to open project".

## Design

### User-facing flow

```
Format:   ○ PNG   ○ PSD   ○ PNG folder   ● After Effects
          After Effects 2027 found ✓            (or: "After Effects not found")
Project:  ● New project   ○ Add to open project
Roads:    ● One layer per street
          ○ One layer per road type
Size:     [4K ▾]   (same crop, size, ratio and attribution options as today)
```
- When the dialog opens, the renderer asks main for AE detection through a new IPC call. The result is cached for the app session.
- **Naming:** the usual **save-file prompt** (default name `map`) supplies the location and `<Name>`, and Map Maker writes the folder `<Name> (After Effects)/` there.
  - *Decision:* if that folder exists, add a number (`<Name> (After Effects 2)/`) rather than overwrite, so links in older AE projects stay intact.
- Progress has three stages: **Rendering pictures** (existing chunk passes), **Collecting roads**, and **Building in After Effects**. Cancel works through the first two.
- When AE reports back:
  - **New project:** "Opened in After Effects. Saved `<Name>.aep`."
  - **Add to open project:** "Added to your open After Effects project. Save it in AE to keep it."
- **AE not found, or AE reports an error:** the folder still holds the pictures, the data and `build.jsx`. The message names the folder and says to run `build.jsx` from AE (File → Scripts → Run Script File).
- **AE doesn't answer within 3 minutes:** the message says the project may still be building in AE.

### Output folder

```
<Name> (After Effects)/
  <Name>.aep            (New project only, saved by AE)
  images/<NN> <Layer>.png
  map-data.jsxinc       (var MAP_MAKER_DATA = {...})
  build.jsx             (static template; loads map-data.jsxinc from its own folder)
  result.json           (written by the script: ok / error, layer counts, timings)
```
- The footage is linked, not embedded, so the folder must stay together. The success message says so.

### Comp contents

- **Comp:**
  - Named `<Name>`, at the export's actual pixel width and height.
  - 30 fps, 10 s, pixel aspect 1.
  - Background color is the style's background color.
- **Layer stack:** the same order as the layered PSD (`exportGroups` order, labels above geometry). The road geometry picture is replaced by the road shape layers. In the Project panel the shape layers sit in a folder `Roads`, and the footage sits in `Images`.
- **Picture layers:** one per layered pass, from the existing layered pipeline (PNG-folder container).
  - The road geometry pass is replaced by a **"Road (other)"** pass that renders only the road category's **non-line** layers (for example pedestrian-area fills). Nothing the map shows goes missing. If the pass is empty, it's skipped.
  - The road labels picture is kept.
- **Attribution:** follows the existing attribution option. When it's on, it's its own top picture layer.
- **Road shape layers:**
  - **Grouping:**
    - One layer per `(category, name, level)` for named roads, where level is tunnel, surface or bridge (from the rendered layer id, or the `brunnel` field). *(The user chose separate tunnel and bridge layers.)*
    - Unnamed segments go into one layer per `(category, level)`.
    - Hidden road categories are left out (hidden means the category's geometry visibility is off).
  - **Stacking:** all tunnel layers at the bottom of the road stack, then surface, then bridges on top, so bridges cover the roads they cross, as on the map. Within each level, categories keep the style's order.
  - **Tunnel and bridge styling:** use the matching `tunnel_*` or `bridge_*` layers' color and width. If a category has no such layer, fall back to its surface style.
  - **Name format:** `<Category label> – <name>[ (tunnel)| (bridge)]`, with unnamed layers as `<Category label> – unnamed[ (tunnel)| (bridge)]`.
    - `<name>` is built like the map's road labels: `name:latin + " " + name:nonlatin` when a non-Latin name exists, otherwise `name_en`, otherwise `name`. Example: `Arterial – Tahrir Street شارع التحرير (bridge)`.
    - *Our call:* the user hasn't picked a naming option; this matches the map.
    - Group and join by this full display name.
  - **Contents:** one shape group holding all the road's paths (a street may be several disconnected or branching paths), then, in stacking order:
    - **Trim Paths** at Start 0% / End 100% / Offset 0°, Trim Multiple Shapes = Simultaneously.
    - **Stroke "Road":** the category's fill line color and width.
    - **Stroke "Outline":** the category's casing color and width, placed below "Road". Omitted when the category has no casing or strokes are hidden (`areStrokesHidden`).
  - **Line cap and join:** round.
  - **Layer opacity:** the category's geometry opacity.
  - **Label color:** a fixed AE label color per road category, so "Select Label Group" picks all highways.
- **Road grouping option** (user-requested). The default is **One layer per street**, and the last choice is remembered with the other export settings.
  - **One layer per street:** as described above.
  - **One layer per road type:**
    - One shape layer per `(category, level)`, named `<Category label>[ (tunnel)| (bridge)]`, with the same stacking and styling.
    - Inside the layer, **each street is its own named shape group** (the display name above), and unnamed roads form one group named `unnamed`.
    - One Trim Paths and the two strokes sit at the layer level, after the groups, so they apply to all streets. Trim Multiple Shapes = Simultaneously; the user can switch it to Individually in AE for sequential draw-on.
    - The layer-count risk (risk 3) doesn't apply in this mode.

- **Dashes and hatching** (*our call: match the map*):
  - A line layer's `line-dasharray` (dash lengths in line-width units) becomes the AE stroke's **Dashes**: dash and gap values = array × the stroke's width in comp px.
  - Paths, borders and rail use this.
  - Rail **hatching** layers (`*_hatching`, which `isCasingId` counts as casing) become a third stroke, **"Hatching"**, placed **above** "Road" and dashed, so rail looks as on the map.
  - Trim Paths sits above all strokes, so dashed lines still draw on.
  - Map Controls get no dash controls; artists edit Dashes directly.

- **Colors and widths:**
  - Evaluated from the current style for the category's **surface** line layers (not `tunnel_*` or `bridge_*`).
  - Evaluated at the zoom the chunk map renders at (`plan.zoom − log2(factor)`), then multiplied by the export/view factor that the chunk renderer applies as `pixelRatio`, so strokes match the pictures. *(Builder note: `scaleStyleForExport` is no longer on the export path.)*
  - Width-scale metadata (`map-maker:width-scale`) is already baked into `line-width`.
  - When a category's surface layers disagree (several layers, or a data-driven expression), use the first visible surface layer's value.
  - Builder's call: a small evaluator for literals, `interpolate`/`step` on `["zoom"]`, and color strings. Anything else falls back to the first literal output found, or a neutral grey and 1 px.

### Artist features

**Dialog additions** (shown only for After Effects; values are remembered):
```
Delivery: [1920 × 1080 ▾]   (1080p, 4K UHD, Vertical 1080 × 1920, Vertical 2160 × 3840, Same as map, Custom)
Include:  ☑ Roads   ☐ Borders   ☐ Rivers   ☐ Rail
          ☑ Place names as text   ☑ Location markers
```

**1. Main comp and Map precomp**
- **`<Name> Map` precomp:** at the export size, holding every map layer (pictures, shape layers, text layers).
- **`<Name>` main comp:**
  - At the delivery size, 30 fps, 10 s.
  - Holds the precomp, centered and scaled to **cover** the frame: `scale = max(deliveryW / mapW, deliveryH / mapH)`.
  - **Collapse Transformations** is on, so vector layers stay sharp when the artist pushes in.
- "Same as map" makes the two comps the same size.
- *Our call:* when the crop is portrait and no delivery size has been saved yet, the default is the vertical 1080 × 1920. Otherwise 1920 × 1080.
- *Our call (license):* when attribution is on, it goes in the **main comp** as a text layer in the bottom-right corner at the delivery size, not in the precomp, so cropping by cover scaling never hides it. The existing attribution option and warning apply unchanged.
- AE's comp limit is 30,000 px, and exports are capped at 16,384, so that's safe.

**2. Map Controls**
- A null named `Map Controls` at the top of the Map precomp, carrying Effect Controls:
  - **Per road category and level present:** `<Type> color`, `<Type> outline` (Color Controls) and `<Type> width %` (Slider, 100).
  - **The same for each enabled extra line feature.**
  - **`Draw-on %`:** a slider, default 100.
  - **`Stagger %`:** a slider, default 0 (feature 7).
- **Expressions on every generated stroke:**
  - Color comes from its type's control.
  - Width = baked base width × `width %` / 100.
  - Trim Paths End: `value * clamp(P*(1+S) - k*S, 0, 1)`, where `P = Draw-on/100`, `S = Stagger/100`, and `k` is the **stretch's** baked origin distance in 0–1 (feature 3).
  - **Every stretch sweeps separately** (*user decision*):
    - Each connected chain of road (a "stretch") is its own shape group, with its **own Trim Paths and `k`**, inside its street or type layer. The strokes stay at layer level, after the groups.
    - The whole network therefore grows outward from the origin, in both grouping modes.
    - Risk 4 covers the extra expressions.
  - Hand keyframes on Trim End still work, because the expression multiplies `value`.
- **One-off overrides:** artists Alt-click the stopwatch to remove an expression from a single street. A comment at the top of each expression says so.
- **Per-type grouping mode:** the same per-stretch groups sit inside each street's named group, so Stagger works in both modes.
  - This replaces the earlier single layer-level Trim Paths.
  - For a draw-on with no stagger, artists leave Stagger at 0.

**3. Draw-on direction**
- **Origin:** the last searched place, if it lies inside the crop, otherwise the crop center.
- **Path direction:** each polyline is reversed if needed so that it starts at its end nearer the origin.
- **`k` per stretch:** the stretch's start-point distance from the origin, divided by the largest such distance in the export.

**4. Place names as text layers**
- **Which labels:** *our call:* only the visible point-placed symbol layers on the **`place`** and **`water_name`** source layers, taken with `queryRenderedFeatures`.
  - Points of interest, house numbers, peaks, airports and line-placed labels (street and river names) stay pictures.
- **Text:** the layer's `text-field` evaluated with the same naming rule as the roads.
- **Position:** the label's anchor point.
- **Styling:** font size, color, and halo (shown as a stroke behind the fill), from the style at the render zoom × export factor.
- **Font:** the style's first font mapped to an installed font, `Noto Sans` → `Arial` as the fallback. This is the builder's call; the `result.json` lists missing fonts.
- **Arrangement:** one text layer per label, in a project folder `Labels`.
- **No duplicates:** on the converted layers only the **text** is hidden in the label picture passes (the existing per-property text and icon visibility in `styleMap.ts`). Icons such as capital dots stay in the picture, and names don't appear twice.

**5. Borders, rivers and rail (optional)**
- These use the same collection and joining pipeline as roads:
  - **Borders:** `boundary` line layers, one layer per admin level (country, state), not named.
  - **Rivers:** `waterway` line layers, named like roads, with unnamed rivers grouped.
  - **Rail:** `transit.rail` line layers, named when a name exists.
- The road grouping option applies to rivers and rail too.
- **Stacking:** each feature takes its group's place in the stack.
- **No duplicates:** their line layers are removed from the picture passes (fills stay), just as for roads.

**6. Location markers**
- **Where:** null layers in the **main comp**, each parented to the Map precomp layer and placed at its point. They follow the map when the artist moves or scales it, and can parent pins and callouts or serve as a camera target.
- **Which:**
  - `Origin – <place>`: the searched place, when it's in the crop.
  - One marker per text label from feature 4, named after the label.
  - Markers are shy, so the timeline stays readable until the artist reveals them.

**7. Stagger:** the `Stagger %` control above. At 0 everything draws together; at 100 the farthest streets start only once the nearest ones are drawn.

### Room for drawings (next project)

- `MAP_MAKER_DATA` gets an `overlays` array, which is empty for now.
- `build.jsx` keeps its shape-group, stroke, fill and text builders as reusable functions, so drawn lines, shapes, polygons and text can become AE layers later without restructuring.
- The picture-pass pipeline keeps a hook for an "Overlays" picture layer.
- **The user-approved Route tool** belongs to the drawing project:
  - Click A → B (→ C…), and Map Maker finds a path along the roads with no outside service, using a road graph built from the same collected and joined road data as this export. Keep that code reusable: a graph of segments with snapped nodes.
  - In AE a route is one shape layer ordered exactly A → B, with its own Trim Paths.

### Collecting roads (renderer)

- **Where:** in `ChunkRenderer`, after each chunk's map is idle.
  - **Road shapes:** `map.queryRenderedFeatures({ layers: <visible road line layer ids> })`. These are the `transportation` line layers.
    - *Decision:* rendered features, not `querySourceFeatures`, so the shapes hold **exactly what the map draws**: style filters and zoom ranges are respected.
    - Each feature's layer id gives its category and whether it's a tunnel or bridge.
  - **Street names:** `map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation_name' })`, keeping only classes whose road category is visible.
    - Names can't come from rendered queries: label layers only return labels that won the collision check, so most street names would be missing.
  - Convert each coordinate to **comp pixels** with `lngLatToWorldPx(lng, lat, plan.zoom)` minus the crop's top-left world pixel. Accumulate across chunks.
- **Cleaning and joining:**
  1. Map each feature's `class` to a road category, and drop hidden categories.
  2. Break lines into segments. Snap endpoints to a 0.25 px grid, and drop exact duplicate segments (tile buffers repeat geometry, and chunks reload the same tiles).
  3. Clip the segments to the comp rectangle plus a 2 px margin.
  4. Chain segments that share snapped endpoints into polylines per `(category, name, level)`, preferring to continue straight through nodes of degree 2. Leave polylines shorter than 1 px out.
  5. **Unnamed roads:** the `transportation` segments of a `(category, level)`, minus any segment whose both endpoints lie within 1.5 px of a named polyline of the same category and level.
  6. Simplify each polyline with Douglas-Peucker at 0.25 px to keep AE light.
- **Output:** `{ comp: {width, height, fps, duration, bg}, images: [...], roads: [{ name, category, label, paths: [[x,y]...][], stroke: {color, width}, outline?: {color, width}, opacity, labelColor }] }`, sent to main with the other export data.

### Building in AE (main process)

- **New module `src/main/export/afterEffects.ts`:**
  - **`findAfterEffects()`:** the scan plus the registry lookup above.
  - **`writeAeProject()`:** writes `map-data.jsxinc` and `build.jsx`.
  - **`runInAfterEffects()`:** spawns `AfterFX.exe -s "$.evalFile(new File('<build.jsx forward-slash path>'))"`, then waits for `result.json` (poll every 500 ms, 3-minute timeout).
- **`build.jsx`** (ES3, wrapped in `app.beginUndoGroup`):
  - **New project:** call `app.newProject()`. If it returns `null` (the user cancelled AE's save prompt), write `result.json` `{status: 'cancelled'}`. Otherwise build, `app.project.save(<Name>.aep)`, and open the comp in the viewer.
  - **Add to open project:**
    - Build into a project folder `Map Maker – <Name>`.
    - Don't save.
    - If no project exists, AE's default untitled project is used.
  - **Picture layers:**
    - Import each picture layer with `ImportOptions`.
    - Place them at the comp center at 100%.
  - **Road layers:** build shape layers with the spike recipe (shape group → paths, Trim Paths, strokes; layer position `[0,0]` so path coordinates are comp pixels).
  - **Result:** write `result.json` with the status, counts, timings, and any error message with its line number.
  - **AE 2027 extra:** write `"\uFEFF"`-free UTF-8, and set `File.encoding = 'UTF-8'` for non-Latin layer names.

## Risks (to settle early in the plan)

1. **Road joining quality:** whether `transportation_name` and `transportation` geometry coincide closely enough for step 5's subtraction, and whether the joins give clean continuous streets. **Plan's first task:** a throwaway data check on a real Cairo crop, dumping counts and an SVG preview of the joined roads.
2. **Launching AE from closed with `-s`:** untested. If it fails, fall back to starting AE, waiting for its process window, then sending `-s`. Test early on this machine.
3. **Layer count (per-street mode only):** a 16K crop of a dense city could produce thousands of named roads. Measure build time on the Cairo crop. If it goes past about 60 s, the builder may merge named roads shorter than 20 px into their category's unnamed layer, and must say so in the dialog.
4. **Expression load:** thousands of expression-driven strokes may make AE preview sluggish. Measure on the Cairo crop. If it's too slow, the builder may bake values when the user turns off a new dialog option, "Link styles to Map Controls" (default on).

## Left to the builder

- The exact IPC shapes, and how the AE export reuses `ExportSession` and the PNG-folder writer.
- Label colors per category, the progress text, and the `result.json` fields beyond `status`.
- The style-expression evaluator's details within the rule above.
- Test layout. Unit-test the pure parts (segment dedupe and chaining, coordinate conversion, unnamed subtraction, data-file generation, AE path discovery with a mocked filesystem and registry). AE itself is tested by hand on this machine.
