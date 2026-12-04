import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { isMapExportActive } from './ipc'
import { createUpdateController, type UpdateStatus } from './updateController'

const STARTUP_CHECK_DELAY = 5_000
const CHECK_INTERVAL = 4 * 60 * 60 * 1_000

function notifyWindows(status: UpdateStatus) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) window.webContents.send('updates:status', status)
  }
}

export function registerUpdateIpc(): void {
  const installedOnWindows = process.platform === 'win32' && app.isPackaged &&
    existsSync(join(process.resourcesPath, 'map-maker-installed'))
  const controller = installedOnWindows
    ? createUpdateController(autoUpdater, notifyWindows, () => !isMapExportActive())
    : null

  ipcMain.handle('updates:get-status', (): UpdateStatus => controller?.getStatus() ?? { state: 'unsupported' })
  ipcMain.handle('updates:check', () => controller?.check())
  ipcMain.handle('updates:install', () => controller?.install() ?? false)

  if (controller) {
    const startup = setTimeout(() => void controller.check(), STARTUP_CHECK_DELAY)
    const interval = setInterval(() => void controller.check(), CHECK_INTERVAL)
    app.once('before-quit', () => {
      clearTimeout(startup)
      clearInterval(interval)
    })
  }
}
