import { execFile, spawn } from 'node:child_process'
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { AeExportPayload, AeInfo, AeResult } from './aeTypes'

const execFileAsync = promisify(execFile)

export interface AeRegistryEntry {
  version: string
  installPath: string
}

export interface AeDiscoveryDeps {
  platform?: NodeJS.Platform
  programFilesDirs?: string[]
  listAdobeDirs?: (adobeDir: string) => Promise<string[]>
  queryRegistryInstallPaths?: () => Promise<AeRegistryEntry[]>
  fileExists?: (filePath: string) => Promise<boolean>
}

export interface AeRunOptions {
  signal?: AbortSignal
  pollMs?: number
  timeoutMs?: number
  spawnAe?: (exePath: string, args: string[], onError?: (err: Error) => void) => void
}

interface Candidate {
  exePath: string
  versionLabel: string
  sortKey: number
}

async function defaultFileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

async function defaultListAdobeDirs(adobeDir: string): Promise<string[]> {
  try {
    const entries = await readdir(adobeDir, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && /^Adobe After Effects/i.test(entry.name))
      .map((entry) => entry.name)
  } catch {
    return []
  }
}

async function defaultQueryRegistryInstallPaths(): Promise<AeRegistryEntry[]> {
  try {
    const { stdout } = await execFileAsync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Adobe\\After Effects', '/s', '/v', 'InstallPath'],
      { windowsHide: true },
    )
    const entries: AeRegistryEntry[] = []
    let currentVersion = ''
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim()
      const keyMatch = /\\After Effects\\([^\\]+)$/i.exec(line)
      if (keyMatch) {
        currentVersion = keyMatch[1].trim()
        continue
      }
      const valMatch = /^InstallPath\s+REG_\w+\s+(.+)$/i.exec(line)
      if (valMatch && currentVersion) {
        entries.push({ version: currentVersion, installPath: valMatch[1].trim().replace(/[\\/]+$/, '') })
      }
    }
    return entries
  } catch {
    return []
  }
}

function parseVersionScore(label: string): { display: string; score: number } {
  const yearMatch = /\b(20\d{2})\b/.exec(label)
  if (yearMatch) {
    const year = Number(yearMatch[1])
    return { display: yearMatch[1], score: year }
  }
  const numMatch = /(\d+)(?:\.(\d+))?/.exec(label)
  if (numMatch) {
    const major = Number(numMatch[1])
    const minor = Number(numMatch[2] ?? 0)
    // AE 24.x -> 2024, 25.x -> 2025, 27.x -> 2027
    const mappedYear = major >= 17 && major < 100 ? 2000 + major : major
    return { display: `${major}${numMatch[2] ? `.${numMatch[2]}` : ''}`, score: mappedYear + minor / 100 }
  }
  return { display: label || 'unknown', score: 0 }
}

export async function findAfterEffects(deps: AeDiscoveryDeps = {}): Promise<AeInfo> {
  const platform = deps.platform ?? process.platform
  if (platform !== 'win32') {
    return { found: false, exePath: null, version: null }
  }

  const programFilesDirs = deps.programFilesDirs ?? [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
  ].filter((dir): dir is string => Boolean(dir))
  const listAdobeDirs = deps.listAdobeDirs ?? defaultListAdobeDirs
  const queryRegistryInstallPaths = deps.queryRegistryInstallPaths ?? defaultQueryRegistryInstallPaths
  const fileExists = deps.fileExists ?? defaultFileExists

  const byKey = new Map<string, Candidate>()

  const addCandidate = async (exePath: string, versionHint: string): Promise<void> => {
    if (!(await fileExists(exePath))) return
    const { display, score } = parseVersionScore(versionHint)
    const norm = exePath.toLowerCase()
    const prev = byKey.get(norm)
    // Prefer 4-digit year display (e.g. "2027") over dotted registry key ("27.0") for the same binary.
    if (!prev || score > prev.sortKey || (score === prev.sortKey && /^\d{4}$/.test(display))) {
      byKey.set(norm, { exePath, versionLabel: display, sortKey: score })
    }
  }

  for (const root of programFilesDirs) {
    const adobeDir = join(root, 'Adobe')
    const dirs = await listAdobeDirs(adobeDir)
    for (const dirName of dirs) {
      const exePath = join(adobeDir, dirName, 'Support Files', 'AfterFX.exe')
      await addCandidate(exePath, dirName)
    }
  }

  const regEntries = await queryRegistryInstallPaths()
  for (const entry of regEntries) {
    const exePath = join(entry.installPath, 'AfterFX.exe')
    await addCandidate(exePath, entry.version)
  }

  const sorted = [...byKey.values()].sort((a, b) => b.sortKey - a.sortKey || b.exePath.localeCompare(a.exePath))
  if (sorted.length === 0) {
    return { found: false, exePath: null, version: null }
  }
  return {
    found: true,
    exePath: sorted[0].exePath,
    version: sorted[0].versionLabel,
  }
}

