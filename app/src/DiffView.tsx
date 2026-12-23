import { MousePointerClick, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Press, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { DiffText } from './api'
import { gutters, parseDiff, type DiffLine, type Hunk, type LineKind } from './diff'
import { t } from './text'
import { errorText } from './ui'
import { cn } from '@/lib/utils'

const STYLE: Record<LineKind, string> = {
  add: 'bg-add-soft before:text-add before:shadow-[inset_3px_0_var(--add)] data-on:bg-primary-soft',
  del: 'bg-del-soft before:text-del before:shadow-[inset_3px_0_var(--del)] data-on:bg-primary-soft',
  ctx: 'bg-background text-muted-foreground',
  note: 'bg-background text-muted-foreground italic',
}
/** Số dòng nằm trong ::before nên chép code ra không dính số, và mỗi dòng chỉ tốn một phần tử. */
const LINE = 'pr-6 before:sticky before:left-0 before:inline-block before:bg-inherit before:pr-3.5 before:pl-4 before:text-faint before:content-[attr(data-n)]'
/** Dòng chọn được, và dòng đang được chọn. */
const PICK = 'before:cursor-pointer hover:before:bg-foreground/10 data-on:before:bg-primary data-on:before:text-primary-foreground'

const changed = (l: DiffLine) => l.kind === 'add' || l.kind === 'del'

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="grid h-full place-content-center p-6 text-center text-muted-foreground">{children}</p>
)

/** Các dòng của một đoạn. Tách riêng để lúc chọn dòng chỉ vẽ lại đúng đoạn đó. */
const Lines = memo(function Lines({ id, hunk, gutter, picked, onPick }: {
  id: string; hunk: Hunk; gutter: (l: DiffLine) => string; picked: Set<number> | null; onPick: ((id: string, lines: number[]) => void) | null
}) {
  const start = useRef(0)
  /** Bấm một dòng, kéo qua nhiều dòng, hoặc Shift+bấm để lấy từ dòng bấm trước. Kéo ngang bôi đen chữ để chép thì không kích hoạt chọn dòng. */
  const press = (e: Press<HTMLDivElement>) => {
    if (e.button !== 0 || !onPick) return
    const box = e.currentTarget, startX = e.clientX
    const at = (y: number) => {
      const { top, height } = box.getBoundingClientRect()
      return Math.floor((y - top) / height * hunk.lines.length)
    }
    if (!e.shiftKey) start.current = at(e.clientY)
    addEventListener('pointerup', up => {
      if (Math.abs(up.clientX - startX) > 4 && String(getSelection() ?? '').trim()) return
      const [from, to] = [start.current, at(up.clientY)].sort((a, b) => a - b)
      onPick(id, hunk.lines.flatMap((l, i) => i >= from && i <= to && changed(l) ? [i] : []))
    }, { once: true })
  }
  return (
    <div className="font-mono text-[12.5px] leading-5.5 whitespace-pre select-text [tab-size:4]" onPointerDown={press}>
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
    let added = 0, removed = 0
    for (const h of d.hunks) for (const l of h.lines) { if (l.kind === 'add') added++; else if (l.kind === 'del') removed++ }
    return { ...d, gutter: gutters(d.hunks), added, removed }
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
  const canPick = !!actions && diff.hunks.some(Boolean)
  const hasStats = parsed.added > 0 || parsed.removed > 0
  return (
    <div className="flex h-full flex-col">
      {(canPick || hasStats) && (
        <div className={cn('flex h-8.5 shrink-0 items-center gap-2.5 border-b px-4 text-[12px] transition-colors',
          picked ? 'bg-primary-soft text-foreground' : 'bg-surface-2/70 text-faint')}>
          {canPick ? (
            <>
              <MousePointerClick className={cn('size-3.5 shrink-0', picked && 'text-primary')} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{picked ? t.pickedLines(picked.lines.size) : t.lineTip}</span>
              {picked && (
                <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-[12px]" onClick={() => setPicked(null)}>
                  <X className="size-3" aria-hidden />{t.clearPicked}
                </Button>
              )}
            </>
          ) : <span className="flex-1" />}
          {hasStats && (
            <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11.5px] font-semibold tabular-nums">
              {parsed.added > 0 && <span className="rounded bg-add-soft px-1.5 py-0.25 text-add">+{parsed.added}</span>}
              {parsed.removed > 0 && <span className="rounded bg-del-soft px-1.5 py-0.25 text-del">−{parsed.removed}</span>}
            </span>
          )}
        </div>
      )}
      <div key={shown.id} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5" tabIndex={0} onKeyDown={e => { if (e.key === 'Escape') setPicked(null) }}>
        {diff.cut && <p className="rounded-xl border border-warn/25 bg-warn-soft px-3.5 py-2 text-warn">{t.cut}</p>}
        {parsed.hunks.map((h, n) => {
          const hunk = actions && diff.hunks[n]
          const lines = hunk && picked?.hunk === hunk ? picked.lines : null
          return (
            <section key={n} className="overflow-hidden rounded-xl border bg-background shadow-2xs">
              <header className="flex h-9.5 items-center gap-2.5 border-b bg-surface-2/75 pr-2 pl-4 text-[12px] text-muted-foreground">
                <span className="truncate font-semibold text-foreground tabular-nums">{h.title}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-faint">{h.context}</span>
                {hunk && <span className="flex shrink-0 items-center gap-1">{actions(hunk, h, [...lines ?? []].sort((a, b) => a - b))}</span>}
              </header>
              <div className="overflow-x-auto">
                <div className="w-max min-w-full py-1">
                  <Lines id={hunk ?? ''} hunk={h} gutter={parsed.gutter} picked={lines} onPick={hunk ? pick : null} />
                </div>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
