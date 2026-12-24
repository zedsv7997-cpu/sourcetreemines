import { expect, test } from 'vitest'
import type { Commit, RefLabel } from './api'
import { branchColors, commitColors, edgePath, laneCount, layout, reach } from './graph'

/** "a:b,c" là commit a có cha b và c. */
const parse = (text: string) => text.split(' ').map(s => {
  const [id, parents] = s.split(':')
  return { id, parents: parents ? parents.split(',') : [] }
})
const rows = (commits: { id: string; parents: string[] }[]) => layout(commits, new Map())
const cols = (text: string) => rows(parse(text)).map(r => r.col)

/** Đi xuống theo cạnh từ mỗi commit phải tới được từng cha, và không cạnh nào đứt giữa chừng. */
function check(commits: { id: string; parents: string[] }[], colors = new Map<string, number>()) {
  const rows = layout(commits, colors)
  const at = new Map(commits.map((c, i) => [c.id, i]))
  commits.forEach((c, i) => {
    const outgoing = rows[i].edges.filter(e => e.from === rows[i].col)
    if (outgoing.length !== c.parents.length) throw new Error(`${c.id}: ${outgoing.length} cạnh ra, ${c.parents.length} cha`)
    c.parents.forEach((p, n) => {
      let col = outgoing[n].to
      const end = at.get(p) ?? commits.length
      for (let r = i + 1; r < end; r++) {
        if (rows[r].col === col) throw new Error(`${c.id} → ${p} đâm vào ${commits[r].id}`)
        const next = rows[r].edges.find(e => e.from === col)
        if (!next) throw new Error(`${c.id} → ${p} đứt ở ${commits[r].id}`)
        col = next.to
      }
      if (end < commits.length && rows[end].col !== col) throw new Error(`${c.id} → ${p} lệch cột`)
    })
  })
}

test('thẳng hàng', () => {
  expect(cols('c:b b:a a')).toEqual([0, 0, 0])
  expect(rows(parse('c:b b:a a'))[2].edges).toEqual([])
})

test('một nhánh merge', () => {
  expect(cols('m:a,b b:r a:r r')).toEqual([0, 1, 0, 0])
  check(parse('m:a,b b:r a:r r'))
})

test('hai đầu nhánh', () => {
  expect(cols('x:r y:r r')).toEqual([0, 1, 0])
  check(parse('x:r y:r r'))
})

test('merge 3 cha', () => {
  expect(cols('m:a,b,c c:r b:r a:r r')).toEqual([0, 2, 1, 0, 0])
  check(parse('m:a,b,c c:r b:r a:r r'))
})

test('cha nằm ngoài trang vẫn kéo xuống', () => {
  expect(rows(parse('b:a'))[0].edges).toEqual([{ from: 0, to: 0, color: 0 }])
})

test('làn trống được dùng lại', () => {
  expect(cols('m:a,b b:a a:n,c c:n n')).toEqual([0, 1, 0, 1, 0])
})

test('hai gốc không nối với nhau', () => {
  expect(cols('b a')).toEqual([0, 0])
  expect(cols('x:r y r')).toEqual([0, 1, 0])
  check(parse('x:r y r z'))
})

test('lịch sử ngẫu nhiên: mọi cha đều nối tới được', () => {
  let seed = 7
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 200; round++) {
    const n = 2 + rand(40)
    const commits = Array.from({ length: n }, (_, i) => {
      const parents = new Set<string>()
      for (let k = rand(4); k > 0 && i < n - 1; k--) parents.add(String(i + 1 + rand(Math.min(8, n - 1 - i))))
      return { id: String(i), parents: [...parents] }
    })
    check(commits)
    check(commits, new Map(commits.map(c => [c.id, rand(3)])))
  }
})

/** "a:b,c" kèm nhãn và tiêu đề. */
const commit = (text: string, refs: RefLabel[] = [], subject = ''): Commit => ({ ...parse(text)[0], author: '', email: '', date: 0, body: '', refs, subject })
const ref = (name: string, kind: RefLabel['kind'] = 'branch'): RefLabel => ({ name, kind })

