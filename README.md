# Map Maker

**Style custom maps and export them at up to 16K.**

Map Maker is an open-source Windows app for styling and cropping [OpenFreeMap](https://openfreemap.org/) maps. Export a flat PNG, a layered PSD, or separate transparent PNGs. No API key required.

**[Download for Windows](https://github.com/OmarAsh-Dev/map_maker/releases/latest)** · **[Download the Cairo sample PSD and style preset](https://github.com/OmarAsh-Dev/map_maker/releases/download/v1.2.0/cairo-nile-sample.zip)**

![Map Maker demo showing an animation made from Cairo map layers, the styling controls, the crop selection, and the layered PSD export.](docs/media/map-maker-demo.gif)

## Quick start

1. Download and run the Windows setup executable from the release’s **Assets** section. You can also extract the portable ZIP and run `Map Maker.exe` from the extracted folder. Windows SmartScreen may show a prompt for the unsigned executable.
2. Choose a basemap and style the feature categories in the sidebar. Click **Select area** and drag a crop rectangle on the map. Use **Clear selection** to remove the crop while keeping your map style.
3. Click **Export**, choose your format and dimensions, and save the map.

To reopen a crop later or share it with someone, choose **Save Map Area** after selecting it. **Open Map Area** restores the crop, style, detail level, and export dimensions from the `.mapmaker.json` file.

For motion graphics, import the layered PSD into After Effects as a **Composition** to keep features such as roads, water, and labels on separate layers. The animation in the demo uses those exported layers. [Adobe’s PSD import guide](https://helpx.adobe.com/after-effects/desktop/import-files/import-still-images/preparing-importing-still-images.html)

The Cairo sample includes a 1,280 × 720 PSD and the matching style preset. Extract the ZIP, choose **Import JSON** in the sidebar, and select `Cairo - Nile at dusk.json`. Map Maker saves and applies the style. Pan to Cairo to see the sample area. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

In the v1.1.1 release, copy the JSON into `%APPDATA%\Map Maker\presets`, reopen Map Maker, and choose **Load** beside **Cairo - Nile at dusk**.

## Updates

Starting with v1.2.1, the installed app checks GitHub for updates and downloads new versions in the background. Open the **Updates** icon in the sidebar header to check manually or choose **Restart and install** when an update is ready. Save your map style as a preset before restarting. To move from a previous ZIP release, run the new setup executable once. Portable ZIP users can download each release manually.

## Features

- **Style every feature category** — Administrative, Landscape, Buildings, Points of interest, Road, Transit, Water, Background — each with fill/stroke/opacity and label text/icon controls, plus per-category visibility (matches the mapbuilder editing model)
- **Labels and Strokes toggles** — hide labels or map outlines independently. Turning strokes back on restores the outline colors and widths from your style.
- **Basemap switcher** — Liberty (default), Bright, Positron, Dark, Fiord, all hosted by OpenFreeMap
- **Satellite basemaps** — EOX Sentinel-2 Cloudless 2016 and optional Esri World Imagery, both with variants that add editable OpenFreeMap roads and labels. Choose **Satellite imagery only** in the Export dialog to use the selected imagery source with its credits. Tight crops can upscale the imagery. Use imagery in published work according to each provider's terms. [EOX license and attribution](https://cloudless.eox.at/documentation/faq) · [Esri World Imagery terms](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9)
- **Presets** — import shared JSON, save named presets locally, or export the current style as JSON
- **Crop & export** — drag a rectangle on the map (with 8 resize handles, drag-to-move, and live pixel dimensions), pick 1080p / 4K / 8K / 16K (or custom, capped at 16,384 px), optional 16:9 / 9:16 / 1:1 ratio locks
- **Two export modes**
  - **Flat** — one PNG
  - **Layered** — PSD or a folder of transparent PNGs with separate geometry and label layers for each category
- **WYSIWYG exports** — line widths, text and icon sizes are scaled by the export/view ratio so the output proportions match what you see in the app
- **Attribution** — © OpenStreetMap contributors burned in by default; removable after an explicit license warning
- 16k exports are tile-stitched offscreen in chunks, so they work on any GPU, with progress and cancel

## Stack

| Layer | Choice |
| --- | --- |
| Shell | Electron (electron-vite) |
| UI | React + TypeScript + Tailwind CSS v4 |
| Map | MapLibre GL JS + OpenFreeMap vector tiles |
| State | zustand |
| Export imaging | sharp (compositing) + ag-psd/node-canvas (PSD/PSB) |
| Tests | Vitest + Testing Library |
| Packaging | electron-builder produces a per-user Windows installer and a portable ZIP |

## Commands

```bash
npm run dev        # dev app with HMR
npm run build      # build to out/
npm test           # vitest suite
npm run typecheck  # tsc on web + node configs
npm run dist       # build + package locally → Windows setup, ZIP, latest.yml and installer blockmap in release/
```

When publishing a Windows release, upload the setup executable, its `.blockmap`, the generated `latest.yml`, and the portable ZIP together. The installed app reads the metadata and installer from the public GitHub release.

## Project layout

```
src/main/       Electron main process (window, IPC, export session, compositor, PSD, presets)
src/preload/    contextBridge API (window.api)
src/renderer/   React app (map, sidebar, export dialog, style engine, chunk renderer)
build/          App icon assets (icon.svg, icon.png, icon.ico)
resources/      Runtime window icon assets
docs/superpowers/specs/  v1 design spec (approved)
docs/superpowers/plans/  v1 & v1.1–v2.0 implementation plans
```

## Notes

- **No API key, ever** — OpenFreeMap is free and keyless. Tile source max zoom is 14; smaller crops exported very large derive higher zooms and are upscaled (the export dialog warns when this happens).
- OSM data is ODbL-licensed: keep attribution in published work.
- See `AGENTS.md` for agent-facing conventions and machine quirks.

## License

Map Maker’s source code is licensed under the [MIT License](LICENSE).
