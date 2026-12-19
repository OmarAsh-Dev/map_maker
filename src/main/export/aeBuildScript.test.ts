import { describe, expect, it } from 'vitest'
import type { AeExportPayload } from './aeTypes'
import { AE_BUILD_SCRIPT } from './aeBuildScript'

interface MockProp {
  name: string
  matchName: string
  value: unknown
  expression: string
  maskMode?: number
  children: MockProp[]
  addProperty(matchName: string): MockProp
  property(nameOrIndex: string | number): MockProp
  setValue(v: unknown): void
  numProperties: number
}

function makeProp(matchName: string, name = matchName): MockProp {
  const children: MockProp[] = []
  const prop: MockProp = {
    name,
    matchName,
    value: undefined,
    expression: '',
    children,
    get numProperties() {
      return children.length
    },
    addProperty(childMatchName: string) {
      const child = makeProp(childMatchName, childMatchName)
      children.push(child)
      return child
    },
    property(nameOrIndex: string | number) {
      if (typeof nameOrIndex === 'number') {
        const found = children[nameOrIndex - 1]
        if (!found) throw new Error(`Missing child index ${nameOrIndex} on ${matchName}`)
        return found
      }
      let found = children.find((c) => c.matchName === nameOrIndex || c.name === nameOrIndex)
      if (!found) {
        found = makeProp(nameOrIndex, nameOrIndex)
        children.push(found)
      }
      return found
    },
    setValue(v: unknown) {
      prop.value = v
    },
  }
  return prop
}

interface MockLayer {
  kind: 'shape' | 'text' | 'null' | 'av'
  name: string
  label: number
  shy: boolean
  enabled: boolean
  collapseTransformation: boolean
  parent: MockLayer | null
  trackMatteLayer: MockLayer | null
  trackMatteType: number
  source: unknown
  root: MockProp
  property(name: string): MockProp
  moveToBeginning(): void
  moveBefore(other: MockLayer): void
  moveAfter(other: MockLayer): void
  setTrackMatte(matte: MockLayer, type: number): void
  sourceRectAtTime(time: number, extents: boolean): { top: number; left: number; width: number; height: number }
}

interface MockComp {
  name: string
  width: number
  height: number
  pixelAspect: number
  duration: number
  frameRate: number
  bgColor: [number, number, number]
  hideShyLayers: boolean
  parentFolder: unknown
  openedInViewer: boolean
  layerList: MockLayer[]
  layers: {
    add(item: unknown): MockLayer
    addShape(): MockLayer
    addText(text?: string): MockLayer
    addNull(): MockLayer
  }
  openInViewer(): void
}

