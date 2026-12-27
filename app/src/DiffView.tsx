import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Press, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { DiffText } from './api'
import { gutters, parseDiff, type DiffLine, type Hunk, type LineKind } from './diff'
import { t } from './text'
import { errorText, plain, useSettled } from './ui'
import { cn } from '@/lib/utils'

const STYLE: Record<LineKind, string> = {
  add: 'bg-add-soft before:text-add before:shadow-[inset_3px_0_var(--add)] data-on:bg-primary-soft',
  del: 'bg-del-soft before:text-del before:shadow-[inset_3px_0_var(--del)] data-on:bg-primary-soft',
  ctx: 'bg-background text-muted-foreground',
  note: 'bg-background text-muted-foreground italic',
}
/** Số dòng nằm trong ::before nên chép code ra không dính số, và mỗi dòng chỉ tốn một phần tử. */
const LINE = 'pr-6 before:sticky before:left-0 before:inline-block before:bg-inherit before:mr-2 before:border-r before:border-border before:pr-2 before:pl-2.5 before:text-faint before:content-[attr(data-n)]'
/** Dòng chọn được, và dòng đang được chọn. */
const PICK = 'before:cursor-pointer hover:before:bg-foreground/10 data-on:before:bg-primary data-on:before:text-primary-foreground'

const changed = (l: DiffLine) => l.kind === 'add' || l.kind === 'del'

export const Note = ({ children }: { children: ReactNode }) => (
  <p className="grid h-full place-content-center p-6 text-center text-muted-foreground">{children}</p>
)

/** Đọc một bản của tệp để hiện ảnh. `names`: tên hai bản, khi không phải bản cũ và bản mới. */
export interface Sides { path: string; names?: [string, string]; load: (old: boolean) => Promise<ArrayBuffer> }

const IMAGE = /\.(a?png|jpe?g|jfif|gif|webp|bmp|ico|avif|svg)$/i
const SVG = /\.svg$/i
/** Đầu của phần chữ mà Git LFS để trong commit thay cho tệp thật. */
const POINTER = 'version https://git-lfs.github.com/spec/v1'

/** Nền kẻ ô để thấy phần trong suốt. */
const CHECKER = 'bg-[conic-gradient(var(--muted)_25%,var(--background)_0_50%,var(--muted)_0_75%,var(--background)_0)] bg-size-[16px_16px]'

interface Side { name: string; url: string; bytes: number; away: boolean }

function Picture({ name, url, bytes, away }: Side) {
  const [look, setLook] = useState<{ size?: string; bad?: boolean }>({})
  const kb = new Intl.NumberFormat('en', { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1 }).format(bytes / 1024)
  return (
    <figure className="flex min-w-0 flex-1 flex-col not-first:border-l">
      <figcaption className="flex h-7.5 shrink-0 items-center gap-3 border-b bg-surface-2 px-2.5"><b className="font-semibold">{name}</b><span className="truncate text-muted-foreground tabular-nums">{look.size ? `${look.size}, ${kb}` : !away && kb}</span></figcaption>
      <div className="min-h-0 flex-1 p-2.5">
        {look.bad && <Note>{away ? t.awayImage : t.badImage}</Note>}
        <div className={cn('relative h-full', CHECKER)} hidden={look.bad}>
          <img src={url} alt={name} className="absolute inset-0 m-auto max-h-full max-w-full" onError={() => setLook({ bad: true })}
            onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) => setLook({ size: `${w} x ${h}` })} />
        </div>
      </div>
    </figure>
  )
}

/** Hai bản của một ảnh, cạnh nhau như Sourcetree. */
function Images({ sides: { path, names = [t.before, t.after], load } }: { sides: Sides }) {
  const [shown, setShown] = useState<{ list: Side[]; error?: string } | null>(null)
  useEffect(() => {
    let current = true
    Promise.all([load(true), load(false)]).then(both => {
      // Trình duyệt tự nhận ra các loại ảnh khác, riêng SVG thì phải nói.
      const url = (data: ArrayBuffer) => URL.createObjectURL(new Blob([data], { type: SVG.test(path) ? 'image/svg+xml' : '' }))
      const away = (data: ArrayBuffer) => new TextDecoder().decode(data.slice(0, POINTER.length)) === POINTER
      if (current) setShown({ list: both.flatMap((data, i) => data.byteLength ? [{ name: names[i], url: url(data), bytes: data.byteLength, away: away(data) }] : []) })
    }, e => { if (current) setShown({ list: [], error: errorText(e) }) })
    return () => { current = false }
  }, [load])
  useEffect(() => () => shown?.list.forEach(p => URL.revokeObjectURL(p.url)), [shown])
  if (!shown) return null
  if (!shown.list.length) return <Note>{shown.error ?? t.binary}</Note>
  return <div className="flex h-full">{shown.list.map(p => <Picture key={p.name} {...p} />)}</div>
}

