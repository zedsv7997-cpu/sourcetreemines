export type LineKind = 'add' | 'del' | 'ctx' | 'note'
/** `old`, `now` là số dòng ở bản cũ và bản mới. Diff xung đột có hai cột dấu và chỉ có số dòng bản mới. */
export interface DiffLine { kind: LineKind; mark: string; text: string; old?: number; now?: number }
export interface Hunk { title: string; context: string; lines: DiffLine[] }
/** `note` nói thay cho nội dung khi không có đoạn nào để hiện. */
export interface Diff { hunks: Hunk[]; note: string }

export function parseDiff(text: string): Diff {
  const head: string[] = []
  const hunks: Hunk[] = []
  let marks = 0, old = 0, now = 0
  for (const line of text.replace(/\n$/, '').split('\n')) {
    const at = /^(@@+) (.+?) @@+(.*)$/.exec(line)
    if (at) {
      marks = at[1].length - 1
      const ranges = at[2].split(' ').map(r => r.slice(1).split(',').map(Number))
      old = ranges[0][0]
      now = ranges.at(-1)![0]
      // Bản mới không còn dòng nào thì nói theo số dòng bản cũ.
      const [start, count = 1] = ranges.at(-1)![1] === 0 ? ranges[0] : ranges.at(-1)!
      hunks.push({ title: count > 1 ? `Dòng ${start}–${start + count - 1}` : `Dòng ${start}`, context: at[3].trim(), lines: [] })
    } else if (!marks || line.startsWith('diff --')) {
      marks = 0
      head.push(line)
    } else if (line.startsWith('\\')) {
      hunks.at(-1)!.lines.push({ kind: 'note', mark: '', text: 'Cuối file không có dấu xuống dòng' })
    } else {
      const mark = line.slice(0, marks)
      const kind = mark.includes('+') ? 'add' : mark.includes('-') ? 'del' : 'ctx'
      hunks.at(-1)!.lines.push({
        kind, mark, text: line.slice(marks),
        ...(marks === 1 && kind !== 'add' && { old: old++ }),
        ...(kind !== 'del' && { now: now++ }),
      })
    }
  }
  return { hunks, note: describe(head) }
}

function describe(head: string[]): string {
  const value = (key: string) => head.find(l => l.startsWith(key))?.slice(key.length)
  if (head.some(l => /^Binary files .* differ$/.test(l))) return 'File nhị phân, không xem được thay đổi.'
  if (value('new file mode')) return 'File mới, chưa có nội dung.'
  if (value('deleted file mode')) return 'File trống đã bị xóa.'
  if (value('old mode')) return `Chỉ đổi quyền của file, từ${value('old mode')} sang${value('new mode')}.`
  if (value('rename from')) return 'Chỉ đổi tên, nội dung giữ nguyên.'
  return 'Không có khác biệt về nội dung.'
}

/** Cột số dòng và dấu +/− đứng trước nội dung; file mới hoặc file bị xóa chỉ cần một cột số. */
export function gutters(hunks: Hunk[]): (line: DiffLine) => string {
  const lines = hunks.flatMap(h => h.lines)
  const width = (key: 'old' | 'now') => lines.reduce((w, l) => Math.max(w, l[key] ? String(l[key]).length : 0), 0)
  const cols = (['old', 'now'] as const).map(key => ({ key, width: width(key) })).filter(c => c.width)
  const marks = lines.find(l => l.mark)?.mark.length ?? 1
  return l => [...cols.map(c => String(l[c.key] ?? '').padStart(c.width)), l.mark.replaceAll('-', '−').padEnd(marks)].join(' ')
}