export async function allocateAeFolder(baseFilePath: string): Promise<{ folderPath: string; projectName: string }> {
  const parent = dirname(baseFilePath)
  const rawBase = basename(baseFilePath).replace(/\.(aep|png|psd)$/i, '').trim()
  const projectName = rawBase.length > 0 ? rawBase : 'map'
  await mkdir(parent, { recursive: true })

  for (let n = 1; n < 10_000; n++) {
    const suffix = n === 1 ? ' (After Effects)' : ` (After Effects ${n})`
    const folderPath = join(parent, `${projectName}${suffix}`)
    try {
      await mkdir(folderPath)
      return { folderPath, projectName }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw err
    }
  }
  throw new Error(`Could not allocate After Effects output folder for "${projectName}"`)
}

export function serializeAeData(data: AeExportPayload): string {
  const { markerAssets: _drop, ...jsxData } = data
  const literal = JSON.stringify(jsxData)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  return `var MAP_MAKER_DATA = ${literal};\n`
}

export async function writeAeProject(
  folderPath: string,
  data: AeExportPayload,
  buildScript: string,
): Promise<{ dataPath: string; scriptPath: string }> {
  await mkdir(folderPath, { recursive: true })
  const dataPath = join(folderPath, 'map-data.jsxinc')
  const scriptPath = join(folderPath, 'build.jsx')
  await writeFile(dataPath, serializeAeData(data), 'utf8')
  await writeFile(scriptPath, buildScript, 'utf8')
  return { dataPath, scriptPath }
}

function defaultSpawnAe(exePath: string, args: string[], onError?: (err: Error) => void): void {
  const child = spawn(exePath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  })
  child.once('error', (err) => {
    onError?.(err)
  })
  child.unref()
}

async function tryReadResult(resultPath: string, folderPath: string): Promise<AeResult | null> {
  try {
    const raw = await readFile(resultPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<AeResult>
    if (!parsed || typeof parsed.status !== 'string') return null
    return {
      status: parsed.status as AeResult['status'],
      folderPath,
      ...(parsed.aepPath !== undefined && { aepPath: parsed.aepPath }),
      ...(parsed.missingFonts !== undefined && { missingFonts: parsed.missingFonts }),
      ...(parsed.counts !== undefined && { counts: parsed.counts }),
      ...(parsed.durationMs !== undefined && { durationMs: parsed.durationMs }),
      ...(parsed.message !== undefined && { message: parsed.message }),
    }
  } catch {
    return null
  }
}

export async function runInAfterEffects(
  exePath: string,
  folderPath: string,
  scriptPath: string,
  opts: AeRunOptions = {},
): Promise<AeResult> {
  const pollMs = opts.pollMs ?? 500
  const timeoutMs = opts.timeoutMs ?? 180_000
  const spawnAe = opts.spawnAe ?? defaultSpawnAe

  const resultPath = join(folderPath, 'result.json')

  const cancelPath = join(folderPath, 'cancel.flag')
  const { signal } = opts
  const cancelled: AeResult = { status: 'cancelled', folderPath }
  await Promise.all([rm(resultPath, { force: true }), rm(cancelPath, { force: true })])
  if (signal?.aborted) return cancelled

  const scriptFwd = scriptPath.replace(/\\/g, '/').replace(/'/g, "\\'")
  const args = ['-s', `$.evalFile(new File('${scriptFwd}'));`]

  // Spawn exactly once: AE 2027 runs -s both when already open and on cold launch,
  // and spawning a second AfterFX.exe while booting deadlocks with modal dialogs.
  let spawnError: Error | null = null
  try {
    spawnAe(exePath, args, (err) => {
      spawnError = err
    })
  } catch (err) {
    spawnError = err instanceof Error ? err : new Error(String(err))
  }

  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (spawnError) {
      return { status: 'error', folderPath, message: spawnError.message }
    }
    const res = await tryReadResult(resultPath, folderPath)
    if (res) return res

    try {
      await sleep(pollMs, undefined, { signal })
    } catch (err) {
      if (!signal?.aborted) throw err
      try {
        await writeFile(cancelPath, '')
      } catch {
        return { status: 'error', folderPath, message: 'Could not signal cancellation. After Effects may still be building.' }
      }
      return cancelled
    }
  }

  if (spawnError) {
    return { status: 'error', folderPath, message: (spawnError as Error).message }
  }
  const finalCheck = await tryReadResult(resultPath, folderPath)
  return finalCheck ?? { status: 'timeout', folderPath }
}
