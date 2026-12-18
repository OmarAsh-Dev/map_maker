import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import type { ExportJobSpec } from '../main/export/exportSession'

const { ipcRenderer, contextBridge } = vi.hoisted(() => ({
  ipcRenderer: {
    invoke: vi.fn(),
    send: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn(),
  },
  contextBridge: {
    exposeInMainWorld: vi.fn(),
  },
}))

vi.mock('electron', () => ({
  contextBridge,
  ipcRenderer,
}))

import '../preload/index'

const api = (contextBridge.exposeInMainWorld as Mock).mock.calls.find(
  (entry) => entry[0] === 'api'
)?.[1] as Record<string, (...args: unknown[]) => unknown> | undefined

if (!api) {
  throw new Error('api was not exposed on window')
}

const SPEC: ExportJobSpec = {
  mode: 'flat',
  container: 'png-folder',
  cols: 1,
  rows: 1,
  chunkPx: 2048,
  actualWidth: 2048,
  actualHeight: 2048,
  outWidth: 2048,
  outHeight: 2048,
  groups: [],
  outPath: 'C:/out/map.png',
  attribution: null,
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('preload export api wiring', () => {
  it('beginExport pairs with ipcMain.handle via invoke', () => {
    api.beginExport(SPEC)
    expect(ipcRenderer.invoke).toHaveBeenCalledWith('export:begin', SPEC)
    expect(ipcRenderer.send).not.toHaveBeenCalledWith('export:begin', expect.anything())
  })

  it('sendChunk and cancelExport use one-way send', () => {
    api.sendChunk('Flat', 0, 0, new ArrayBuffer(8))
    expect(ipcRenderer.send).toHaveBeenCalledWith('export:chunk', 'Flat', 0, 0, expect.any(ArrayBuffer))
    api.cancelExport()
    expect(ipcRenderer.send).toHaveBeenCalledWith('export:cancel')
  })
})

it('uses native dialogs for preset import and export without passing filesystem paths', () => {
  api.importPreset()
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('presets:import')
  api.exportPreset('Cairo')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('presets:export', 'Cairo')
  api.exportCurrentStyle('{}')
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('presets:export-current', '{}')
})

it('sends map area data through the dedicated save and open channels', () => {
  const area = { kind: 'map-maker-area', version: 1 }
  api.saveMapArea(area)
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('map-area:save', area)
  api.openMapArea()
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('map-area:open')
})

it('chooses a marker image through its IPC channel', () => {
  api.chooseMarkerImage()
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('marker-image:choose')
})

it('exposes After Effects detection and AE data IPC channels', () => {
  api.detectAfterEffects()
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('ae:detect')
  const payload = { name: 'Cairo' }
  api.setAeData(payload)
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('export:set-ae-data', payload)
})
