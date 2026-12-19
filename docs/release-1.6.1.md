# Map Maker 1.6.1

This patch improves road exports to After Effects and lets you cancel while After Effects builds the project.

## Faster road exports

**One layer per road type** is now the default. Choose **One layer per street** when you need independent layers for named streets. Large per-street exports can still create hundreds of layers.

Road paths remain editable. Paths in the same group share a Trim Paths operator and start drawing together. Dense layers group up to 64 paths by distance from the drawing origin. The **Draw-on %** and **Stagger %** sliders still work across groups.

At 1,000 road paths or 200 road layers, Map Maker shows the counts and asks whether to continue. For a faster build, uncheck **Roads** to keep roads in the raster map.

## Cancel during a build

Click **Cancel** while Map Maker shows **Building in After Effects**. Map Maker stops waiting and keeps the exported files. After Effects stops at the next checkpoint. An operation or dialog already in progress may need to finish first.

If the project contains partially built layers, use **Undo** in After Effects after the script stops. Keep the export folder together if you plan to rerun `build.jsx`.

## Windows downloads

Use `Map-Maker-Setup-1.6.1-x64.exe` for installation or extract the portable ZIP and open `Map Maker.exe`.

Addresses [#2](https://github.com/OmarAsh-Dev/map_maker/issues/2) and [#3](https://github.com/OmarAsh-Dev/map_maker/issues/3).
