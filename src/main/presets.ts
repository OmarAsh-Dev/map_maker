import { mkdir, open, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'

export interface PresetMeta {
  name: string
  mtime: number
}

export interface ImportedPreset {
  name: string
  styleJson: string
}

const EXTENSION = '.json'
const MAX_NAME_LENGTH = 100
const MAX_PRESET_BYTES = 16 * 1024 * 1024
const ILLEGAL_CHARS = /[<>:"|?*\u0000-\u001F]/
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function validatePresetStyle(styleJson: string): void {
  if (typeof styleJson !== 'string' || Buffer.byteLength(styleJson, 'utf8') > MAX_PRESET_BYTES) {
    throw new Error('A style preset must be JSON no larger than 16 MB.')
  }
  let style: unknown
  try {
    style = JSON.parse(styleJson)
  } catch {
    throw new Error('The selected file is not valid JSON.')
  }

  if (!isObject(style) || style.version !== 8 || !isObject(style.sources) || !Array.isArray(style.layers)) {
    throw new Error('Choose a Map Maker style preset with version 8 sources and layers.')
  }
  const layerIds = new Set<string>()
  for (const layer of style.layers) {
    if (!isObject(layer) || typeof layer.id !== 'string' || !layer.id || typeof layer.type !== 'string' || !layer.type) {
      throw new Error('Every preset layer needs an ID and a type.')
    }
    if (layerIds.has(layer.id)) throw new Error(`The preset contains a duplicate layer ID: ${layer.id}`)
    layerIds.add(layer.id)
  }
}

export class PresetStore {
  private readonly dir: string

  constructor(dir: string) {
    this.dir = resolve(dir)
  }

  private safeName(name: string): string {
    const base = basename(String(name).replace(/[/\\]+/g, '/'))
    if (
      base.length === 0 ||
      base === '.' ||
      base === '..' ||
      base.length > MAX_NAME_LENGTH ||
      ILLEGAL_CHARS.test(base) ||
      /[. ]$/.test(base) ||
      WINDOWS_RESERVED.test(base)
    ) {
      throw new Error(`Invalid preset name: ${JSON.stringify(name)}`)
    }
    return base
  }

  private pathFor(name: string): string {
    const file = resolve(this.dir, this.fileName(name))
    if (!file.startsWith(this.dir + sep)) {
      throw new Error(`Invalid preset name: ${JSON.stringify(name)}`)
    }
    return file
  }

  fileName(name: string): string {
    return `${this.safeName(name)}${EXTENSION}`
  }

  async save(name: string, styleJson: string): Promise<void> {
    const file = this.pathFor(name)
    await mkdir(this.dir, { recursive: true })
    await writeFile(file, styleJson, 'utf8')
  }

  async importFile(filePath: string): Promise<ImportedPreset> {
    const info = await stat(filePath)
    if (!info.isFile() || info.size > MAX_PRESET_BYTES) {
      throw new Error('Choose a preset JSON file no larger than 16 MB.')
    }
    return this.importStyle(basename(filePath), await readFile(filePath, 'utf8'))
  }

  async importStyle(fileName: string, raw: string): Promise<ImportedPreset> {
    const styleJson = raw.replace(/^\uFEFF/, '')
    validatePresetStyle(styleJson)
    let baseName = basename(fileName, extname(fileName)).trim()
    try {
      baseName = this.safeName(baseName)
    } catch {
      baseName = 'Imported preset'
    }

    await mkdir(this.dir, { recursive: true })
    for (let copy = 1; ; copy++) {
      const suffix = copy === 1 ? '' : ` (${copy})`
      const name = baseName.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix
      const path = this.pathFor(name)
      const file = await open(path, 'wx').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST') return null
        throw error
      })
      if (!file) continue

      try {
        await file.writeFile(styleJson, 'utf8').finally(() => file.close())
      } catch (error) {
        await unlink(path).catch(() => {})
        throw error
      }
      return { name, styleJson }
    }
  }

  async list(): Promise<PresetMeta[]> {
    let entries: string[]
    try {
      entries = await readdir(this.dir)
    } catch {
      return []
    }
    const metas: PresetMeta[] = []
    for (const entry of entries) {
      if (!entry.endsWith(EXTENSION)) continue
      const name = entry.slice(0, -EXTENSION.length)
      if (!name) continue
      try {
        const info = await stat(join(this.dir, entry))
        if (info.isFile()) {
          metas.push({ name, mtime: info.mtimeMs })
        }
      } catch {
        continue
      }
    }
    return metas.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }

  async load(name: string): Promise<string | null> {
    const file = this.pathFor(name)
    try {
      return await readFile(file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null
      }
      throw err
    }
  }

  async remove(name: string): Promise<void> {
    const file = this.pathFor(name)
    try {
      await unlink(file)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return
      }
      throw err
    }
  }
}
