import type { AeVectorGroup, AeVectorLayer } from '../../../../main/export/aeTypes'

// Keep indexed AE property groups small. Adding a path rebuilds its siblings.
const PATHS_PER_GROUP = 64

export function batchRoadPaths(groups: AeVectorGroup[]): AeVectorGroup[] {
  const size = groups.reduce((n, g) => n + g.stretches.length, 0)
  if (size <= PATHS_PER_GROUP && groups.length <= 8) return groups

  // Paths sharing a Trim Paths operator should start at similar distances from the origin.
  const paths = groups.flatMap((g) => g.stretches.map((s) => ({ ...s, name: g.name })))
  paths.sort((a, b) => a.k - b.k)
  const batches: AeVectorGroup[] = []
  for (let i = 0; i < paths.length; i += PATHS_PER_GROUP) {
    const label = groups.length === 1 ? groups[0].name : 'Roads'
    batches.push({
      name: `${label} ${batches.length + 1}`,
      stretches: paths.slice(i, i + PATHS_PER_GROUP),
    })
  }
  return batches
}

export function roadBuildWarning(vectors: AeVectorLayer[]): string | null {
  const roads = vectors.filter((layer) => layer.stackGroup === 'road')
  let paths = 0
  for (const layer of roads) {
    for (const group of layer.groups) paths += group.stretches.length
  }
  if (paths < 1000 && roads.length < 200) return null
  const advice = roads.length >= 200
    ? 'Choose One layer per road type to reduce the layer count, or uncheck Roads to keep them in the base image.'
    : 'Uncheck Roads to keep them in the base image for a faster build.'
  return `This crop has ${paths.toLocaleString()} road paths across ${roads.length.toLocaleString()} layers. After Effects may take several minutes.\n\n${advice}\n\nContinue with this export?`
}
