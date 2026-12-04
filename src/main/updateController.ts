export type UpdateStatus =
  | { state: 'unsupported' | 'idle' | 'checking' | 'up-to-date' | 'installing' | 'error' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }

interface DesktopUpdater {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowPrerelease: boolean
  allowDowngrade: boolean
  disableWebInstaller: boolean
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): void
  on(event: 'error', listener: (error: Error) => void): void
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>
  downloadUpdate(): Promise<string[]>
  quitAndInstall(isSilent: boolean, runAfterInstall: boolean): void
}

export function createUpdateController(
  updater: DesktopUpdater,
  publish: (status: UpdateStatus) => void,
  canRestart: () => boolean
) {
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.allowPrerelease = false
  updater.allowDowngrade = false
  updater.disableWebInstaller = true

  let status: UpdateStatus = { state: 'idle' }
  const getStatus = (): UpdateStatus => status

  function changeStatus(next: UpdateStatus) {
    status = next
    publish(next)
  }

  function reportFailure(error: unknown) {
    console.warn('Map Maker updater:', error)
    changeStatus({ state: 'error' })
  }

  updater.on('download-progress', ({ percent }) => {
    if (status.state !== 'downloading' || !Number.isFinite(percent)) return
    const progress = Math.max(0, Math.min(100, Math.round(percent)))
    if (status.percent !== progress) changeStatus({ ...status, percent: progress })
  })
  updater.on('error', (error) => {
    // Check and download also reject their promises. Installation can report an error only via this event.
    if (status.state === 'installing') reportFailure(error)
  })

  async function check() {
    if (status.state !== 'idle' && status.state !== 'up-to-date' && status.state !== 'error') return
    changeStatus({ state: 'checking' })
    try {
      const result = await updater.checkForUpdates()
      if (!result?.isUpdateAvailable) {
        changeStatus({ state: 'up-to-date' })
        return
      }
      const { version } = result.updateInfo
      changeStatus({ state: 'downloading', version, percent: 0 })
      await updater.downloadUpdate()
      changeStatus({ state: 'ready', version })
    } catch (error) {
      reportFailure(error)
    }
  }

  function install(): boolean {
    if (status.state !== 'ready' || !canRestart()) return false
    changeStatus({ state: 'installing' })
    try {
      updater.quitAndInstall(true, true)
      return getStatus().state !== 'error'
    } catch (error) {
      reportFailure(error)
      return false
    }
  }

  return { getStatus, check, install }
}