function runBuildScript(
  payload: AeExportPayload,
  opts: { cancelWhen?: (comps: MockComp[]) => boolean; newProjectReturnsNull?: boolean; badFonts?: Set<string>; throwOnWrite?: boolean } = {},
) {
  const writtenFiles = new Map<string, string>()
  const folders: { name: string; parentFolder: unknown }[] = []
  const comps: MockComp[] = []
  const importedFiles: { path: string; parentFolder: unknown }[] = []
  let newProjectCalls = 0
  let savedPath: string | null = null
  let undoOpen = 0
  let undoClosed = 0
  let openInViewerSawResult = false

  const makeLayer = (
    comp: MockComp,
    kind: MockLayer['kind'],
    name: string,
    source: unknown = null,
  ): MockLayer => {
    const root = makeProp('LayerRoot', name)
    const layer: MockLayer = {
      kind,
      name,
      label: 0,
      shy: false,
      enabled: true,
      collapseTransformation: false,
      parent: null,
      trackMatteLayer: null,
      trackMatteType: 0,
      source,
      root,
      property(propName: string) {
        if (propName === 'ADBE Text Properties' && kind === 'text') {
          const textProps = root.property('ADBE Text Properties')
          const docProp = textProps.property('ADBE Text Document')
          if (!docProp.value) {
            docProp.value = { text: '' }
          }
          const origSetValue = docProp.setValue
          docProp.setValue = (doc: { font?: string }) => {
            if (doc && doc.font && opts.badFonts?.has(doc.font)) {
              throw new Error(`Font not found: ${doc.font}`)
            }
            origSetValue(doc)
          }
          return textProps
        }
        return root.property(propName)
      },
      moveToBeginning() {
        const idx = comp.layerList.indexOf(layer)
        if (idx > 0) {
          comp.layerList.splice(idx, 1)
          comp.layerList.unshift(layer)
        }
      },
      moveBefore(other: MockLayer) {
        const from = comp.layerList.indexOf(layer)
        if (from >= 0) comp.layerList.splice(from, 1)
        const to = comp.layerList.indexOf(other)
        if (to >= 0) comp.layerList.splice(to, 0, layer)
        else comp.layerList.unshift(layer)
      },
      moveAfter(other: MockLayer) {
        const from = comp.layerList.indexOf(layer)
        if (from >= 0) comp.layerList.splice(from, 1)
        const to = comp.layerList.indexOf(other)
        if (to >= 0) comp.layerList.splice(to + 1, 0, layer)
        else comp.layerList.push(layer)
      },
      setTrackMatte(matte: MockLayer, type: number) {
        layer.trackMatteLayer = matte
        layer.trackMatteType = type
        matte.enabled = false
      },
      sourceRectAtTime() {
        const doc = kind === 'text'
          ? (root.property('ADBE Text Properties').property('ADBE Text Document').value as { text?: string; fontSize?: number })
          : null
        const size = doc?.fontSize ?? 20
        const len = Math.max(1, (doc?.text ?? '').length)
        return { top: -size * 0.72, left: 0, width: len * size * 0.6, height: size * 0.9 }
      },
    }
    comp.layerList.unshift(layer)
    return layer
  }

  const project = {
    numItems: 0,
    rootFolder: { name: 'Root' },
    items: {
      addFolder(name: string) {
        const f = { name, parentFolder: project.rootFolder }
        folders.push(f)
        return f
      },
      addComp(name: string, width: number, height: number, pixelAspect: number, duration: number, frameRate: number) {
        const comp: MockComp = {
          name,
          width,
          height,
          pixelAspect,
          duration,
          frameRate,
          bgColor: [0, 0, 0],
          hideShyLayers: false,
          parentFolder: project.rootFolder,
          openedInViewer: false,
          layerList: [],
          layers: {
            add(item: unknown) {
              return makeLayer(comp, 'av', (item as { name?: string })?.name ?? 'AV', item)
            },
            addShape() {
              return makeLayer(comp, 'shape', 'Shape Layer')
            },
            addText(text = '') {
              const l = makeLayer(comp, 'text', text || 'Text Layer')
              l.property('ADBE Text Properties').property('ADBE Text Document').value = { text }
              return l
            },
            addNull() {
              return makeLayer(comp, 'null', 'Null')
            },
          },
          openInViewer() {
            comp.openedInViewer = true
            openInViewerSawResult = writtenFiles.has('C:/out/Cairo (After Effects)/result.json')
          },
        }
        comps.push(comp)
        return comp
      },
    },
    importFile(importOpts: { file: { fsName: string } }) {
      const item = {
        name: importOpts.file.fsName.split('/').pop() ?? 'img.png',
        path: importOpts.file.fsName,
        width: 200,
        height: 100,
        parentFolder: project.rootFolder,
      }
      importedFiles.push(item)
      return item
    },
    save(file: { fsName: string }) {
      savedPath = file.fsName
      return true
    },
  }

  class MockFile {
    fsName: string
    get exists() {
      return !this.fsName.endsWith('/cancel.flag') || !!opts.cancelWhen?.(comps)
    }
    encoding = ''
    error = ''
    parent: { fsName: string }
    constructor(path: string) {
      this.fsName = path
      const idx = path.lastIndexOf('/')
      this.parent = { fsName: idx >= 0 ? path.slice(0, idx) : '.' }
    }
    open(_mode: string) {
      writtenFiles.set(this.fsName, '')
      return true
    }
    write(content: string) {
      if (opts.throwOnWrite) throw new Error('Permission denied')
      writtenFiles.set(this.fsName, content)
    }
    close() {
      return true
    }
    remove() {
      writtenFiles.delete(this.fsName)
      return true
    }
  }

  class MockImportOptions {
    file: MockFile
    constructor(file: MockFile) {
      this.file = file
    }
  }

  class MockShape {
    vertices: [number, number][] = []
    inTangents: [number, number][] = []
    outTangents: [number, number][] = []
    closed = false
  }

  const app = {
    version: '27.0.1',
    project,
    newProject() {
      newProjectCalls++
      return opts.newProjectReturnsNull ? null : project
    },
    beginUndoGroup() {
      undoOpen++
    },
    endUndoGroup() {
      undoClosed++
    },
  }

  const dollar = {
    fileName: 'C:/out/Cairo (After Effects)/build.jsx',
    evalFile: () => {
      ;(globalThis as Record<string, unknown>).MAP_MAKER_DATA = payload
    },
  }

  const ParagraphJustification = {
    LEFT_JUSTIFY: 1,
    RIGHT_JUSTIFY: 2,
    CENTER_JUSTIFY: 3,
  }

  const MaskMode = {
    NONE: 6812,
    ADD: 6813,
    SUBTRACT: 6814,
  }

  const TrackMatteType = {
    NO_TRACK_MATTE: 5012,
    ALPHA: 5013,
  }

  try {
    const fn = new Function(
      'app',
      '$',
      'File',
      'Folder',
      'ImportOptions',
      'Shape',
      'ParagraphJustification',
      'MaskMode',
      'TrackMatteType',
      'alert',
      AE_BUILD_SCRIPT,
    )
    fn(
      app,
      dollar,
      MockFile,
      { desktop: { fsName: 'C:/Desktop' } },
      MockImportOptions,
      MockShape,
      ParagraphJustification,
      MaskMode,
      TrackMatteType,
      () => {},
    )
  } finally {
    delete (globalThis as Record<string, unknown>).MAP_MAKER_DATA
  }

  const resultRaw = writtenFiles.get('C:/out/Cairo (After Effects)/result.json')
  const result = resultRaw ? JSON.parse(resultRaw) : null
  return {
    result,
    comps,
    folders,
    importedFiles,
    newProjectCalls,
    savedPath,
    undoOpen,
    undoClosed,
    openInViewerSawResult,
    writtenFiles,
  }
}

