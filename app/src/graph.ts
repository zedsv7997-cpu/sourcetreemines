import type { Commit, RefLabel } from './api'

/** Số màu nhánh, khớp với --line-0…6 trong index.css. Màu 0 dành riêng cho nhánh chính. */
const LINES = 7
const MAIN = /^(main|master)$/

/** Đường nối từ hàng i xuống hàng i+1, tính theo số cột. `out`: rẽ ra từ một commit merge. */
export interface Edge { from: number; to: number; color: number; out?: boolean }
export interface Row { col: number; color: number; edges: Edge[] }

/** Mỗi làn ghi commit mà nó đang chờ; làn trống là null. */
interface Lane { next: string; color: number }

export const line = (color: number) => `var(--line-${color})`

/** "feat" và "origin/feat" là cùng một nhánh. */
export const lineName = (name: string, remote: boolean) => remote ? name.slice(name.indexOf('/') + 1) : name

const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 7)
const next = (color: number) => color % (LINES - 1) + 1
const byHash = (text: string) => next(hash(text) % (LINES - 1))

/** Màu theo tên nhánh; chỉ dùng lại một màu khi đã hết màu trống. */
export function branchColors(names: string[]): Map<string, number> {
  const colors = new Map<string, number>()
  const used = Array<number>(LINES).fill(0)
  for (const name of [...new Set(names)].sort()) {
    let color = MAIN.test(name) ? 0 : byHash(name)
    if (color) while (used[color] > Math.min(...used.slice(1))) color = next(color)
    used[color]++
    colors.set(name, color)
  }
  return colors
}

const rank = (r: RefLabel) => MAIN.test(lineName(r.name, r.kind === 'remote')) ? 0 : ['head', 'branch', 'remote'].indexOf(r.kind) + 1

/** Mỗi commit thuộc một nhánh: từ đầu nhánh đi theo cha thứ nhất tới khi gặp nhánh đã có. */
export function commitColors(commits: Commit[], names: Map<string, number>): Map<string, number> {
  const byId = new Map(commits.map(c => [c.id, c]))
  const colors = new Map<string, number>()
  const walk = (id: string | undefined, color: number) => {
    for (; id && !colors.has(id); id = byId.get(id)?.parents[0]) colors.set(id, color)
  }
  commits.flatMap(c => c.refs.filter(r => r.kind !== 'tag').map(r => ({ id: c.id, r })))
    .sort((a, b) => rank(a.r) - rank(b.r))
    .forEach(({ id, r }) => {
      const name = lineName(r.name, r.kind === 'remote')
      walk(id, names.get(name) ?? byHash(name))
    })
  // Còn lại là nhánh đã xóa: tên nằm trong câu merge, không có thì lấy theo mã commit.
  for (const c of commits) {
    walk(c.id, byHash(c.id))
    const merged = /^Merge (?:remote-tracking )?branch '(?:origin\/)?([^']+)'|^Merge pull request #\d+ from [^/\s]+\/(\S+)/.exec(c.subject)
    const name = merged?.[1] ?? merged?.[2]
    for (const parent of c.parents.slice(1)) {
      const color = name ? names.get(name) ?? byHash(name) : byHash(parent)
      walk(parent, !name && color === colors.get(c.id) ? next(color) : color)
    }
  }
  return colors
}

/** Mọi commit tới được từ `from`, trong phần lịch sử đã tải. */
export function reach(commits: Commit[], from: string | null | undefined): Set<string> {
  const parents = new Map(commits.map(c => [c.id, c.parents]))
  const seen = new Set<string>()
  const todo = from ? [from] : []
  while (todo.length) {
    const id = todo.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    todo.push(...parents.get(id) ?? [])
  }
  return seen
}

export function layout(commits: { id: string; parents: string[] }[], colors: Map<string, number>): Row[] {
  const lanes: (Lane | null)[] = []
  const rows: Row[] = []
  const free = () => {
    const i = lanes.indexOf(null)
    return i < 0 ? lanes.length : i
  }

  for (const { id, parents } of commits) {
    const color = colors.get(id) ?? 0
    let col = lanes.findIndex(l => l?.next === id)
    if (col < 0) col = free()
    // Các làn cùng chờ commit này chụm về đây: cạnh của hàng trên đổi đích, làn thừa được trả lại.
    const above = rows.at(-1)
    if (above) for (const e of above.edges) if (lanes[e.to]?.next === id) e.to = col
    lanes.forEach((l, i) => { if (l?.next === id) lanes[i] = null })

    const edges: Edge[] = []
    lanes.forEach((l, i) => { if (l) edges.push({ from: i, to: i, color: l.color }) })
    // Cha thứ nhất luôn giữ làn, để nhánh chính chạy thẳng.
    if (!parents.length) lanes[col] ??= null
    parents.forEach((next, n) => {
      const its = n === 0 ? color : colors.get(next) ?? 0
      // Khác màu thì đi làn riêng, dù cùng về một commit.
      let to = n === 0 ? col : lanes.findIndex(l => l?.next === next && l.color === its)
      if (to < 0) to = free()
      lanes[to] = { next, color: its }
      edges.push({ from: col, to, color: its, ...(n > 0 && { out: true }) })
    })
    rows.push({ col, color, edges })
  }
  return rows
}

/** Số làn của sơ đồ, ít nhất một. */
export function laneCount(rows: Row[]): number {
  let most = 0
  for (const { col, edges } of rows) {
    most = Math.max(most, col)
    for (const e of edges) most = Math.max(most, e.to)
  }
  return most + 1
}

/** Đường đi ra thì uốn ngay ở chấm, đường nhập vào thì uốn sát chấm; phần còn lại của hàng chạy thẳng. */
export function edgePath(e: Edge, row: number, laneWidth: number, rowHeight: number): string {
  const x = (col: number) => laneWidth * (col + 1)
  const top = rowHeight * (row + .5), bottom = top + rowHeight
  if (e.from === e.to) return `M${x(e.from)} ${top}V${bottom}`
  const bend = rowHeight * .75, start = e.out ? top : bottom - bend, mid = start + bend / 2, end = start + bend
  return `M${x(e.from)} ${top}${e.out ? '' : `V${start}`}C${x(e.from)} ${mid} ${x(e.to)} ${mid} ${x(e.to)} ${end}${e.out ? `V${bottom}` : ''}`
}
