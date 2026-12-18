import { contextBridge, ipcRenderer } from 'electron'
import type { AeExportPayload, AeInfo } from '../main/export/aeTypes'
import type { ExportJobSpec, ExportProgress } from '../main/export/exportSession'
import type { ImportedPreset } from '../main/presets'
import type { MapArea } from '../main/mapArea'
import type { UpdateStatus } from '../main/updateController'

export interface PresetMeta {
  name: string
  mtime: number
}

export type ExportPathKind = 'psd' | 'png-folder' | 'png' | 'after-effects'

export interface ChosenMarkerImage {
  name: string
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'
  base64: string
}

const api = {
  usesWindowTitleBar: process.platform === 'win32',
  setWindowTheme: (theme: 'light' | 'dark'): void => ipcRenderer.send('window:set-theme', theme),
  updates: {
    getStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('updates:get-status'),
    check: (): Promise<void> => ipcRenderer.invoke('updates:check'),
    install: (): Promise<boolean> => ipcRenderer.invoke('updates:install'),
    onStatus: (callback: (status: UpdateStatus) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus): void => callback(status)
      ipcRenderer.on('updates:status', listener)
      return () => { ipcRenderer.removeListener('updates:status', listener) }
    },
  },
  savePreset: (name: string, styleJson: string): Promise<void> =>
    ipcRenderer.invoke('presets:save', name, styleJson),
  listPresets: (): Promise<PresetMeta[]> => ipcRenderer.invoke('presets:list'),
  loadPreset: (name: string): Promise<string | null> =>
    ipcRenderer.invoke('presets:load', name),
  deletePreset: (name: string): Promise<void> =>
    ipcRenderer.invoke('presets:delete', name),
  importPreset: (): Promise<ImportedPreset | null> => ipcRenderer.invoke('presets:import'),
  exportPreset: (name: string): Promise<boolean> => ipcRenderer.invoke('presets:export', name),
  exportCurrentStyle: (styleJson: string): Promise<boolean> =>
    ipcRenderer.invoke('presets:export-current', styleJson),
  saveMapArea: (area: MapArea): Promise<boolean> => ipcRenderer.invoke('map-area:save', area),
  openMapArea: (): Promise<MapArea | null> => ipcRenderer.invoke('map-area:open'),
  chooseMarkerImage: (): Promise<ChosenMarkerImage | null> => ipcRenderer.invoke('marker-image:choose'),
  beginExport: (spec: ExportJobSpec): void => {
    void ipcRenderer.invoke('export:begin', spec)
  },
  sendChunk: (groupLabel: string, col: number, row: number, png: ArrayBuffer): void => {
    ipcRenderer.send('export:chunk', groupLabel, col, row, png)
  },
  sendEmptyChunk: (groupLabel: string, col: number, row: number): void => {
    ipcRenderer.send('export:empty-chunk', groupLabel, col, row)
  },
  detectAfterEffects: (): Promise<AeInfo> => ipcRenderer.invoke('ae:detect'),
  setAeData: (payload: AeExportPayload): Promise<void> =>
    ipcRenderer.invoke('export:set-ae-data', payload),
  finishExport: (): Promise<void> => ipcRenderer.invoke('export:finish'),
  cancelExport: (): void => {
    ipcRenderer.send('export:cancel')
  },
  onExportProgress: (cb: (p: ExportProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, p: ExportProgress): void => {
      cb(p)
    }
    ipcRenderer.on('export:progress', listener)
    return () => {
      ipcRenderer.removeListener('export:progress', listener)
    }
  },
  selectExportPath: (defaultName: string, kind?: ExportPathKind): Promise<string | null> =>
    ipcRenderer.invoke('export:select-path', defaultName, kind)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
