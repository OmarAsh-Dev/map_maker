import { describe, expect, it } from 'vitest'
import { insertVertex, moveVertex, removeVertex, translateDrawing, vertexList } from './edit'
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
