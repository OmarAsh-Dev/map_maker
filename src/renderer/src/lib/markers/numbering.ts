import type { Drawing } from '../drawings/model'

function indexToLetters(n: number): string {
  let num = n
  let out = ''
  while (num > 0) {
    num--
    out = String.fromCharCode(65 + (num % 26)) + out
    num = Math.floor(num / 26)
  }
  return out
}

/**
 * Resolves the displayed stop text for every visible numberedStop pin.
 * The drawings list is newest-first, so automatic stops count from the bottom
 * (first placed = 1 or A). Manual values are kept as-is without skipping numbers.
 */
export function stopTexts(drawings: Drawing[]): Map<string, string> {
  const result = new Map<string, string>()
  let autoIndex = 0
  for (let i = drawings.length - 1; i >= 0; i--) {
    const drawing = drawings[i]
    if (drawing.hidden || drawing.kind !== 'pin') continue
    const marker = drawing.style.marker
    if (!marker || marker.design !== 'numberedStop') continue
    if (marker.number.auto) {
      autoIndex++
      result.set(drawing.id, marker.letters ? indexToLetters(autoIndex) : String(autoIndex))
    } else {
      result.set(drawing.id, marker.number.value)
    }
  }
  return result
}
