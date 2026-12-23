import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Press, type ReactNode } from 'react'
import type { DiffText } from './api'
import { gutters, parseDiff, type DiffLine, type Hunk, type LineKind } from './diff'
import { t } from './text'
import { errorText } from './ui'
import { cn } from '@/lib/utils'

const STYLE: Record<LineKind, string> = {
  add: 'bg-add-soft before:text-add before:shadow-[inset_3px_0_var(--add)] data-on:bg-add/30', del: 'bg-del-soft before:text-del before:shadow-[inset_3px_0_var(--del)] data-on:bg-del/30',
  ctx: 'bg-background text-muted-foreground', note: 'bg-background text-muted-foreground italic',
}
/** Số dòng nằm trong ::before nên chép code ra không dính số, và mỗi dòng chỉ tốn một phần tử. */
const LINE = 'pr-6 before:sticky before:left-0 before:inline-block before:bg-inherit before:pr-3 before:pl-4.5 before:text-faint before:content-[attr(data-n)]'
/** Dòng chọn được, và dòng đang được chọn. */
const PICK = 'before:cursor-pointer hover:before:bg-foreground/15 data-on:before:bg-primary data-on:before:text-primary-foreground'

const changed = (l: DiffLine) => l.kind === 'add' || l.kind === 'del'

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="grid h-full place-content-center p-6 text-center text-muted-foreground">{children}</p>
)

/** Các dòng của một đoạn. Tách riêng để lúc chọn dòng chỉ vẽ lại đúng đoạn đó. */
const Lines = memo(function Lines({ id, hunk, gutter, picked, onPick }: {
  id: string; hunk: Hunk; gutter: (l: DiffLine) => string; picked: Set<number> | null; onPick: ((id: string, lines: number[]) => void) | null
}) {
  const start = useRef(0)
  /** Bấm một dòng, kéo qua nhiều dòng, hoặc Shift+bấm để lấy từ dòng bấm trước. */
  const press = (e: Press<HTMLDivElement>) => {
    if (e.button !== 0 || !onPick) return
    const box = e.currentTarget
    const at = (y: number) => {
      const { top, height } = box.getBoundingClientRect()
      return Math.floor((y - top) / height * hunk.lines.length)
    }
    if (!e.shiftKey) start.current = at(e.clientY)
    addEventListener('pointerup', up => {
      const [from, to] = [start.current, at(up.clientY)].sort((a, b) => a - b)
      onPick(id, hunk.lines.flatMap((l, i) => i >= from && i <= to && changed(l) ? [i] : []))
    }, { once: true })
  }
  return (
    <div className="font-mono text-[12.5px] leading-5 whitespace-pre select-text [tab-size:4]" onPointerDown={press}>
      {hunk.lines.map((l, i) => (
        <div key={i} data-n={gutter(l)} data-on={picked?.has(i) || undefined} className={cn(LINE, STYLE[l.kind], onPick && changed(l) && PICK)}>{l.text}</div>
      ))}
    </div>
  )
})

/**
 * Đổi `load` là đọc lại; đổi `id` là sang file khác nên cuộn về đầu. `actions` vẽ nút cho từng đoạn, nhận mã đoạn và
 * các dòng đang được chọn trong đoạn đó.
 */
export function DiffView({ id, load, actions }: {
  id: string | null; load: () => Promise<DiffText>; actions?: (id: string, hunk: Hunk, lines: number[]) => ReactNode
}) {
  const [shown, setShown] = useState<{ id: string; diff?: DiffText; error?: string } | null>(null)
  const [picked, setPicked] = useState<{ hunk: string; lines: Set<number> } | null>(null)
  useEffect(() => {
    if (id === null) return
    let current = true
    load().then(diff => { if (current) setShown({ id, diff }) }, e => { if (current) setShown({ id, error: errorText(e) }) })
    return () => { current = false }
  }, [id, load])
  useEffect(() => setPicked(null), [id])
  const diff = shown?.diff
  const parsed = useMemo(() => {
    if (!diff) return
    const d = parseDiff(diff.text)
    return { ...d, gutter: gutters(d.hunks) }
  }, [diff])

  /** Chọn thêm các dòng này; đều đang được chọn rồi thì bỏ chọn. Không có dòng nào thì bỏ chọn hết. */
  const pick = useCallback((hunk: string, lines: number[]) => setPicked(old => {
    const next = new Set(old?.hunk === hunk ? old.lines : [])
    const off = lines.every(i => next.has(i))
    for (const i of lines) if (off) next.delete(i); else next.add(i)
    return lines.length && next.size ? { hunk, lines: next } : null
  }), [])

  if (id === null || !shown) return null
  if (!diff || !parsed) return <p className="p-4 whitespace-pre-wrap text-del select-text">{shown.error}</p>
  if (!parsed.hunks.length) return <Note>{parsed.note}</Note>
  return (
    <div key={shown.id} className="h-full overflow-auto" tabIndex={0} onKeyDown={e => { if (e.key === 'Escape') setPicked(null) }}>
      {/* 100cqw đo theo lớp này chứ không theo khung cuộn, vì khung cuộn tính cả chỗ của thanh cuộn dọc. */}
      <div className="@container">
        <div className="w-max min-w-full pb-4">
          {diff.cut && <p className="sticky left-0 w-[100cqw] bg-warn-soft px-4.5 py-1.5 text-warn">{t.cut}</p>}
          {parsed.hunks.map((h, n) => {
            const hunk = actions && diff.hunks[n]
            const lines = hunk && picked?.hunk === hunk ? picked.lines : null
            return (
              <section key={n} className="pb-2">
                <header className="sticky top-0 left-0 z-10 flex h-9 w-[100cqw] items-center gap-2.5 bg-background pr-2 pl-4.5 text-[12px] text-muted-foreground">
                  <span className="truncate font-medium tabular-nums">{h.title}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-faint">{h.context}</span>
                  {hunk && <span className="flex shrink-0">{actions(hunk, h, [...lines ?? []].sort((a, b) => a - b))}</span>}
                </header>
                <Lines id={hunk ?? ''} hunk={h} gutter={parsed.gutter} picked={lines} onPick={hunk ? pick : null} />
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
