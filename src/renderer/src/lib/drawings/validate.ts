const INVALID = 'Invalid drawing data.'

export function fail(): never {
  throw new Error(INVALID)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isColor(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= 64
}

export function checkLngLat(value: unknown): void {
  if (!Array.isArray(value) || value.length !== 2 || !isNum(value[0]) || !isNum(value[1])) fail()
  if (value[1] < -90 || value[1] > 90) fail()
}
