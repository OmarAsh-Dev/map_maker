import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AeExportPayload } from './aeTypes'
import {
  allocateAeFolder,
  findAfterEffects,
  runInAfterEffects,
  serializeAeData,
  writeAeProject,
} from './afterEffects'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'map-maker-ae-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function samplePayload(): AeExportPayload {
  return {
    name: 'Cairo',
    projectMode: 'new',
    mapComp: { width: 1920, height: 1080, fps: 30, duration: 10, bg: [0.93, 0.92, 0.88] },
    mainComp: { width: 1920, height: 1080, fps: 30, duration: 10 },
    attribution: '© OpenStreetMap contributors',
    stackOrder: ['background', 'road'],
    images: [{ name: 'Background', file: 'images/01 Background.png', stackGroup: 'background', stackRole: 'geometry' }],
    controls: [{ key: 'road.arterial', label: 'Arterial', color: [0.9, 0.6, 0.2], outline: [0.4, 0.3, 0.1] }],
    vectors: [
      {
        name: 'Arterial – Tahrir Street شارع التحرير\u2028Line2\u2029',
        stackGroup: 'road',
        level: 'surface',
        opacity: 1,
        labelColor: 11,
        groups: [{ name: 'Tahrir Street', stretches: [{ k: 0.25, vertices: [[10, 20], [100, 200]] }] }],
        strokes: [{ name: 'Road', color: [0.9, 0.6, 0.2], width: 8, controlKey: 'road.arterial', controlKind: 'color' }],
        widthControlKey: 'road.arterial',
      },
    ],
    texts: [],
    nulls: [],
    overlays: [],
  }
}

describe('findAfterEffects', () => {
  it('picks the newest After Effects version across folder scan and registry', async () => {
    const info = await findAfterEffects({
      platform: 'win32',
      programFilesDirs: ['C:\\Program Files'],
      listAdobeDirs: async () => ['Adobe After Effects 2025', 'Adobe After Effects 2027'],
      queryRegistryInstallPaths: async () => [
        { version: '24.0', installPath: 'D:\\Custom\\AE2024\\Support Files' },
        { version: '27.0', installPath: 'C:\\Program Files\\Adobe\\Adobe After Effects 2027\\Support Files' },
      ],
      fileExists: async (p) => p.endsWith('AfterFX.exe'),
    })
    expect(info).toEqual({
      found: true,
      exePath: 'C:\\Program Files\\Adobe\\Adobe After Effects 2027\\Support Files\\AfterFX.exe',
      version: '2027',
    })
  })

  it('returns not-found when no After Effects installation exists', async () => {
    const info = await findAfterEffects({
      platform: 'win32',
      programFilesDirs: ['C:\\Program Files'],
      listAdobeDirs: async () => [],
      queryRegistryInstallPaths: async () => [],
      fileExists: async () => false,
    })
    expect(info).toEqual({ found: false, exePath: null, version: null })
  })
})

describe('allocateAeFolder', () => {
  it('creates "<Name> (After Effects)" and increments suffix without overwriting existing folders', async () => {
    const root = await makeTempDir()
    const first = await allocateAeFolder(join(root, 'map.aep'))
    expect(first.projectName).toBe('map')
    expect(first.folderPath).toBe(join(root, 'map (After Effects)'))

    // Leave a marker file inside the first folder to prove it is untouched.
    await writeFile(join(first.folderPath, 'keep.txt'), 'original')

    const second = await allocateAeFolder(join(root, 'map'))
    expect(second.projectName).toBe('map')
    expect(second.folderPath).toBe(join(root, 'map (After Effects 2)'))

    const third = await allocateAeFolder(join(root, 'map.aep'))
    expect(third.folderPath).toBe(join(root, 'map (After Effects 3)'))

    expect(await readFile(join(first.folderPath, 'keep.txt'), 'utf8')).toBe('original')
  })
})

describe('serializeAeData & writeAeProject', () => {
  it('produces valid ES3 JS literal preserving Arabic and escaping U+2028/U+2029 without BOM', async () => {
    const payload = samplePayload()
    const code = serializeAeData(payload)
    expect(code.startsWith('var MAP_MAKER_DATA = ')).toBe(true)
    expect(code).not.toContain('\u2028')
    expect(code).not.toContain('\u2029')
    expect(code).toContain('\\u2028')
    expect(code).toContain('\\u2029')
    expect(code).toContain('شارع التحرير')

    const parsed = new Function(`${code}\nreturn MAP_MAKER_DATA;`)() as AeExportPayload
    expect(parsed.vectors[0].name).toBe(payload.vectors[0].name)

    const dir = await makeTempDir()
    const { dataPath, scriptPath } = await writeAeProject(dir, payload, '// build')
    const dataBuf = await readFile(dataPath)
    const scriptBuf = await readFile(scriptPath)
    expect(dataBuf[0]).not.toBe(0xef)
    expect(scriptBuf[0]).not.toBe(0xef)
    expect(scriptBuf.toString('utf8')).toBe('// build')
  })
})

