import { describe, expect, it } from 'vitest'
import type { AeVectorGroup, AeVectorLayer } from '../../../../main/export/aeTypes'
import { batchRoadPaths, roadBuildWarning } from './roadBatches'

function streets(count: number): AeVectorGroup[] {
  return Array.from({ length: count }, (_, i) => ({
    name: 'Street ' + i,
    stretches: [{ k: 1 - i / count, vertices: [[i, 0], [i, 1]] }],
  }))
}

function layer(groups: AeVectorGroup[]): AeVectorLayer {
  return { name: 'Minor', stackGroup: 'road', groups, strokes: [], opacity: 1, labelColor: 1 }
}

describe('AE road batching', () => {
  it('keeps all names and coordinates in 64 distance-ordered groups for 4096 paths', () => {
    const original = streets(4096)
    const batches = batchRoadPaths(original)
    expect(batches).toHaveLength(64)
    expect(batches.flatMap(g => g.stretches)).toEqual(
      original.reverse().map(g => ({ ...g.stretches[0], name: g.name })),
    )
  })

  it('bounds unnamed paths in per-street mode and preserves small groups', () => {
    const small = streets(3)
    expect(batchRoadPaths(small)).toEqual(small)
    const unnamed = { name: 'unnamed', stretches: streets(129).flatMap(g => g.stretches) }
    expect(batchRoadPaths([unnamed]).map(g => g.stretches.length)).toEqual([64, 64, 1])
  })

  it('warns before large builds by path count or layer count', () => {
    expect(roadBuildWarning([layer(streets(999))])).toBeNull()
    expect(roadBuildWarning([layer(streets(1000))])).toContain('Uncheck Roads')
    expect(roadBuildWarning(streets(200).map(g => layer([g])))).toContain('One layer per road type')
  })
})
