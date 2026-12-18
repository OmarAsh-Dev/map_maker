import { describe, expect, it } from 'vitest'
import type { AeExportPayload } from './aeTypes'
import { AE_BUILD_SCRIPT } from './aeBuildScript'

interface MockProp {
  name: string
  matchName: string
  value: unknown
  expression: string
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
  collapseTransformation: boolean
  parent: MockLayer | null
  source: unknown
  root: MockProp
  property(name: string): MockProp
  moveToBeginning(): void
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
  opts: { newProjectReturnsNull?: boolean; badFonts?: Set<string> } = {},
) {
  const writtenFiles = new Map<string, string>()
  const folders: { name: string; parentFolder: unknown }[] = []
  const comps: MockComp[] = []
  const importedFiles: { path: string; parentFolder: unknown }[] = []
  let newProjectCalls = 0
  let savedPath: string | null = null
  let undoOpen = 0
  let undoClosed = 0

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
      collapseTransformation: false,
      parent: null,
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
          },
        }
        comps.push(comp)
        return comp
      },
    },
    importFile(importOpts: { file: { fsName: string } }) {
      const item = { name: importOpts.file.fsName.split('/').pop() ?? 'img.png', path: importOpts.file.fsName, parentFolder: project.rootFolder }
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
    exists = true
    encoding = ''
    error = ''
    parent: { fsName: string }
    constructor(path: string) {
      this.fsName = path
      const idx = path.lastIndexOf('/')
      this.parent = { fsName: idx >= 0 ? path.slice(0, idx) : '.' }
    }
    open(_mode: string) {
      return true
    }
    write(content: string) {
      writtenFiles.set(this.fsName, content)
    }
    close() {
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

  try {
    const fn = new Function(
      'app',
      '$',
      'File',
      'Folder',
      'ImportOptions',
      'Shape',
      'ParagraphJustification',
      'alert',
      AE_BUILD_SCRIPT,
    )
    fn(app, dollar, MockFile, { desktop: { fsName: 'C:/Desktop' } }, MockImportOptions, MockShape, ParagraphJustification, () => {})
  } finally {
    delete (globalThis as Record<string, unknown>).MAP_MAKER_DATA
  }

  const resultRaw = writtenFiles.get('C:/out/Cairo (After Effects)/result.json')
  const result = resultRaw ? JSON.parse(resultRaw) : null
  return { result, comps, folders, importedFiles, newProjectCalls, savedPath, undoOpen, undoClosed }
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

    // Road layer has Arabic name, position [0, 0], per-stretch Trim Paths expressions, and Alt-click comment
    const roadLayer = mapComp.layerList.find((l) => l.name === 'Arterial – Tahrir Street شارع التحرير')!
    expect(roadLayer.property('ADBE Transform Group').property('ADBE Position').value).toEqual([0, 0])
    const rootVectors = roadLayer.property('ADBE Root Vectors Group')
    const streetGroup = rootVectors.children[0].property('ADBE Vectors Group')
    const firstStretch = streetGroup.children[0].property('ADBE Vectors Group')
    const trim = firstStretch.children.find((c) => c.matchName === 'ADBE Vector Filter - Trim')!
    const trimEndExpr = trim.property('ADBE Vector Trim End').expression
    expect(trimEndExpr).toContain('Alt-click')
    expect(trimEndExpr).toContain('0.1')

    // No Project panel folders named Roads or Labels (AE timeline layers don't live in Project folders)
    expect(run.folders.map((f) => f.name)).toContain('Images')
    expect(run.folders.map((f) => f.name)).not.toContain('Roads')
    expect(run.folders.map((f) => f.name)).not.toContain('Labels')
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
})
