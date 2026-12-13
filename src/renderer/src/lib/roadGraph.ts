/**
 * A generic road network: snap line vertices into nodes, then find shortest
 * paths. Coordinates and tolerance share the caller's units (routing uses
 * local metres; the After Effects export will use comp pixels).
 */
export type Pt = [number, number]
export type Distance = (a: Pt, b: Pt) => number

export interface RoadGraph {
  nodes: Pt[]
  adjacency: Map<number, { to: number; cost: number }[]>
  /** Every segment as a pair of node indexes, for snapping points onto roads. */
  segments: [number, number][]
}

export interface GraphHit {
  edgeFrom: number
  edgeTo: number
  point: Pt
  /** 0 at edgeFrom, 1 at edgeTo. */
  t: number
  dist: number
}

class NodeIndex {
  private readonly cells = new Map<string, number[]>()
  constructor(private readonly nodes: Pt[], private readonly tolerance: number) {}

  private key(cx: number, cy: number): string {
    return `${cx},${cy}`
  }

  find(p: Pt): number {
    const size = this.tolerance > 0 ? this.tolerance : 1e-9
    const cx = Math.floor(p[0] / size)
    const cy = Math.floor(p[1] / size)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const index of this.cells.get(this.key(cx + dx, cy + dy)) ?? []) {
          const node = this.nodes[index]
          if (Math.hypot(node[0] - p[0], node[1] - p[1]) <= this.tolerance) return index
        }
      }
    }
    const index = this.nodes.length
    this.nodes.push([p[0], p[1]])
    const key = this.key(cx, cy)
    const cell = this.cells.get(key)
    if (cell) cell.push(index)
    else this.cells.set(key, [index])
    return index
  }
}

export function buildRoadGraph(lines: Pt[][], tolerance: number, distance: Distance): RoadGraph {
  const nodes: Pt[] = []
  const index = new NodeIndex(nodes, tolerance)
  const adjacency = new Map<number, { to: number; cost: number }[]>()
  const segments: [number, number][] = []
  const seen = new Set<string>()
  const link = (a: number, b: number, cost: number) => {
    const list = adjacency.get(a)
    if (list) list.push({ to: b, cost })
    else adjacency.set(a, [{ to: b, cost }])
  }
  for (const line of lines) {
    let previous: number | null = null
    for (const point of line) {
      const current = index.find(point)
      if (previous !== null && previous !== current) {
        const key = previous < current ? `${previous}:${current}` : `${current}:${previous}`
        if (!seen.has(key)) {
          // Tiles repeat roads near their edges; keep each segment once.
          seen.add(key)
          const cost = distance(nodes[previous], nodes[current])
          link(previous, current, cost)
          link(current, previous, cost)
          segments.push([previous, current])
        }
      }
      previous = current
    }
  }
  return { nodes, adjacency, segments }
}

export function nearestOnGraph(graph: RoadGraph, p: Pt, distance: Distance): GraphHit | null {
  let best: GraphHit | null = null
  for (const [from, to] of graph.segments) {
    const a = graph.nodes[from]
    const b = graph.nodes[to]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const lengthSq = dx * dx + dy * dy
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq))
    const point: Pt = [a[0] + t * dx, a[1] + t * dy]
    const dist = distance(p, point)
    if (!best || dist < best.dist) best = { edgeFrom: from, edgeTo: to, point, t, dist }
  }
  return best
}

class MinHeap {
  private readonly items: { node: number; priority: number }[] = []
  get size(): number { return this.items.length }

  push(node: number, priority: number): void {
    const items = this.items
    items.push({ node, priority })
    let i = items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (items[parent].priority <= items[i].priority) break
      ;[items[parent], items[i]] = [items[i], items[parent]]
      i = parent
    }
  }

  pop(): number {
    const items = this.items
    const top = items[0]
    const last = items.pop()!
    if (items.length > 0) {
      items[0] = last
      let i = 0
      for (;;) {
        const left = i * 2 + 1
        const right = left + 1
        let smallest = i
        if (left < items.length && items[left].priority < items[smallest].priority) smallest = left
        if (right < items.length && items[right].priority < items[smallest].priority) smallest = right
        if (smallest === i) break
        ;[items[smallest], items[i]] = [items[i], items[smallest]]
        i = smallest
      }
    }
    return top.node
  }
}

