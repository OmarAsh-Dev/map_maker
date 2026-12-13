import { describe, expect, it } from 'vitest'
import { buildRoadGraph, joinChains, nearestOnGraph, shortestPath } from './roadGraph'
import type { Pt } from './roadGraph'

const euclid = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('shortestPath', () => {
  it('routes around a block instead of straight across', () => {
    const g = buildRoadGraph([
      [[0, 0], [10, 0]], [[10, 0], [10, 10]], [[0, 0], [0, 10]], [[0, 10], [10, 10]],
    ], 0.5, euclid)
    const route = shortestPath(g, [0, 0], [10, 10], euclid)!
    expect(route.cost).toBeCloseTo(20)
    expect(route.path[0]).toEqual([0, 0])
    expect(route.path.at(-1)).toEqual([10, 10])
  })

  it('picks the shorter of two ways', () => {
    const g = buildRoadGraph([
      [[0, 0], [5, 5], [10, 0]],
      [[0, 0], [5, -1], [10, 0]],
    ], 0.1, euclid)
    expect(shortestPath(g, [0, 0], [10, 0], euclid)!.path).toEqual([[0, 0], [5, -1], [10, 0]])
  })

  it('joins endpoints within tolerance (tile seams)', () => {
    const g = buildRoadGraph([[[0, 0], [5, 0]], [[5.3, 0.1], [10, 0]]], 0.5, euclid)
    expect(shortestPath(g, [0, 0], [10, 0], euclid)).not.toBeNull()
  })

  it('treats shared interior vertices as intersections', () => {
    const g = buildRoadGraph([[[0, 5], [5, 5], [10, 5]], [[5, 0], [5, 5], [5, 10]]], 0.1, euclid)
    expect(shortestPath(g, [0, 5], [5, 10], euclid)!.cost).toBeCloseTo(10)
  })

  it('returns null when the ends are not connected', () => {
    const g = buildRoadGraph([[[0, 0], [1, 0]], [[5, 5], [6, 5]]], 0.1, euclid)
    expect(shortestPath(g, [0, 0], [6, 5], euclid)).toBeNull()
  })

  it('starts and ends mid-segment at the snapped points', () => {
    const g = buildRoadGraph([[[0, 0], [10, 0]]], 0.1, euclid)
    expect(shortestPath(g, [2, 1], [8, -1], euclid)!.path).toEqual([[2, 0], [8, 0]])
  })

  it('handles both ends on the same segment in reverse', () => {
    const g = buildRoadGraph([[[0, 0], [10, 0]]], 0.1, euclid)
    expect(shortestPath(g, [8, 0], [2, 0], euclid)!.path).toEqual([[8, 0], [2, 0]])
  })
})

describe('nearestOnGraph', () => {
  it('projects onto the nearest segment', () => {
    const g = buildRoadGraph([[[0, 0], [10, 0]], [[0, 10], [10, 10]]], 0.1, euclid)
    const hit = nearestOnGraph(g, [3, 2], euclid)!
    expect(hit.point).toEqual([3, 0])
    expect(hit.dist).toBeCloseTo(2)
  })

  it('returns null for an empty graph', () => {
    expect(nearestOnGraph(buildRoadGraph([], 1, euclid), [0, 0], euclid)).toBeNull()
  })
})

describe('joinChains', () => {
  it('joins lines that share endpoints into chains', () => {
    const chains = joinChains([[[0, 0], [1, 0]], [[1, 0], [2, 0]], [[5, 5], [6, 6]]], 0.01)
    expect(chains).toHaveLength(2)
    expect(chains.find((chain) => chain.length === 3)).toEqual([[0, 0], [1, 0], [2, 0]])
  })

  it('joins reversed lines', () => {
    expect(joinChains([[[0, 0], [1, 0]], [[2, 0], [1, 0]]], 0.01)).toEqual([[[0, 0], [1, 0], [2, 0]]])
  })
})
