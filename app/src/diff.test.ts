import { expect, test } from 'vitest'
import { gutters, parseDiff } from './diff'

const kinds = (text: string) => parseDiff(text).hunks.flatMap(h => h.lines.map(l => l.kind))
const numbers = (text: string) => parseDiff(text).hunks.flatMap(h => h.lines.map(l => [l.old, l.now]))
const HEAD = 'diff --git a/x b/x\nindex 111..222 100644\n--- a/x\n+++ b/x\n'

test('phân loại dòng, ẩn phần đầu của Git', () => {
  const text = HEAD + '@@ -1,3 +1,3 @@\n giữ\n--- dòng SQL\n+++ dòng thêm\n\\ No newline at end of file\n'
  expect(kinds(text)).toEqual(['ctx', 'del', 'add', 'note'])
  expect(parseDiff(text).hunks[0].lines[1]).toEqual({ kind: 'del', mark: '-', text: '-- dòng SQL', old: 2 })
})

test('số dòng và tên từng đoạn', () => {
  const { hunks } = parseDiff(HEAD + '@@ -3,2 +3,3 @@ function f() {\n a\n+b\n c\n@@ -20 +21 @@\n-d\n+e\n')
  expect(hunks.map(h => h.title)).toEqual(['Hunk 1 : Lines 3-5', 'Hunk 2 : Lines 21-21'])
  expect(hunks.flatMap(h => h.lines.map(l => [l.old, l.now]))).toEqual([[3, 3], [undefined, 4], [4, 5], [20, undefined], [undefined, 21]])
})

test('file bị xóa ghi số dòng bản cũ', () => {
  const { hunks } = parseDiff('diff --git a/x b/x\ndeleted file mode 100644\n@@ -1,2 +0,0 @@\n-a\n-b\n')
  expect(hunks[0].title).toBe('Hunk 1 : Lines 1-2')
  expect(hunks[0].lines.map(gutters(hunks))).toEqual(['1 −', '2 −'])
})

test('cột số dòng thẳng hàng', () => {
  const { hunks } = parseDiff(HEAD + '@@ -9,2 +99,2 @@\n a\n-b\n+c\n')
  expect(hunks[0].lines.map(gutters(hunks))).toEqual([' 9  99  ', '10     −', '   100 +'])
})

test('không có đoạn nào thì nói rõ vì sao', () => {
  const note = (text: string) => parseDiff(`diff --git a/x b/x\n${text}`).note
  expect(note('Binary files a/x and b/x differ\n')).toContain('Binary file,')
  // Khi có xung đột thì Git không ghi tên tệp ở dòng này.
  expect(note('diff --cc x\nindex 1,2..0\nBinary files differ\n')).toContain('Binary file,')
  expect(note('new file mode 100644\nindex 000..e69\n')).toBe('New file, still empty.')
  expect(note('old mode 100644\nnew mode 100755\n')).toBe('Only the file mode changed, from 100644 to 100755.')
  expect(note('similarity index 100%\nrename from a\nrename to b\n')).toBe('Only renamed, the content is the same.')
  expect(parseDiff('')).toEqual({ hunks: [], note: 'No difference in content.' })
})

test('code có chữ giống câu của Git không bị nhầm', () => {
  const text = '--- a/x\n+++ b/x\n@@ -0,0 +1,2 @@\n+Binary files a and b differ\n+@@ -1 +1 @@\n'
  expect(kinds(text)).toEqual(['add', 'add'])
  expect(parseDiff(text).note).not.toContain('Binary file,')
})

test('diff xung đột có hai cột dấu', () => {
  const text = 'diff --cc x\n@@@ -1,4 -1,3 +1,6 @@@\n++<<<<<<< HEAD\n +của main\n++=======\n+ của nhánh\n  chung\n -bỏ\n'
  expect(kinds(text)).toEqual(['add', 'add', 'add', 'add', 'ctx', 'del'])
  expect(numbers(text).map(n => n[1])).toEqual([1, 2, 3, 4, 5, undefined])
  expect(parseDiff(text).hunks[0].title).toBe('Hunk 1 : Lines 1-6')
})

test('hai file trong một diff', () => {
  const text = HEAD + '@@ -1 +0,0 @@\n-a\n' + 'diff --git a/y b/y\nnew file mode 100644\n--- /dev/null\n+++ b/y\n@@ -0,0 +1 @@\n+a\n'
  expect(kinds(text)).toEqual(['del', 'add'])
})