function samePoint(a: Pt, b: Pt): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

/** Shortest path between the road points nearest `from` and `to` (A*). */
export function shortestPath(graph: RoadGraph, from: Pt, to: Pt, distance: Distance): { path: Pt[]; cost: number } | null {
  const start = nearestOnGraph(graph, from, distance)
  const end = nearestOnGraph(graph, to, distance)
  if (!start || !end) return null

  const sameSegment = (start.edgeFrom === end.edgeFrom && start.edgeTo === end.edgeTo) ||
    (start.edgeFrom === end.edgeTo && start.edgeTo === end.edgeFrom)
  if (sameSegment) {
    return { path: samePoint(start.point, end.point) ? [start.point] : [start.point, end.point], cost: distance(start.point, end.point) }
  }

  // Virtual nodes for the snapped start and end, linked to their segment ends.
  const nodes = graph.nodes
  const S = nodes.length
  const E = nodes.length + 1
  const pointOf = (node: number): Pt => (node === S ? start.point : node === E ? end.point : nodes[node])
  const extra = new Map<number, { to: number; cost: number }[]>()
  extra.set(S, [
    { to: start.edgeFrom, cost: distance(start.point, nodes[start.edgeFrom]) },
    { to: start.edgeTo, cost: distance(start.point, nodes[start.edgeTo]) },
  ])
  const intoEnd = new Map<number, number>([
    [end.edgeFrom, distance(nodes[end.edgeFrom], end.point)],
    [end.edgeTo, distance(nodes[end.edgeTo], end.point)],
  ])
  const neighbours = (node: number) => {
    const list = node === S ? extra.get(S)! : graph.adjacency.get(node) ?? []
    const toEnd = intoEnd.get(node)
    return toEnd === undefined ? list : [...list, { to: E, cost: toEnd }]
  }

  const best = new Map<number, number>([[S, 0]])
  const previous = new Map<number, number>()
  const heap = new MinHeap()
  heap.push(S, distance(start.point, end.point))
  const done = new Set<number>()
  while (heap.size > 0) {
    const node = heap.pop()
    if (node === E) break
    if (done.has(node)) continue
    done.add(node)
    const base = best.get(node)!
    for (const { to: next, cost } of neighbours(node)) {
      const total = base + cost
      if (total < (best.get(next) ?? Infinity)) {
        best.set(next, total)
        previous.set(next, node)
        heap.push(next, total + distance(pointOf(next), end.point))
      }
    }
  }
  if (!best.has(E)) return null

  const path: Pt[] = []
  for (let node: number | undefined = E; node !== undefined; node = previous.get(node)) {
    const point = pointOf(node)
    if (path.length === 0 || !samePoint(path[path.length - 1], point)) path.push(point)
  }
  path.reverse()
  return { path, cost: best.get(E)! }
}

/** Merges lines that share endpoints (within tolerance) into longer chains. */
export function joinChains(lines: Pt[][], tolerance: number): Pt[][] {
  const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance
  const unused = lines.filter((line) => line.length >= 2).map((line) => [...line])
  const chains: Pt[][] = []
  while (unused.length > 0) {
    let chain = unused.shift()!
    let grew = true
    while (grew) {
      grew = false
      for (let i = 0; i < unused.length; i++) {
        const line = unused[i]
        const head = chain[0]
        const tail = chain[chain.length - 1]
        if (near(tail, line[0])) chain = [...chain, ...line.slice(1)]
        else if (near(tail, line[line.length - 1])) chain = [...chain, ...line.slice(0, -1).reverse()]
        else if (near(head, line[line.length - 1])) chain = [...line.slice(0, -1), ...chain]
        else if (near(head, line[0])) chain = [...line.slice(1).reverse(), ...chain]
        else continue
        unused.splice(i, 1)
        grew = true
        break
      }
    }
    chains.push(chain)
  }
  return chains
}