describe('runInAfterEffects', () => {
  it('spawns AfterFX.exe with -s $.evalFile using forward slashes and reads result.json', async () => {
    const dir = await makeTempDir()
    const scriptPath = join(dir, 'build.jsx')
    const resultPath = join(dir, 'result.json')
    const spawnCalls: { exe: string; args: string[] }[] = []

    const res = await runInAfterEffects('C:\\AE\\AfterFX.exe', dir, scriptPath, {
      pollMs: 10,
      timeoutMs: 1000,
      isAeRunning: async () => true,
      spawnAe: (exe, args) => {
        spawnCalls.push({ exe, args })
        setTimeout(() => {
          void writeFile(
            resultPath,
            JSON.stringify({
              status: 'ok',
              aepPath: join(dir, 'Cairo.aep'),
              counts: { images: 1, vectors: 2, texts: 0, nulls: 0 },
              durationMs: 420,
            }),
          )
        }, 25)
      },
    })

    expect(spawnCalls).toHaveLength(1)
    expect(spawnCalls[0].exe).toBe('C:\\AE\\AfterFX.exe')
    expect(spawnCalls[0].args[0]).toBe('-s')
    expect(spawnCalls[0].args[1]).toBe(`$.evalFile(new File('${scriptPath.replace(/\\/g, '/')}'));`)
    expect(res.status).toBe('ok')
    expect(res.folderPath).toBe(dir)
    expect(res.aepPath).toBe(join(dir, 'Cairo.aep'))
  })

  it('returns cancelled and error statuses from result.json cleanly', async () => {
    const dir = await makeTempDir()
    const scriptPath = join(dir, 'build.jsx')
    const resultPath = join(dir, 'result.json')

    const cancelled = await runInAfterEffects('C:\\AE\\AfterFX.exe', dir, scriptPath, {
      pollMs: 10,
      timeoutMs: 500,
      isAeRunning: async () => true,
      spawnAe: () => {
        void writeFile(resultPath, JSON.stringify({ status: 'cancelled' }))
      },
    })
    expect(cancelled).toEqual({ status: 'cancelled', folderPath: dir })

    const errored = await runInAfterEffects('C:\\AE\\AfterFX.exe', dir, scriptPath, {
      pollMs: 10,
      timeoutMs: 500,
      isAeRunning: async () => true,
      spawnAe: () => {
        void writeFile(resultPath, JSON.stringify({ status: 'error', message: 'Line 42: bad shape' }))
      },
    })
    expect(errored).toEqual({ status: 'error', folderPath: dir, message: 'Line 42: bad shape' })
  })

  it('returns timeout status when AE does not write result.json before deadline', async () => {
    const dir = await makeTempDir()
    const spawnAe = vi.fn()
    const res = await runInAfterEffects('C:\\AE\\AfterFX.exe', dir, join(dir, 'build.jsx'), {
      pollMs: 10,
      timeoutMs: 45,
      coldRetryMs: 1000,
      isAeRunning: async () => true,
      spawnAe,
    })
    expect(spawnAe).toHaveBeenCalledTimes(1)
    expect(res).toEqual({ status: 'timeout', folderPath: dir })
  })

  it('re-sends -s once when AE started cold and is now running without having written result.json', async () => {
    const dir = await makeTempDir()
    const scriptPath = join(dir, 'build.jsx')
    const resultPath = join(dir, 'result.json')
    let calls = 0
    let runningChecks = 0

    const res = await runInAfterEffects('C:\\AE\\AfterFX.exe', dir, scriptPath, {
      pollMs: 10,
      coldRetryMs: 25,
      timeoutMs: 500,
      isAeRunning: async () => {
        runningChecks++
        return runningChecks > 1 // false before launch, true once AE boots
      },
      spawnAe: () => {
        calls++
        if (calls === 2) {
          void writeFile(resultPath, JSON.stringify({ status: 'ok', aepPath: join(dir, 'Cairo.aep') }))
        }
      },
    })

    expect(calls).toBe(2)
    expect(res.status).toBe('ok')
  })
})
