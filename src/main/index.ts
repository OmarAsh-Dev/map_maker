import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'path'
import { registerExportIpc } from './ipc'
import { readMapAreaFile, serializeMapArea, writeMapAreaFile } from './mapArea'
import { PresetStore, validatePresetStyle } from './presets'
import { registerUpdateIpc } from './updates'

const PRESET_FILTERS = [{ name: 'Style preset', extensions: ['json'] }]
const MAP_AREA_FILTERS = [{ name: 'Map Maker area', extensions: ['json'] }]
const MARKER_IMAGE_FILTERS = [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }]
const MAX_MARKER_IMAGE_BYTES = 40 * 1024 * 1024
const MARKER_IMAGE_MIMES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
} as const
const TITLE_BAR_OVERLAY = { height: 32, color: '#00000000', symbolColor: '#edf4fc' }

app.setName('Map Maker')
app.userAgentFallback = `MapMaker/${app.getVersion()} (${app.userAgentFallback})`

async function exportPresetFile(window: BrowserWindow, defaultPath: string, styleJson: string): Promise<boolean> {
  const result = await dialog.showSaveDialog(window, {
    title: 'Export style preset',
    defaultPath,
    filters: PRESET_FILTERS,
  })
  if (result.canceled || !result.filePath) return false
  await writeFile(result.filePath, styleJson, 'utf8')
  return true
}

function registerIpcHandlers(): void {
  const presets = new PresetStore(join(app.getPath('userData'), 'presets'))

  ipcMain.handle('presets:save', (_event, name: string, styleJson: string) =>
    presets.save(name, styleJson)
  )
  ipcMain.handle('presets:list', () => presets.list())
  ipcMain.handle('presets:load', (_event, name: string) => presets.load(name))
  ipcMain.handle('presets:delete', (_event, name: string) => presets.remove(name))
  ipcMain.handle('presets:import', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Import style preset',
      filters: PRESET_FILTERS,
      properties: ['openFile'],
    })
    const filePath = result.filePaths[0]
    return result.canceled || !filePath ? null : presets.importFile(filePath)
  })
  ipcMain.handle('presets:export', async (event, name: string) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return false
    const styleJson = await presets.load(name)
    if (styleJson === null) throw new Error('This preset no longer exists.')
    return exportPresetFile(window, presets.fileName(name), styleJson)
  })
  ipcMain.handle('presets:export-current', (event, styleJson: string) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return false
    validatePresetStyle(styleJson)
    return exportPresetFile(window, 'map-style.json', styleJson)
  })
  ipcMain.handle('map-area:save', async (event, area: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return false
    const json = serializeMapArea(area)
    const result = await dialog.showSaveDialog(window, {
      title: 'Save Map Area',
      defaultPath: 'map-area.mapmaker.json',
      filters: MAP_AREA_FILTERS,
    })
    if (result.canceled || !result.filePath) return false
    await writeMapAreaFile(result.filePath, json)
    return true
  })
  ipcMain.handle('map-area:open', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Open Map Area',
      filters: MAP_AREA_FILTERS,
      properties: ['openFile'],
    })
    const filePath = result.filePaths[0]
    return result.canceled || !filePath ? null : readMapAreaFile(filePath)
  })
  ipcMain.handle('marker-image:choose', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose marker image',
      filters: MARKER_IMAGE_FILTERS,
      properties: ['openFile'],
    })
    const filePath = result.filePaths[0]
    if (result.canceled || !filePath) return null
    const ext = extname(filePath).toLowerCase()
    if (!Object.hasOwn(MARKER_IMAGE_MIMES, ext)) throw new Error('Unsupported image format.')
    const mime = MARKER_IMAGE_MIMES[ext as keyof typeof MARKER_IMAGE_MIMES]
    const info = await stat(filePath)
    if (!info.isFile() || info.size > MAX_MARKER_IMAGE_BYTES) {
      throw new Error('Choose an image no larger than 40 MB.')
    }
    const buf = await readFile(filePath)
    if (buf.byteLength > MAX_MARKER_IMAGE_BYTES) {
      throw new Error('Choose an image no larger than 40 MB.')
    }
    return { name: basename(filePath), mime, base64: buf.toString('base64') }
  })
  ipcMain.on('window:set-theme', (event, theme: unknown) => {
    if (process.platform !== 'win32' || (theme !== 'light' && theme !== 'dark')) return
    BrowserWindow.fromWebContents(event.sender)?.setTitleBarOverlay({
      ...TITLE_BAR_OVERLAY,
      symbolColor: theme === 'light' ? '#172335' : TITLE_BAR_OVERLAY.symbolColor,
    })
  })

  registerExportIpc()
  registerUpdateIpc()
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    title: 'Map Maker',
    icon: join(__dirname, '../../resources/icon.png'),
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: TITLE_BAR_OVERLAY } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true
    }
  })

  // No app menu: with one, pressing Alt (a crop shortcut) would focus the hidden menu bar.
  mainWindow.removeMenu()
  if (!app.isPackaged) {
    // Removing the menu also removes its DevTools shortcut, so keep F12 in development.
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        event.preventDefault()
        mainWindow.webContents.toggleDevTools()
      }
    })
  }

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
