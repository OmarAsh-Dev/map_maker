import { dialog, ipcMain } from 'electron'
import { findAfterEffects } from './export/afterEffects'
import type { AeExportPayload, AeInfo } from './export/aeTypes'
import { ExportSession, type ExportJobSpec } from './export/exportSession'
import { validateExportSpec } from './export/validateSpec'

let activeSession: ExportSession | null = null
let finishingExports = 0
let cachedAeInfo: Promise<AeInfo> | null = null

export function isMapExportActive(): boolean {
  return activeSession !== null || finishingExports > 0
}

export type ExportPathKind = 'psd' | 'png-folder' | 'png' | 'after-effects'

export function registerExportIpc(): void {
  ipcMain.handle('export:begin', (event, spec: ExportJobSpec) => {
    validateExportSpec(spec)
    activeSession?.cancel()
    activeSession = new ExportSession(spec, (p) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('export:progress', p)
      }
    })
  })

  ipcMain.on(
    'export:chunk',
    (_event, groupLabel: string, col: number, row: number, png: ArrayBuffer) => {
      const session = activeSession
      if (!session) return
      if (
        typeof groupLabel !== 'string' ||
        !Number.isInteger(col) ||
        !Number.isInteger(row) ||
        col < 0 ||
        row < 0
      ) {
        return
      }
      try {
        const buffer = Buffer.from(png)
        void session
          .addChunk(groupLabel, { col, row, png: buffer })
          .catch(() => {})
      } catch {
        return
      }
    }
  )

  ipcMain.on('export:empty-chunk', (_event, groupLabel: string, col: number, row: number) => {
    const session = activeSession
    if (!session) return
    if (typeof groupLabel !== 'string' || !Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0) return
    void session.addEmptyChunk(groupLabel, col, row).catch(() => {})
  })

  ipcMain.handle('ae:detect', () => {
    if (!cachedAeInfo) cachedAeInfo = findAfterEffects()
    return cachedAeInfo
  })

  ipcMain.handle('export:set-ae-data', (_event, payload: AeExportPayload) => {
    const session = activeSession
    if (!session) throw new Error('No active export session')
    session.setAeData(payload)
  })

  ipcMain.handle('export:finish', async () => {
    const session = activeSession
    if (!session) throw new Error('No active export session')
    finishingExports++
    try {
      await session.finish()
    } finally {
      finishingExports--
      if (activeSession === session) activeSession = null
    }
  })

  ipcMain.on('export:cancel', () => {
    activeSession?.cancel()
    activeSession = null
  })

  ipcMain.handle('export:select-path', async (event, defaultName: string, kind?: ExportPathKind) => {
    if (kind === 'png-folder') {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
      })
      return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
    }
    const result = await dialog.showSaveDialog({
      defaultPath: defaultName,
      filters:
        kind === 'psd'
          ? [{ name: 'Photoshop PSD', extensions: ['psd'] }]
          : kind === 'after-effects'
            ? [{ name: 'After Effects Project', extensions: ['aep'] }]
            : [{ name: 'PNG Image', extensions: ['png'] }],
    })
    return result.canceled || !result.filePath ? null : result.filePath
  })
}
