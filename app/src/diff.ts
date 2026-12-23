export type LineKind = 'add' | 'del' | 'hunk' | 'meta' | 'ctx'
export interface DiffLine { kind: LineKind; text: string }

export function diffLines(text: string): DiffLine[] | 'binary' {
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  if (lines.some(l => /^Binary files .* differ$/.test(l))) return 'binary'
  // Trước "@@" đầu tiên là phần đầu file; sau đó "---" là một dòng bị xóa.
  // Diff xung đột mở bằng "@@@" và có hai cột dấu ở đầu mỗi dòng.
  let marks = 0
  return lines.map(text => {
    const hunk = /^(@@+) /.exec(text)
    if (hunk) marks = hunk[1].length - 1
    const mark = text.slice(0, marks)
    const kind: LineKind = hunk ? 'hunk'
      : !marks || text.startsWith('\\') ? 'meta'
      : mark.includes('+') ? 'add'
      : mark.includes('-') ? 'del'
      : 'ctx'
    return { kind, text }
  })
}
