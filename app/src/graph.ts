/** Đường nối từ hàng i xuống hàng i+1, tính theo số cột. */
export interface Edge { from: number; to: number; color: number }
export interface Row { col: number; color: number; edges: Edge[] }

/** Mỗi làn ghi commit mà nó đang chờ; làn trống là null. */
interface Lane { next: string; color: number }

export function layout(commits: { id: string; parents: string[] }[]): Row[] {
  const lanes: (Lane | null)[] = []
  const rows: Row[] = []
  let colors = 0
  const free = () => {
    const i = lanes.indexOf(null)
    return i < 0 ? lanes.length : i
  }

  for (const { id, parents } of commits) {
    let col = lanes.findIndex(l => l?.next === id)
    if (col < 0) {
      col = free()
      lanes[col] = { next: id, color: colors++ }
    }
    const color = lanes[col]!.color
    // Các làn cùng chờ commit này chụm về đây: cạnh của hàng trên đổi đích, làn thừa được trả lại.
    const above = rows.at(-1)
    if (above) for (const e of above.edges) if (lanes[e.to]?.next === id) e.to = col
    lanes.forEach((l, i) => { if (l?.next === id) lanes[i] = null })

    const edges: Edge[] = []
    lanes.forEach((l, i) => { if (l) edges.push({ from: i, to: i, color: l.color }) })
    parents.forEach((next, n) => {
      // Cha thứ nhất luôn giữ làn, để nhánh chính chạy thẳng.
      let to = n === 0 ? col : lanes.findIndex(l => l?.next === next)
      if (to < 0) to = free()
      if (n === 0) lanes[to] = { next, color }
      else lanes[to] ??= { next, color: colors++ }
      edges.push({ from: col, to, color: lanes[to]!.color })
    })
    rows.push({ col, color, edges })
  }
  return rows
}
