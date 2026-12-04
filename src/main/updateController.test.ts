import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { createUpdateController } from './updateController'

function mockUpdater() {
  return Object.assign(new EventEmitter(), {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    allowDowngrade: true,
    allowPrerelease: true,
    disableWebInstaller: false,
    checkForUpdates: vi.fn(async () => ({ isUpdateAvailable: true, updateInfo: { version: '1.2.2' } })),
    downloadUpdate: vi.fn(async () => ['setup.exe']),
    quitAndInstall: vi.fn(),
  })
}

describe('desktop updates', () => {
  it('downloads a new stable version once and reports progress without restarting', async () => {
    const updater = mockUpdater()
    const publish = vi.fn()
    updater.downloadUpdate.mockImplementation(async () => {
      updater.emit('download-progress', { percent: 63.5 })
      return ['setup.exe']
    })
    const updates = createUpdateController(updater, publish, () => true)

    await Promise.all([updates.check(), updates.check()])

    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledWith({ state: 'downloading', version: '1.2.2', percent: 64 })
    expect(updates.getStatus()).toEqual({ state: 'ready', version: '1.2.2' })
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    expect(updater).toMatchObject({ autoInstallOnAppQuit: false, allowDowngrade: false, allowPrerelease: false, disableWebInstaller: true })
  })

  it('blocks a restart during an export and installs once the export is finished', async () => {
    let canRestart = false
    const updater = mockUpdater()
    const updates = createUpdateController(updater, vi.fn(), () => canRestart)
    expect(updates.install()).toBe(false)
    await updates.check()

    expect(updates.install()).toBe(false)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()

    canRestart = true
    expect(updates.install()).toBe(true)
    expect(updates.install()).toBe(false)
    expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true)
  })

  it('can retry a failed check and does not download when already up to date', async () => {
    const updater = mockUpdater()
    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: { version: '1.2.1' } })
    const updates = createUpdateController(updater, vi.fn(), () => true)

    await updates.check()
    expect(updates.getStatus()).toEqual({ state: 'error' })

    await updates.check()
    expect(updates.getStatus()).toEqual({ state: 'up-to-date' })
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
  })
})