function makePayload(projectMode: 'new' | 'add' = 'new'): AeExportPayload {
  return {
    name: 'Cairo',
    projectMode,
    mapComp: { width: 4000, height: 2000, fps: 30, duration: 10, bg: [0.95, 0.94, 0.9] },
    mainComp: { width: 1920, height: 1080, fps: 30, duration: 10 },
    attribution: '© OpenStreetMap contributors',
    stackOrder: ['background', 'road', 'transit', 'administrative'],
    images: [
      { name: 'Background', file: 'images/01 Background.png', stackGroup: 'background', stackRole: 'geometry' },
    ],
    controls: [
      { key: 'road.arterial', label: 'Arterial', color: [0.95, 0.6, 0.2], outline: [0.4, 0.2, 0.1] },
      { key: 'transit.rail', label: 'Rail', color: [0.4, 0.4, 0.4] },
    ],
    vectors: [
      {
        name: 'Arterial – Tahrir Street شارع التحرير',
        stackGroup: 'road',
        level: 'surface',
        opacity: 0.9,
        labelColor: 11,
        widthControlKey: 'road.arterial',
        groups: [
          {
            name: 'Tahrir Street',
            stretches: [
              { k: 0.1, vertices: [[100, 100], [500, 200]] },
              { k: 0.6, vertices: [[500, 200], [900, 300]] },
            ],
          },
        ],
        strokes: [
          { name: 'Road', color: [0.95, 0.6, 0.2], width: 10, controlKey: 'road.arterial', controlKind: 'color' },
          { name: 'Outline', color: [0.4, 0.2, 0.1], width: 14, controlKey: 'road.arterial', controlKind: 'outline' },
        ],
      },
      {
        name: 'Rail – Metro',
        stackGroup: 'transit',
        level: 'surface',
        opacity: 1,
        labelColor: 9,
        widthControlKey: 'transit.rail',
        groups: [{ name: 'Metro', stretches: [{ k: 0.5, vertices: [[10, 10], [200, 10]] }] }],
        strokes: [
          { name: 'Hatching', color: [1, 1, 1], width: 6, dashes: [4, 8] },
          { name: 'Road', color: [0.4, 0.4, 0.4], width: 4, dashes: [8, 4], controlKey: 'transit.rail', controlKind: 'color' },
        ],
      },
    ],
    texts: [
      {
        name: 'Cairo',
        text: 'Cairo القاهرة',
        x: 2000,
        y: 1000,
        font: 'Noto Sans Bold',
        size: 48,
        color: [0.1, 0.1, 0.1],
        haloColor: [1, 1, 1],
        haloWidth: 4,
        opacity: 1,
      },
    ],
    nulls: [
      { name: 'Origin – Tahrir Square', x: 1800, y: 900 },
      { name: 'Cairo', x: 2000, y: 1000 },
    ],
    overlays: [],
  }
}