/** Trình duyệt chỉ xếp chỗ và vẽ những khối gần chỗ đang xem, khối khác thì tin cỡ ghi sẵn. Không bỏ hẳn chúng, để vẫn bôi đen và chép được cả đoạn. */
const BLOCK = 50
const LINE_HEIGHT = 16
const HEADER = 30
/** Phần quanh chữ của mỗi dòng: lề, vạch ngăn. */
const AROUND = 51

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
  // Khối chưa vẽ vẫn phải giữ chỗ cho dòng dài nhất, không thì thanh cuộn ngang đổi cỡ trong lúc cuộn dọc.
  const width = useMemo(() => hunk.lines.reduce((w, l) => Math.max(w, gutter(l).length + l.text.length + 3 * (l.text.split('\t').length - 1)), 0), [hunk, gutter])
  const blocks = Array.from({ length: Math.ceil(hunk.lines.length / BLOCK) }, (_, n) => hunk.lines.slice(n * BLOCK, (n + 1) * BLOCK))
  return (
    <div className="font-mono text-[12px] leading-4 whitespace-pre select-text [tab-size:4]" onPointerDown={press}>
      {blocks.map((lines, n) => (
        <div key={n} className="[content-visibility:auto]" style={{ containIntrinsicSize: `calc(${width}ch + ${AROUND}px) ${lines.length * LINE_HEIGHT}px` }}>
          {lines.map((l, i) => (
            <div key={i} data-n={gutter(l)} data-on={picked?.has(n * BLOCK + i) || undefined} className={cn(LINE, STYLE[l.kind], onPick && changed(l) && PICK)}>{plain(l.text)}</div>
          ))}
        </div>
      ))}
    </div>
  )
})

/**
 * Đổi `load` là đọc lại; đổi `id` là sang file khác nên cuộn về đầu. `actions` vẽ nút cho từng đoạn, nhận mã đoạn và
 * các dòng đang được chọn trong đoạn đó. Tệp là ảnh thì đọc thêm `sides`.
 */
export function DiffView({ id, load, sides, actions }: {
  id: string | null; load: () => Promise<DiffText>; sides: Sides; actions?: (id: string, hunk: Hunk, lines: number[]) => ReactNode
}) {
  const [shown, setShown] = useState<{ id: string; sides: Sides; diff?: DiffText; error?: string } | null>(null)
  const [picked, setPicked] = useState<{ hunk: string; lines: Set<number> } | null>(null)
  const settled = useSettled()
  useEffect(() => {
    if (id === null) return
    let current = true
    const stop = settled(() => {
      load().then(diff => { if (current) setShown({ id, sides, diff }) }, e => { if (current) setShown({ id, sides, error: errorText(e) }) })
    })
    return () => { current = false; stop() }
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
  if (IMAGE.test(shown.sides.path) && (parsed.note === t.binary || diff.text.includes(POINTER))) return <Images key={shown.id} sides={shown.sides} />
  if (!parsed.hunks.length) return <Note>{parsed.note}</Note>
  return (
    <div key={shown.id} className="h-full overflow-y-auto" tabIndex={0} onKeyDown={e => { if (e.key === 'Escape') setPicked(null) }}>
      {SVG.test(shown.sides.path) && <div className="h-72 border-b"><Images sides={shown.sides} /></div>}
      {diff.cut && <p className="border-b bg-warn-soft px-2.5 py-1.5 text-warn">{t.cut}</p>}
      {parsed.hunks.map((h, n) => {
        const hunk = actions && diff.hunks[n]
        const lines = hunk && picked?.hunk === hunk ? picked.lines : null
        return (
          <section key={n} className="border-b [content-visibility:auto]" style={{ containIntrinsicSize: `auto ${HEADER + h.lines.length * LINE_HEIGHT}px` }}>
            <header className="flex h-7.5 items-center gap-2.5 border-b bg-surface-2 pr-1.5 pl-2.5 text-muted-foreground">
              <span className="min-w-0 flex-1 truncate tabular-nums">{h.title}</span>
              {hunk && <span className="flex shrink-0 items-center gap-1.5">
                {lines && <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>{t.clearPicked}</Button>}
                {actions(hunk, h, [...lines ?? []].sort((a, b) => a - b))}
              </span>}
            </header>
            <div className="overflow-x-auto">
              <div className="w-max min-w-full">
                <Lines id={hunk ?? ''} hunk={h} gutter={parsed.gutter} picked={lines} onPick={hunk ? pick : null} />
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}
