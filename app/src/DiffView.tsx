import { useEffect, useState } from 'react'
import type { DiffText } from './api'
import { diffLines, type LineKind } from './diff'
import { errorText } from './ui'

const STYLE: Record<LineKind, string> = {
  add: 'bg-add-soft text-add', del: 'bg-del-soft text-del', hunk: 'bg-panel text-mute', meta: 'text-mute', ctx: '',
}

/** `load` đổi thì tải lại; kết quả của lần tải cũ bị bỏ. */
export function Diff({ load }: { load: (() => Promise<DiffText>) | null }) {
  const [diff, setDiff] = useState<DiffText | string | null>(null)
  useEffect(() => {
    let current = true
    if (!load) setDiff(null)
    else load().then(d => { if (current) setDiff(d) }, e => { if (current) setDiff(errorText(e)) })
    return () => { current = false }
  }, [load])

  const note = (text: string) => <p className="p-4 text-mute">{text}</p>
  if (!load) return note('Chọn một file để xem thay đổi.')
  if (diff === null) return null
  if (typeof diff === 'string') return <p className="p-4 text-del whitespace-pre-wrap select-text">{diff}</p>
  const lines = diffLines(diff.text)
  if (lines === 'binary') return note('File nhị phân, không xem được thay đổi.')
  if (!lines.length) return note('Không có khác biệt về nội dung.')
  return (
    <div className="h-full overflow-auto">
      {diff.cut && <p className="sticky left-0 px-3 py-1.5 bg-warn-soft text-warn">Thay đổi quá dài nên chỉ hiện một phần.</p>}
      <pre className="w-max min-w-full font-mono text-[12px] leading-[1.5] select-text py-1">
        {lines.map((l, i) => <div key={i} className={`px-3 ${STYLE[l.kind]}`}>{l.text || ' '}</div>)}
      </pre>
    </div>
  )
}
