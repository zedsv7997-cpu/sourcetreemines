import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { DiffText } from './api'
import { gutters, parseDiff, type LineKind } from './diff'
import { errorText } from './ui'
import { cn } from '@/lib/utils'

const STYLE: Record<LineKind, string> = {
  add: 'bg-add-soft before:text-add', del: 'bg-del-soft before:text-del', ctx: 'bg-background', note: 'bg-background text-muted-foreground italic',
}
/** Số dòng nằm trong ::before nên chép code ra không dính số, và mỗi dòng chỉ tốn một phần tử. */
const LINE = 'pr-6 before:sticky before:left-0 before:inline-block before:bg-inherit before:pr-2.5 before:pl-4 before:text-muted-foreground before:content-[attr(data-n)]'

const Note = ({ children }: { children: ReactNode }) => (
  <p className="grid h-full place-content-center p-6 text-center text-muted-foreground">{children}</p>
)

/** Đổi `load` là đọc lại; đổi `id` là sang file khác nên cuộn về đầu. `actions` nhận mã và tên của từng đoạn. */
export function DiffView({ id, load, actions }: {
  id: string | null; load: () => Promise<DiffText>; actions?: (hunk: string, title: string) => ReactNode
}) {
  const [shown, setShown] = useState<{ id: string; diff?: DiffText; error?: string } | null>(null)
  useEffect(() => {
    if (id === null) return
    let current = true
    load().then(diff => { if (current) setShown({ id, diff }) }, e => { if (current) setShown({ id, error: errorText(e) }) })
    return () => { current = false }
  }, [id, load])
  const diff = shown?.diff
  const parsed = useMemo(() => diff && parseDiff(diff.text), [diff])

  if (id === null) return <Note>Chọn một file để xem thay đổi.</Note>
  if (!shown) return null
  if (!diff || !parsed) return <p className="p-4 whitespace-pre-wrap text-del select-text">{shown.error}</p>
  if (!parsed.hunks.length) return <Note>{parsed.note}</Note>
  const gutter = gutters(parsed.hunks)
  return (
    <div key={shown.id} className="h-full overflow-auto" tabIndex={0}>
      {/* 100cqw đo theo lớp này chứ không theo khung cuộn, vì khung cuộn tính cả chỗ của thanh cuộn dọc. */}
      <div className="@container">
        <div className="w-max min-w-full pb-4">
          {diff.cut && <p className="sticky left-0 w-[100cqw] bg-warn-soft px-4 py-1.5 text-warn">Thay đổi quá dài nên chỉ hiện một phần.</p>}
          {parsed.hunks.map((h, n) => (
            <section key={n}>
              <header className="sticky top-0 left-0 z-10 flex h-8 w-[100cqw] items-center gap-3 border-y bg-sidebar pr-2 pl-4 text-[12px] text-muted-foreground">
                <span className="font-medium whitespace-nowrap tabular-nums">{h.title}</span>
                <span className="min-w-0 flex-1 truncate font-mono">{h.context}</span>
                {diff.hunks[n] && actions?.(diff.hunks[n], h.title)}
              </header>
              <div className="font-mono text-[12.5px] leading-5 whitespace-pre select-text [tab-size:4]">
                {h.lines.map((l, i) => <div key={i} data-n={gutter(l)} className={cn(LINE, STYLE[l.kind])}>{l.text}</div>)}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