test('màu nhánh: main riêng một màu, chưa hết màu thì không trùng', () => {
  const colors = branchColors(['feat/a', 'fix', 'main', 'dev', 'x', 'y', 'z'])
  expect(colors.get('main')).toBe(0)
  expect([...colors.values()].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
  expect(branchColors(['a', 'a'])).toEqual(branchColors(['a']))
  expect(new Set(branchColors([...'abcdefghijklm']).values())).toEqual(new Set([1, 2, 3, 4, 5, 6]))
})

test('commit theo màu nhánh, main không bị nhánh cũ nằm giữa đường cướp màu', () => {
  const names = branchColors(['main', 'feat', 'cũ'])
  const colors = commitColors([
    commit('f2:f1', [ref('feat', 'head')]), commit('f1:m2'), commit('m2:m1', [ref('origin/main', 'remote')]),
    commit('m1:m0', [ref('cũ')]), commit('m0', [ref('v1', 'tag')]),
  ], names)
  expect([...'f2 f1'.split(' ')].map(id => colors.get(id))).toEqual([names.get('feat'), names.get('feat')])
  expect(['m2', 'm1', 'm0'].map(id => colors.get(id))).toEqual([0, 0, 0])
})

test('nhánh đã xóa lấy tên từ câu merge; không rõ tên thì khác màu nhánh nhận', () => {
  const names = branchColors(['main', 'feat'])
  const subjects = ["Merge branch 'feat'", 'Merge pull request #3 from ai-do/feat', "Merge remote-tracking branch 'origin/feat' into main"]
  for (const subject of subjects) {
    const colors = commitColors([commit('m:a,b', [ref('main', 'head')], subject), commit('b:r'), commit('a:r'), commit('r')], names)
    expect(colors.get('b')).toBe(names.get('feat'))
    expect(colors.get('r')).toBe(0)
  }
  for (const id of 'bcdefghijk') {
    const colors = commitColors([commit(`m:a,${id}`, [ref('x', 'head')], 'gộp'), commit(`${id}:a`), commit('a')], branchColors(['x']))
    expect(colors.get(id)).not.toBe(colors.get('m'))
  }
})

test('cạnh merge mang màu nhánh được gộp, cạnh nhập về mang màu nhánh con', () => {
  const colors = new Map([['m', 0], ['b', 3], ['a', 0], ['r', 0]])
  const [m, b] = layout(parse('m:a,b b:r a:r r'), colors)
  expect(m.edges.find(e => e.out)).toEqual({ from: 0, to: 1, color: 3, out: true })
  expect(b.edges.find(e => e.from === 1)?.color).toBe(3)
})

test('đường merge khác màu không nhập vào làn của nhánh khác', () => {
  // x (màu 2) và lần merge m (màu 1) cùng nối về r của main (màu 0).
  const [x, m] = layout(parse('x:r m:a,r a:r r'), new Map([['x', 2], ['m', 1], ['a', 1], ['r', 0]]))
  expect(x.edges).toEqual([{ from: 0, to: 0, color: 2 }])
  expect(m.edges.find(e => e.out)).toEqual({ from: 1, to: 2, color: 0, out: true })
})

test('đường rẽ uốn cong: ra thì rẽ ngay ở chấm, nhập vào thì rẽ sát chấm', () => {
  expect(edgePath({ from: 0, to: 0, color: 0 }, 0, 16, 28)).toBe('M16 14V42')
  expect(edgePath({ from: 0, to: 1, color: 0, out: true }, 0, 16, 28)).toBe('M16 14C16 24.5 32 24.5 32 35V42')
  expect(edgePath({ from: 1, to: 0, color: 0 }, 0, 16, 28)).toBe('M32 14V21C32 31.5 16 31.5 16 42')
  expect(edgePath({ from: 4, to: 0, color: 0 }, 1, 16, 28)).toBe('M80 42V49C80 59.5 16 59.5 16 70')
})

test('commit tới được qua mọi cha', () => {
  const commits = ['m:a,b', 'x:a', 'b:r', 'a:r', 'r'].map(t => commit(t))
  expect([...reach(commits, 'm')].sort()).toEqual(['a', 'b', 'm', 'r'])
  expect(reach(commits, null).size).toBe(0)
})

/** Kho lớn có hàng trăm nghìn cạnh: đưa hết vào Math.max(...) thì tràn ngăn xếp và trắng cả app. */
test('đếm số làn của lịch sử rất dài', () => {
  expect(laneCount([])).toBe(1)
  expect(laneCount(rows(parse('m:a,b b:r a:r r')))).toBe(2)
  const edges = Array.from({ length: 5 }, (_, i) => ({ from: i, to: i, color: 0 }))
  expect(laneCount(Array.from({ length: 200_000 }, () => ({ col: 0, color: 0, edges })))).toBe(5)
})