describe('AE_BUILD_SCRIPT', () => {
  it('is valid ES3 with no forbidden ES6+ syntax or JSON global calls', () => {
    const stripped = AE_BUILD_SCRIPT
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'(?:\\.|[^'\\])*'/g, "''")
      .replace(/"(?:\\.|[^"\\])*"/g, '""')

    expect(stripped).not.toMatch(/\b(let|const)\s+/)
    expect(stripped).not.toMatch(/=>/)
    expect(stripped).not.toContain('`')
    expect(stripped).not.toMatch(/\bJSON\./)
    expect(stripped).not.toMatch(/\.forEach\s*\(/)
    expect(() => new Function(AE_BUILD_SCRIPT)).not.toThrow()
    expect(AE_BUILD_SCRIPT).toContain("File.encoding = 'UTF-8'")
  })

  it('builds Main comp, Map precomp, Map Controls, vectors with Trim Paths/dashes, texts, shy nulls, and saves .aep in new mode', () => {
    const run = runBuildScript(makePayload('new'))
    expect(run.result?.status).toBe('ok')
    expect(run.newProjectCalls).toBe(1)
    expect(run.savedPath).toBe('C:/out/Cairo (After Effects)/Cairo.aep')
    expect(run.undoOpen).toBe(1)
    expect(run.undoClosed).toBe(1)

    const mapComp = run.comps.find((c) => c.name === 'Cairo Map')!
    const mainComp = run.comps.find((c) => c.name === 'Cairo')!
    expect(mapComp).toBeDefined()
    expect(mainComp).toBeDefined()
    expect(mainComp.openedInViewer).toBe(true)

    // Cover scaling: max(1920/4000, 1080/2000) = 0.54 -> [54, 54]
    const precompLayer = mainComp.layerList.find((l) => l.source === mapComp)!
    expect(precompLayer.collapseTransformation).toBe(true)
    const scale = precompLayer.property('ADBE Transform Group').property('ADBE Scale').value as [number, number]
    expect(scale[0]).toBeCloseTo(54, 4)
    expect(scale[1]).toBeCloseTo(54, 4)

    // Attribution sits in Main comp, not Map precomp
    expect(mainComp.layerList.some((l) => l.name === 'Attribution')).toBe(true)
    expect(mapComp.layerList.some((l) => l.name === 'Attribution')).toBe(false)

    // Shy location marker nulls live in Main comp, parented to Map precomp, with shy toggle enabled
    const originNull = mainComp.layerList.find((l) => l.name === 'Origin – Tahrir Square')!
    expect(originNull.shy).toBe(true)
    expect(originNull.parent).toBe(precompLayer)
    expect(mainComp.hideShyLayers).toBe(true)

    // Map Controls sits at top of Map precomp with per-category controls + Draw-on % + Stagger %
    expect(mapComp.layerList[0].name).toBe('Map Controls')
    const effects = mapComp.layerList[0].property('ADBE Effect Parade').children.map((c) => c.name)
    expect(effects).toContain('Arterial color')
    expect(effects).toContain('Arterial outline')
    expect(effects).toContain('Arterial width %')
    expect(effects).toContain('Draw-on %')
    expect(effects).toContain('Stagger %')

    // Road layer has Arabic name, position [0, 0], shared Trim Paths expressions, and Alt-click comment
    const roadLayer = mapComp.layerList.find((l) => l.name === 'Arterial – Tahrir Street شارع التحرير')!
    expect(roadLayer.property('ADBE Transform Group').property('ADBE Position').value).toEqual([0, 0])
    const rootVectors = roadLayer.property('ADBE Root Vectors Group')
    const streetGroup = rootVectors.children[0].property('ADBE Vectors Group')
    expect(streetGroup.children.map((p) => p.matchName)).toEqual([
      'ADBE Vector Shape - Group', 'ADBE Vector Shape - Group', 'ADBE Vector Filter - Trim',
    ])
    const trim = streetGroup.children[2]
    const trimEndExpr = trim.property('ADBE Vector Trim End').expression
    expect(trimEndExpr).toContain('Alt-click')
    expect(trimEndExpr).toContain('0.1')

    // No Project panel folders named Roads or Labels (AE timeline layers don't live in Project folders)
    expect(run.folders.map((f) => f.name)).toContain('Images')
    expect(run.folders.map((f) => f.name)).not.toContain('Roads')
    expect(run.folders.map((f) => f.name)).not.toContain('Labels')
  })

  it('stops during a road batch and closes the undo group without saving', () => {
    const data = makePayload('new')
    const group = data.vectors[0].groups[0]
    group.stretches = Array(64).fill(group.stretches[0])
    let count = 0
    const run = runBuildScript(data, {
      cancelWhen: (comps) => {
        const layer = comps[0]?.layerList.find((l) => l.name === data.vectors[0].name)
        count = layer?.property('ADBE Root Vectors Group').children[0]
          ?.property('ADBE Vectors Group').children.length ?? 0
        return count >= 16
      },
    })
    expect(count).toBe(16)
    expect(run.result?.status).toBe('cancelled')
    expect(run.undoOpen).toBe(1)
    expect(run.undoClosed).toBe(1)
    expect(run.savedPath).toBeFalsy()
  })

  it('writes cancelled status when user cancels AE save prompt in new mode', () => {
    const run = runBuildScript(makePayload('new'), { newProjectReturnsNull: true })
    expect(run.result).toEqual({ status: 'cancelled' })
    expect(run.savedPath).toBeNull()
  })

  it('builds inside "Map Maker – <Name>" project folder without newProject or save in add mode', () => {
    const run = runBuildScript(makePayload('add'))
    expect(run.result?.status).toBe('ok')
    expect(run.newProjectCalls).toBe(0)
    expect(run.savedPath).toBeNull()
    expect(run.folders.map((f) => f.name)).toContain('Map Maker – Cairo')
  })

  it('falls back to Arial and records missing fonts in result.json when a font is unavailable', () => {
    const run = runBuildScript(makePayload('new'), { badFonts: new Set(['NotoSans-Bold']) })
    expect(run.result?.status).toBe('ok')
    expect(run.result?.missingFonts).toContain('Noto Sans Bold')
  })

  it('shifts multi-line attribution upward so the bottom line stays inside the main comp', () => {
    const single = runBuildScript(makePayload('new'))
    const multi = runBuildScript({ ...makePayload('new'), attribution: 'Source: Esri\n© OpenStreetMap' })
    const singleAttr = single.comps.find((c) => c.name === 'Cairo')!.layerList.find((l) => l.name === 'Attribution')!
    const multiAttr = multi.comps.find((c) => c.name === 'Cairo')!.layerList.find((l) => l.name === 'Attribution')!
    const y1 = (singleAttr.property('ADBE Transform Group').property('ADBE Position').value as [number, number])[1]
    const y2 = (multiAttr.property('ADBE Transform Group').property('ADBE Position').value as [number, number])[1]
    expect(y2).toBeLessThan(y1 - 10)
  })

  it('builds native shape, text (curved + background), footage (fitBox + track matte), and Collapse-Transformations marker precomps in Markers and Images/Markers', () => {
    const payload: AeExportPayload = {
      ...makePayload('add'),
      overlays: [
        {
          kind: 'shape',
          name: 'Spotlight Dim',
          position: [2000, 1000],
          opacity: 0.35,
          groups: [
            {
              name: 'Dim Rect',
              shapes: [{ kind: 'rect', width: 4000, height: 2000, roundness: 0 }],
              strokes: [{ name: 'Border', color: [1, 1, 1], width: 2 }],
              fill: { color: [0, 0, 0], opacity: 1 },
            },
          ],
          masks: [
            {
              mode: 'subtract',
              path: {
                vertices: [[2100, 1000], [2000, 1100], [1900, 1000], [2000, 900]],
                inTangents: [[0, -55], [55, 0], [0, 55], [-55, 0]],
                outTangents: [[0, 55], [-55, 0], [0, -55], [55, 0]],
                closed: true,
              },
            },
          ],
          effects: {
            dropShadow: { color: [0, 0, 0], opacity: 0.4, direction: 180, distance: 4, blur: 6 },
            glow: { radius: 12, intensity: 1.2, color: [1, 0, 0] },
            blur: 8,
          },
        },
        {
          kind: 'text',
          name: 'Curved Arabic',
          text: 'شارع النيل',
          x: 0,
          y: 0,
          font: 'Noto Sans Bold',
          size: 32,
          color: [0.1, 0.2, 0.3],
          tracking: 150,
          justify: 'center',
          anchorAlign: 'center-middle',
          opacity: 0.9,
          pathMask: {
            vertices: [[100, 500], [900, 500]],
            inTangents: [[0, 0], [-80, -60]],
            outTangents: [[80, -60], [0, 0]],
            closed: false,
          },
        },
        {
          kind: 'text',
          name: 'Banner Text',
          text: 'Nile View',
          x: 500,
          y: 400,
          rotation: 12,
          font: 'Segoe UI Bold',
          size: 24,
          color: [0, 0, 0],
          opacity: 1,
          anchorAlign: 'center-middle',
          backgroundBox: {
            kind: 'tape',
            color: [0.96, 0.96, 0.2],
            padX: 14,
            padY: 7,
            opacity: 1,
            tiltDeg: -1.5,
          },
        },
        {
          kind: 'precomp',
          name: 'Photo Circle',
          compName: 'Marker - Photo Circle',
          width: 120,
          height: 120,
          anchor: [60, 60],
          position: [1200, 600],
          opacity: 0.85,
          layers: [
            {
              kind: 'footage',
              name: 'Photo',
              file: 'images/markers/m1-photo.png',
              opacity: 1,
              fitBox: { frameX: 28, frameY: 28, frameW: 64, frameH: 64, fit: 'cover', zoom: 1.5, panX: 0.5, panY: 0 },
              clipMask: {
                name: 'Photo Clip',
                shapes: [{ kind: 'ellipse', width: 64, height: 64, position: [60, 60] }],
              },
            },
            {
              kind: 'shape',
              name: 'Ring',
              position: [0, 0],
              opacity: 1,
              trim: { start: 0, end: 100 },
              groups: [
                {
                  name: 'Ring',
                  shapes: [{ kind: 'ellipse', width: 64, height: 64, position: [60, 60] }],
                  strokes: [{ name: 'Ring', color: [0.9, 0.1, 0.3], width: 4 }],
                },
              ],
            },
          ],
        },
      ],
    }

    const run = runBuildScript(payload)
    expect(run.result?.status).toBe('ok')
    expect(run.result?.counts?.overlays).toBe(4)

    const rootFolder = run.folders.find((f) => f.name === 'Map Maker – Cairo')!
    const markersFolder = run.folders.find((f) => f.name === 'Markers')!
    const imagesMarkersFolder = run.folders.find((f) => f.name === 'Markers' && f.parentFolder !== rootFolder)!
    expect(markersFolder.parentFolder).toBe(rootFolder)
    expect(imagesMarkersFolder.parentFolder).toBe(run.folders.find((f) => f.name === 'Images'))

    const mapComp = run.comps.find((c) => c.name === 'Cairo Map')!
    const dimLayer = mapComp.layerList.find((l) => l.name === 'Spotlight Dim')!
    // Stroke added before Fill in ADBE Vectors Group so Stroke renders on top
    const dimGrpVecs = dimLayer.property('ADBE Root Vectors Group').children[0].property('ADBE Vectors Group')
    const strokeIdx = dimGrpVecs.children.findIndex((c) => c.matchName === 'ADBE Vector Graphic - Stroke')
    const fillIdx = dimGrpVecs.children.findIndex((c) => c.matchName === 'ADBE Vector Graphic - Fill')
    expect(strokeIdx).toBeGreaterThan(-1)
    expect(fillIdx).toBeGreaterThan(strokeIdx)
    // Subtract mask + Drop Shadow opacity 0..255 + Glow + Blur
    const maskAtom = dimLayer.property('ADBE Mask Parade').children[0]
    expect(maskAtom.maskMode).toBe(6814)
    const fxChildren = dimLayer.property('ADBE Effect Parade').children
    const ds = fxChildren.find((c) => c.matchName === 'ADBE Drop Shadow')!
    expect(ds.property('ADBE Drop Shadow-0002').value).toBeCloseTo(0.4 * 255, 2)
    expect(fxChildren.some((c) => c.matchName === 'ADBE Glo2')).toBe(true)
    expect(fxChildren.some((c) => c.matchName === 'ADBE Gaussian Blur 2')).toBe(true)

    // Curved text has MaskMode.NONE and ADBE Text Path Options wired
    const curvedLayer = mapComp.layerList.find((l) => l.name === 'Curved Arabic')!
    expect(curvedLayer.property('ADBE Mask Parade').children[0].maskMode).toBe(6812)
    const pathOpts = curvedLayer.property('ADBE Text Properties').property('ADBE Text Path Options')
    expect(pathOpts.property('ADBE Text Path').value).toBe(1)
    expect(pathOpts.property('ADBE Text Perpendicular To Path').value).toBe(true)

    // Banner text has parented tape background layer directly beneath it
    const bannerLayer = mapComp.layerList.find((l) => l.name === 'Banner Text')!
    const bgLayer = mapComp.layerList.find((l) => l.name === 'Banner Text Background')!
    expect(bgLayer.parent).toBe(bannerLayer)
    expect(bgLayer.property('ADBE Transform Group').property('ADBE Rotate Z').value).toBeCloseTo(-1.5, 4)

    // Precomp placed with collapseTransformation = true, anchorPoint, opacity, and child track matte
    const markerPrecomp = run.comps.find((c) => c.name === 'Marker - Photo Circle')!
    expect(markerPrecomp.parentFolder).toBe(markersFolder)
    const precompLayer = mapComp.layerList.find((l) => l.source === markerPrecomp)!
    expect(precompLayer.collapseTransformation).toBe(true)
    expect(precompLayer.property('ADBE Transform Group').property('ADBE Anchor Point').value).toEqual([60, 60])
    expect(precompLayer.property('ADBE Transform Group').property('ADBE Position').value).toEqual([1200, 600])
    expect(precompLayer.property('ADBE Transform Group').property('ADBE Opacity').value).toBeCloseTo(85, 4)

    const photoLayer = markerPrecomp.layerList.find((l) => l.name === 'Photo')!
    const matteLayer = markerPrecomp.layerList.find((l) => l.name === 'Photo Clip')!
    expect(photoLayer.trackMatteLayer).toBe(matteLayer)
    expect(photoLayer.trackMatteType).toBe(5013)
    expect(run.importedFiles.some((f) => f.path.endsWith('images/markers/m1-photo.png'))).toBe(true)
  })

  it('writes result.json before opening the viewer and avoids orphaned empty files when write throws', () => {
    const okRun = runBuildScript(makePayload('new'))
    expect(okRun.openInViewerSawResult).toBe(true)

    const permDeniedRun = runBuildScript(makePayload('new'), { throwOnWrite: true })
    expect(permDeniedRun.result).toBeNull()
    expect(permDeniedRun.writtenFiles.has('C:/out/Cairo (After Effects)/result.json')).toBe(false)
  })
})
