import { describe, expect, it } from 'vitest'
import {
  chainSegments,
  clipSegmentsToComp,
  dedupeSegments,
  orientAndNormalizeStretches,
  simplifyPolyline,
  subtractNamedSegments,
  type Pt,
  type Seg,
} from './roadJoin'

describe('clipSegmentsToComp', () => {
  it('clips segments to comp rect + 2 px margin and drops exterior segments', () => {
    const segs = clipSegmentsToComp(
      [
        [[-50, 50], [150, 50]],
        [[-100, -100], [-20, -20]],
      ],
      100,
      100,
      2,
    )
    expect(segs).toHaveLength(1)
    expect(segs[0][0][0]).toBeCloseTo(-2, 4)
    expect(segs[0][0][1]).toBeCloseTo(50, 4)
    expect(segs[0][1][0]).toBeCloseTo(102, 4)
    expect(segs[0][1][1]).toBeCloseTo(50, 4)
  })
})

describe('dedupeSegments', () => {
  it('snaps to 0.25 px grid, collapses forward/reversed duplicates, and drops zero-length segments', () => {
    const input: Seg[] = [
      [[10.02, 20.04], [50.01, 20.02]],
      [[49.98, 20.01], [10.03, 19.99]], // reversed duplicate within 0.25 px
      [[5, 5], [5.05, 5.05]], // collapses to zero length
      [[50, 20], [80, 40]],
    ]
    const deduped = dedupeSegments(input, 0.25)
    expect(deduped).toHaveLength(2)
  })
})

describe('chainSegments', () => {
  it('chains disconnected segments sharing snapped endpoints and prefers straight continuation at crossings', () => {
    // Horizontal road (0,50)->(50,50)->(100,50) crossing vertical road (50,0)->(50,50)->(50,100)
    const segs: Seg[] = [
      [[0, 50], [50, 50]],
      [[50, 50], [100, 50]],
      [[50, 0], [50, 50]],
      [[50, 50], [50, 100]],
      [[200, 200], [200.4, 200.4]], // shorter than 1 px -> dropped
    ]
    const chains = chainSegments(segs, 0.25, 1)
    expect(chains).toHaveLength(2)
    const lengths = chains.map((c) => c.length).sort()
    expect(lengths).toEqual([3, 3])
    // Both chains should go straight through (50,50) rather than turning 90 degrees
    const xs = chains.map((c) => Math.abs(c[0][0] - c[c.length - 1][0])).sort((a, b) => a - b)
    expect(xs).toEqual([0, 100])
  })
})

describe('subtractNamedSegments', () => {
  it('drops segments whose both endpoints lie within 1.5 px of named polylines and keeps side streets', () => {
    const named: Pt[][] = [[[0, 50], [100, 50]]]
    const all: Seg[] = [
      [[10, 50.8], [90, 49.4]], // both endpoints within 1.5 px -> dropped
      [[50, 50], [50, 120]], // side street, far end outside 1.5 px -> kept
      [[20, 80], [80, 80]], // parallel 30 px away -> kept
    ]
    const remaining = subtractNamedSegments(all, named, 1.5)
    expect(remaining).toHaveLength(2)
    expect(remaining[0]).toEqual([[50, 50], [50, 120]])
    expect(remaining[1]).toEqual([[20, 80], [80, 80]])
  })

  it('handles 16K diagonal named highways in O(L) without quadratic bounding-box grid blowup', () => {
    const named: Pt[][] = [[[0, 0], [16000, 16000]]]
    const all: Seg[] = [
      [[4000, 4000.5], [12000, 11999.5]], // lies along diagonal -> dropped
      [[4000, 12000], [12000, 4000]], // perpendicular crossing -> kept
    ]
    const t0 = performance.now()
    const remaining = subtractNamedSegments(all, named, 1.5)
    const elapsed = performance.now() - t0
    expect(remaining).toEqual([[[4000, 12000], [12000, 4000]]])
    expect(elapsed).toBeLessThan(100)
  })
})

describe('simplifyPolyline', () => {
  it('removes collinear/sub-tolerance jitter while preserving corners', () => {
    const poly: Pt[] = [[0, 0], [25, 0.1], [50, -0.1], [100, 0], [100, 100]]
    const simplified = simplifyPolyline(poly, 0.25)
    expect(simplified).toEqual([[0, 0], [100, 0], [100, 100]])
  })
})

describe('orientAndNormalizeStretches', () => {
  it('reverses polylines so each starts nearer origin and normalizes k in [0, 1]', () => {
    const result = orientAndNormalizeStretches(
      [
        {
          name: 'Street A',
          paths: [
            [[100, 0], [0, 0]], // end (0,0) is closer to origin -> reversed
            [[200, 0], [400, 0]], // start (200,0) is closer -> kept
          ],
        },
      ],
      [0, 0],
    )
    expect(result[0].stretches[0].vertices).toEqual([[0, 0], [100, 0]])
    expect(result[0].stretches[0].k).toBeCloseTo(0, 5)
    expect(result[0].stretches[1].vertices).toEqual([[200, 0], [400, 0]])
    expect(result[0].stretches[1].k).toBeCloseTo(1, 5)
  })

  it('avoids NaN when all stretches start right at the origin (maxDist === 0)', () => {
    const result = orientAndNormalizeStretches(
      [{ name: 'Zero', paths: [[[50, 50], [80, 50]]] }],
      [50, 50],
    )
    expect(result[0].stretches[0].k).toBe(0)
    expect(Number.isFinite(result[0].stretches[0].k)).toBe(true)
  })
})
