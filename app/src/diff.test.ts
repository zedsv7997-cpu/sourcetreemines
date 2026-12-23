import { expect, test } from 'vitest'
import { diffLines } from './diff'

const kinds = (text: string) => {
  const r = diffLines(text)
  return r === 'binary' ? r : r.map(l => l.kind)
}

test('phân loại dòng', () => {
  const text = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n giữ\n--- dòng SQL\n+++ dòng thêm\n\\ No newline at end of file\n'
  expect(kinds(text)).toEqual(['meta', 'meta', 'meta', 'hunk', 'ctx', 'del', 'add', 'meta'])
})

test('file nhị phân', () => {
  expect(kinds('diff --git a/x b/x\nBinary files a/x and b/x differ\n')).toBe('binary')
})

test('code có chữ "Binary files" không bị nhầm', () => {
  expect(kinds('--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+Binary files a and b differ\n')).toEqual(['meta', 'meta', 'hunk', 'add'])
})

test('rỗng', () => {
  expect(kinds('')).toEqual([])
})
