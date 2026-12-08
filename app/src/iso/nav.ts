// Grid pathfinding for click-to-move (home and city). A* on a walkability grid, then
// string-pulled so the character walks straight lines between corners, not grid zigzags.

export interface NavGrid {
  find(x0: number, z0: number, x1: number, z1: number): { x: number; z: number }[] | null
  clear(x: number, z: number): boolean
}

export function navGrid(
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  clearAt: (x: number, z: number) => boolean,
  step: number,
): NavGrid {
  const { minX, minZ } = bounds
  const nx = Math.floor((bounds.maxX - minX) / step) + 1
  const nz = Math.floor((bounds.maxZ - minZ) / step) + 1
  // lazily filled: 0 unknown, 1 clear, 2 blocked (the city grid is big, most of it is never asked about)
  const cells = new Uint8Array(nx * nz)
  const ok = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return false
    const k = j * nx + i
    if (!cells[k]) cells[k] = clearAt(minX + i * step, minZ + j * step) ? 1 : 2
    return cells[k] === 1
  }
  const cellOf = (x: number, z: number) => [Math.round((x - minX) / step), Math.round((z - minZ) / step)] as const
  const nearestClear = (x: number, z: number, reach: number) => {
    const [ci, cj] = cellOf(x, z)
    const r = Math.ceil(reach / step)
    let best: [number, number] | null = null
    let bd = Infinity
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        const d = di * di + dj * dj
        if (d < bd && ok(ci + di, cj + dj)) (bd = d), (best = [ci + di, cj + dj])
      }
    return best
  }
  // straight line between two points stays on clear cells
  const sight = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (step * 0.5))
    for (let s = 1; s < n; s++) {
      const [i, j] = cellOf(ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n)
      if (!ok(i, j)) return false
    }
    return true
  }

  return {
    clear: (x, z) => {
      const [i, j] = cellOf(x, z)
      return ok(i, j)
    },
    find(x0, z0, x1, z1) {
      const s = nearestClear(x0, z0, step * 2)
      const g = nearestClear(x1, z1, 2.5)
      if (!s || !g) return null
      const key = (i: number, j: number) => j * nx + i
      const goal = key(g[0], g[1])
      const gScore = new Map<number, number>([[key(s[0], s[1]), 0]])
      const came = new Map<number, number>()
      // tiny binary heap on f-score
      const heap: [number, number][] = [[0, key(s[0], s[1])]]
      const push = (f: number, k: number) => {
        heap.push([f, k])
        let c = heap.length - 1
        while (c > 0) {
          const p = (c - 1) >> 1
          if (heap[p][0] <= heap[c][0]) break
          ;[heap[p], heap[c]] = [heap[c], heap[p]]
          c = p
        }
      }
      const pop = () => {
        const top = heap[0]
        const last = heap.pop()!
        if (heap.length) {
          heap[0] = last
          let c = 0
          for (;;) {
            const l = c * 2 + 1
            const r = l + 1
            let m = c
            if (l < heap.length && heap[l][0] < heap[m][0]) m = l
            if (r < heap.length && heap[r][0] < heap[m][0]) m = r
            if (m === c) break
            ;[heap[m], heap[c]] = [heap[c], heap[m]]
            c = m
          }
        }
        return top
      }
      const h = (i: number, j: number) => Math.hypot(i - g[0], j - g[1])
      const closed = new Set<number>()
      let found = false
      let budget = 60000
      while (heap.length && budget-- > 0) {
        const [, k] = pop()
        if (k === goal) {
          found = true
          break
        }
        if (closed.has(k)) continue
        closed.add(k)
        const i = k % nx
        const j = (k - i) / nx
        for (let di = -1; di <= 1; di++)
          for (let dj = -1; dj <= 1; dj++) {
            if (!di && !dj) continue
            const a = i + di
            const b = j + dj
            if (!ok(a, b)) continue
            if (di && dj && !(ok(i + di, j) && ok(i, j + dj))) continue // no corner cutting
            const nk = key(a, b)
            const t = gScore.get(k)! + (di && dj ? Math.SQRT2 : 1)
            if (t < (gScore.get(nk) ?? Infinity)) {
              gScore.set(nk, t)
              came.set(nk, k)
              push(t + h(a, b), nk)
            }
          }
      }
      if (!found) return null
      const raw: { x: number; z: number }[] = []
      for (let k: number | undefined = goal; k !== undefined; k = came.get(k)) {
        const i = k % nx
        raw.push({ x: minX + i * step, z: minZ + ((k - i) / nx) * step })
      }
      raw.reverse()
      raw[raw.length - 1] = this.clear(x1, z1) ? { x: x1, z: z1 } : raw[raw.length - 1]
      // string pulling: keep only the corners we can't see past
      const out: { x: number; z: number }[] = []
      let from = { x: x0, z: z0 }
      let idx = 0
      while (idx < raw.length - 1) {
        let far = idx + 1
        for (let t = raw.length - 1; t > idx + 1; t--)
          if (sight(from.x, from.z, raw[t].x, raw[t].z)) {
            far = t
            break
          }
        out.push(raw[far])
        from = raw[far]
        idx = far
      }
      if (!out.length) out.push(raw[raw.length - 1])
      return out
    },
  }
}
