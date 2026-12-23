export type LineKind = 'add' | 'del' | 'hunk' | 'meta' | 'ctx'
export interface DiffLine { kind: LineKind; text: string }

export function diffLines(text: string): DiffLine[] | 'binary' {
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  if (lines.some(l => /^Binary files .* differ$/.test(l))) return 'binary'
  // Trước "@@" đầu tiên là phần đầu file; sau đó "---" là một dòng bị xóa.
  let inHunk = false
  return lines.map(text => {
    if (text.startsWith('@@')) inHunk = true
    const kind: LineKind = text.startsWith('@@') ? 'hunk'
      : !inHunk || text.startsWith('\\') ? 'meta'
      : text.startsWith('+') ? 'add'
      : text.startsWith('-') ? 'del'
      : 'ctx'
    return { kind, text }
  })
}
