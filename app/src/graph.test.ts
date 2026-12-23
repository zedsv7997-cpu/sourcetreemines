import { expect, test } from 'vitest'
import { layout } from './graph'

/** "a:b,c" là commit a có cha b và c. */
const parse = (text: string) => text.split(' ').map(s => {
  const [id, parents] = s.split(':')
  return { id, parents: parents ? parents.split(',') : [] }
})
const cols = (text: string) => layout(parse(text)).map(r => r.col)

/** Đi xuống theo cạnh từ mỗi commit phải tới được từng cha, và không cạnh nào đứt giữa chừng. */
function check(commits: { id: string; parents: string[] }[]) {
  const rows = layout(commits)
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
  expect(layout(parse('c:b b:a a'))[2].edges).toEqual([])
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
  expect(layout(parse('b:a'))[0].edges).toEqual([{ from: 0, to: 0, color: 0 }])
})

test('làn trống được dùng lại', () => {
  expect(cols('m:a,b b:a a:n,c c:n n')).toEqual([0, 1, 0, 1, 0])
})

test('lịch sử ngẫu nhiên: mọi cha đều nối tới được', () => {
  let seed = 7
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 200; round++) {
    const n = 2 + rand(40)
    check(Array.from({ length: n }, (_, i) => {
      const parents = new Set<string>()
      for (let k = rand(4); k > 0 && i < n - 1; k--) parents.add(String(i + 1 + rand(Math.min(8, n - 1 - i))))
      return { id: String(i), parents: [...parents] }
    }))
  }
})

export { check }
