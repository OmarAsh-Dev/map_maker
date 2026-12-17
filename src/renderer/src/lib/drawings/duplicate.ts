import { nextDrawingName, type Drawing } from './model'

export function cloneDrawings(drawings: Drawing[], existing: Drawing[], shift: (d: Drawing) => Drawing): Drawing[] {
  const taken = [...existing]
  return drawings.map((drawing) => {
    const copy = {
      ...shift(structuredClone(drawing)),
      id: crypto.randomUUID(),
      named: false,
      name: nextDrawingName(drawing.kind, taken),
    }
    taken.push(copy)
    return copy
  })
}
