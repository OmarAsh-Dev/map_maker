import { describe, expect, it } from 'vitest'
import { smoothCurves } from './curves'
import {
  insertOnSegment, insertVertex, setPointCurve, moveVertex, removeVertex, smoothDrawing, toggleCorner, translateDrawing, vertexList,
} from './edit'
import { circleDrawing, curvedTextDrawing, lineDrawing, pinDrawing, polygonDrawing, rectangleDrawing, routeDrawing } from './testFactories'

describe('translateDrawing', () => {
  it('moves points, centers and corners by the same delta', () => {
    expect(translateDrawing(pinDrawing({ at: [1, 2] }), 1, -1)).toMatchObject({ at: [2, 1] })
    expect(translateDrawing(lineDrawing({ points: [[0, 0], [1, 1]] }), 1, 1)).toMatchObject({ points: [[1, 1], [2, 2]] })
    expect(translateDrawing(rectangleDrawing({ corners: [[0, 1], [1, 0]] }), 2, 0)).toMatchObject({ corners: [[2, 1], [3, 0]] })
    expect(translateDrawing(circleDrawing({ center: [5, 5], radiiM: [10, 20] }), -1, 0)).toMatchObject({ center: [4, 5], radiiM: [10, 20] })
  })

  it('translates a route without re-routing', () => {
    const route = routeDrawing({ stops: [[0, 0], [2, 0]], path: [[0, 0], [1, 1], [2, 0]], legs: [{ routed: true }] })
    expect(translateDrawing(route, 1, 0)).toMatchObject({
      stops: [[1, 0], [3, 0]], path: [[1, 0], [2, 1], [3, 0]], legs: [{ routed: true }],
    })
  })
})

describe('vertex edits', () => {
  it('lists the editable vertices per kind', () => {
    expect(vertexList(lineDrawing({ points: [[0, 0], [1, 1]] }))).toEqual([[0, 0], [1, 1]])
    expect(vertexList(routeDrawing({ stops: [[0, 0], [2, 0]], path: [[0, 0], [1, 1], [2, 0]] }))).toEqual([[0, 0], [2, 0]])
    expect(vertexList(pinDrawing())).toEqual([])
  })

  it('moves, inserts and removes vertices', () => {
    const line = lineDrawing({ points: [[0, 0], [2, 0]] })
    expect(moveVertex(line, 1, [3, 3])).toMatchObject({ points: [[0, 0], [3, 3]] })
    expect(insertVertex(line, 0, [1, 1])).toMatchObject({ points: [[0, 0], [1, 1], [2, 0]] })
    const poly = polygonDrawing({ points: [[0, 0], [1, 0], [1, 1], [0, 1]] })
    expect(removeVertex(poly, 0)).toMatchObject({ points: [[1, 0], [1, 1], [0, 1]] })
  })

  it('moves a route stop', () => {
    const route = routeDrawing({ stops: [[0, 0], [2, 0]] })
    expect(moveVertex(route, 1, [3, 0])).toMatchObject({ stops: [[0, 0], [3, 0]] })
  })

  it('will not remove a vertex below the minimum', () => {
    expect(removeVertex(polygonDrawing({ points: [[0, 0], [1, 0], [1, 1]] }), 0)).toBeNull()
    expect(removeVertex(lineDrawing({ points: [[0, 0], [1, 0]] }), 0)).toBeNull()
  })
})

describe('curved text edits', () => {
  it('edits its points like a line', () => {
    const curved = curvedTextDrawing({ points: [[0, 0], [1, 0], [2, 0]] })
    expect(vertexList(curved)).toEqual([[0, 0], [1, 0], [2, 0]])
    expect(moveVertex(curved, 1, [1, 1])).toMatchObject({ points: [[0, 0], [1, 1], [2, 0]] })
    expect(insertVertex(curved, 0, [0.5, 0])).toMatchObject({ points: [[0, 0], [0.5, 0], [1, 0], [2, 0]] })
    expect(removeVertex(curved, 1)).toMatchObject({ points: [[0, 0], [2, 0]] })
    expect(removeVertex(curvedTextDrawing({ points: [[0, 0], [1, 0]] }), 0)).toBeNull()
    expect(translateDrawing(curved, 1, 2)).toMatchObject({ points: [[1, 2], [2, 2], [3, 2]] })
  })
})

describe('curve edits', () => {
  const line = { ...lineDrawing({ points: [[0, 0], [1, 0]] }), curves: [{ in: [-0.1, 0], out: [0.1, 0] }, null] } as ReturnType<typeof lineDrawing>

  it('moves handles with their point and with the drawing', () => {
    expect(translateDrawing(line, 1, 1)).toMatchObject({ curves: [{ in: [0.9, 1], out: [1.1, 1] }, null] })
    expect(moveVertex(line, 0, [0, 1])).toMatchObject({ curves: [{ in: [-0.1, 1], out: [0.1, 1] }, null] })
    expect(removeVertex({ ...line, points: [[0, 0], [1, 0], [2, 0]], curves: [null, null, null] }, 1)).toMatchObject({ curves: [null, null] })
  })

  it('keeps curves aligned when inserting', () => {
    expect(insertVertex(line, 0, [0.5, 0])).toMatchObject({ curves: [line.curves![0], null, null] })
    const split = insertOnSegment(line, 0) as ReturnType<typeof lineDrawing>
    expect(split.points).toHaveLength(3)
    expect(split.curves).toHaveLength(3)
  })

  it('sets and clears one point curve', () => {
    const set = setPointCurve(lineDrawing({ points: [[0, 0], [1, 0]] }), 1, { in: [0.9, 0], out: [1.1, 0] })
    expect(set).toMatchObject({ curves: [null, { in: [0.9, 0], out: [1.1, 0] }] })
    expect(setPointCurve(set, 1, null)).toMatchObject({ curves: [null, null] })
  })
})

describe('smoothing', () => {
  const points: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]

  it('smooths lines and curved text as open paths and areas as closed ones', () => {
    expect(smoothDrawing(lineDrawing({ points }))).toMatchObject({ points, curves: smoothCurves(points, false) })
    expect(smoothDrawing(curvedTextDrawing({ points }))).toMatchObject({ curves: smoothCurves(points, false) })
    expect(smoothDrawing(polygonDrawing({ points }))).toMatchObject({ curves: smoothCurves(points, true) })
  })

  it('leaves routes and other kinds unchanged', () => {
    const route = routeDrawing({ stops: [[0, 0], [2, 0]] })
    expect(smoothDrawing(route)).toBe(route)
    expect(smoothDrawing(route)).not.toHaveProperty('curves')
    const pin = pinDrawing()
    expect(smoothDrawing(pin)).toBe(pin)
  })
})

describe('toggleCorner', () => {
  const points: [number, number][] = [[0, 0], [1, 0], [2, 1]]

  it('turns a corner into a smooth point with the smoothing handles, and back', () => {
    const smooth = toggleCorner(lineDrawing({ points }), 1)
    expect(smooth).toMatchObject({ curves: [null, smoothCurves(points, false)[1], null] })
    expect(toggleCorner(smooth, 1)).toMatchObject({ curves: [null, null, null] })
  })

  it('uses closed-path handles for areas', () => {
    const smooth = toggleCorner(polygonDrawing({ points }), 0)
    expect(smooth).toMatchObject({ curves: [smoothCurves(points, true)[0], null, null] })
  })

  it('leaves routes unchanged', () => {
    const route = routeDrawing({ stops: [[0, 0], [2, 0]] })
    expect(toggleCorner(route, 0)).toBe(route)
  })
})
