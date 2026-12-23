import { Tag as TagIcon } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { api, type Commit, type CommitFile, type RefLabel, type Stash, type StashOp } from './api'
import { DiffView } from './DiffView'
import { commitColors, edgePath, layout, line, lineName } from './graph'
import { t } from './text'
import { errorText, FilePath, formatDate, Letter, List, Split, stashName } from './ui'

const ROW = 28
const LANE = 16
const MAX_LANES = 16

const isHead = (c: Commit) => c.refs.some(r => r.kind === 'head')

/** Vẽ như bản đồ tàu điện: mỗi màu một nét liền, trạm merge rỗng ruột, trạm đang đứng có vòng ngoài. */
function Graph({ commits, colors, width, rows }: { commits: Commit[]; colors: Map<string, number>; width: number; rows: ReturnType<typeof layout> }) {
  const straight: string[] = [], turns: string[] = [], bridges: string[] = []
  rows.forEach((r, i) => r.edges.forEach(e => {
    const d = edgePath(e, i, LANE, ROW)
    const group = e.from === e.to ? straight : turns
    group[e.color] = (group[e.color] ?? '') + d
    // Cắt ngang tuyến khác thì chừa viền để thấy rõ đường nào đi đâu.
    if (Math.abs(e.from - e.to) > 1) bridges.push(d)
  }))
  const lines = (paths: string[]) => paths.map((d, color) => <path key={color} d={d} stroke={line(color)} />)
  return (
    <svg className="pointer-events-none absolute top-0 left-0 overflow-hidden" width={width} height={rows.length * ROW} aria-hidden
      fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      {lines(straight)}
      <path d={bridges.join('')} stroke="var(--background)" strokeWidth="7" strokeLinecap="butt" />
      {lines(turns)}
      {commits.map((c, i) => {
        const at = { cx: LANE * (rows[i].col + 1), cy: ROW * (i + .5) }
        const color = line(colors.get(c.id) ?? 0)
        if (isHead(c)) return <g key={c.id}><circle {...at} r="7.5" fill="var(--background)" stroke={color} strokeWidth="2" /><circle {...at} r="4" fill={color} /></g>
        return c.parents.length > 1
          ? <circle key={c.id} {...at} r="4" fill="var(--background)" stroke={color} strokeWidth="2.5" />
          : <circle key={c.id} {...at} r="5" fill={color} stroke="var(--background)" strokeWidth="1.5" />
      })}
    </svg>
  )
}

function Ref({ r, color }: { r: RefLabel; color: number }) {
  const style: Record<RefLabel['kind'], string> = {
    head: 'bg-(--c) font-semibold text-on-line', branch: 'bg-(--c)/20 font-medium', remote: 'border border-(--c)/60 text-muted-foreground', tag: 'gap-1 bg-muted text-muted-foreground',
  }
  // Không ở nhánh nào thì Git ghi trơ chữ HEAD.
  const name = r.name === 'HEAD' ? t.headHere : r.name
  return (
    <span className={cn('flex h-5 max-w-56 min-w-10 items-center rounded-full px-2 text-[12px]', style[r.kind])} title={name} style={{ '--c': line(color) } as CSSProperties}>
      {r.kind === 'tag' && <TagIcon className="size-3 shrink-0" />}<span className="truncate">{name}</span>
    </span>
  )
}

/** Commit có nhiều nhãn thì gom phần dư, để không đẩy mất tiêu đề. */
const MAX_REFS = 3

const Row = memo(function Row({ commit: c, selected, pad, names }: { commit: Commit; selected: boolean; pad: number; names: Map<string, number> }) {
  const more = c.refs.slice(MAX_REFS)
  return (
    <div role="option" aria-selected={selected} data-id={c.id} className="row rounded-none pr-4" style={{ height: ROW, paddingLeft: pad }}>
      {c.refs.length > 0 && (
        <span className="flex min-w-0 gap-1.5">
          {c.refs.slice(0, MAX_REFS).map(r => <Ref key={r.kind + r.name} r={r} color={names.get(lineName(r.name, r.kind === 'remote')) ?? 0} />)}
          {more.length > 0 && <span className="h-5 shrink-0 rounded-full bg-muted px-2 text-[12px] leading-5 text-muted-foreground" title={more.map(r => r.name).join('\n')}>+{more.length}</span>}
        </span>
      )}
      <span className={cn('min-w-32! flex-1 truncate', isHead(c) && 'font-semibold')} title={c.subject}>{c.subject}</span>
      <span className="hidden w-32 shrink-0 truncate text-muted-foreground @2xl:block">{c.author}</span>
      <span className="w-31 shrink-0 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">{formatDate(c.date)}</span>
      <span className="hidden w-14 shrink-0 font-mono text-[12px] text-muted-foreground @3xl:block">{c.id.slice(0, 7)}</span>
    </div>
  )
})

/** File và diff của một commit hoặc một stash. */
function Detail({ repo, id, files: read, children }: { repo: string; id: string; files: (repo: string, id: string) => Promise<CommitFile[]>; children: ReactNode }) {
  const [files, setFiles] = useState<{ id: string; list: CommitFile[]; error?: string } | null>(null)
  const [path, setPath] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    read(repo, id).then(list => { if (current) setFiles({ id, list }) }, e => { if (current) setFiles({ id, list: [], error: errorText(e) }) })
    return () => { current = false }
  }, [repo, id, read])

  const list = files?.id === id ? files.list : []
  const file = list.find(f => f.path === path) ?? list[0]
  const load = useCallback(() => api.diffCommit(repo, file!.id, file!.path), [repo, file?.id, file?.path])
  return (
    <Split id="detail" fixed={0} size={400} min={260}>
      <div className="flex h-full flex-col">
        <div className="max-h-[55%] shrink-0 overflow-y-auto border-b px-4 py-3 select-text">{children}</div>
        {files?.id === id && files.error && <p className="p-4 text-del">{files.error}</p>}
        <List className="min-h-0 flex-1 overflow-y-auto p-2" aria-label={t.commitFiles}>
          {list.map(f => (
            <div key={f.path} role="option" className="row" aria-selected={f === file} onClick={() => setPath(f.path)}>
              <FilePath path={f.path} orig={f.orig} /><Letter code={f.status} />
            </div>
          ))}
        </List>
      </div>
      {file ? <DiffView id={`${file.id} ${file.path}`} load={load} /> : null}
    </Split>
  )
}

export function History({ repo, commits, more, names, selected, jump, onSelect, onMore, onMenu }: {
  repo: string; commits: Commit[]; names: Map<string, number>; selected: string | null
  /** Có thể còn commit cũ chưa tải. */
  more: boolean
  /** Đổi giá trị là cuộn tới commit đang chọn. */
  jump: number
  onSelect: (id: string) => void; onMore: () => void; onMenu: (e: MouseEvent, c: Commit) => void
}) {
  const colors = useMemo(() => commitColors(commits, names), [commits, names])
  const rows = useMemo(() => layout(commits, colors), [commits, colors])
  const lanes = useMemo(() => Math.min(MAX_LANES, Math.max(1, ...rows.flatMap(r => [r.col + 1, ...r.edges.map(e => e.to + 1)]))), [rows])
  const width = LANE * (lanes + 1)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' }) }, [jump])

  const commit = commits.find(c => c.id === selected) ?? commits.find(isHead) ?? commits[0]
  if (!commit) return (
    <div className="grid h-full place-content-center gap-1 text-center">
      <p className="text-sm font-semibold">{t.noCommits}</p>
      <p className="text-muted-foreground">{t.noCommitsHelp}</p>
    </div>
  )

  const at = (e: MouseEvent) => (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id
  const open = (e: MouseEvent) => {
    const c = commits.find(c => c.id === at(e))
    if (c) { onSelect(c.id); onMenu(e, c) }
  }
  return (
    <Split id="history" vertical fixed={1} size="50%" min={180}>
      <List ref={list} className="@container h-full overflow-x-hidden overflow-y-auto" aria-label={t.commitList} onContextMenu={open}
        onClick={e => { const id = at(e); if (id) onSelect(id) }}>
        <div className="relative">
          {commits.map(c => <Row key={c.id} commit={c} selected={c === commit} pad={width} names={names} />)}
          <Graph commits={commits} colors={colors} width={width} rows={rows} />
        </div>
        {more && <Button variant="outline" className="sticky left-4 my-3 ml-4" onClick={onMore}>{t.loadMore}</Button>}
      </List>
      <Detail repo={repo} id={commit.id} files={api.commitFiles}>
        <p className="text-sm/snug font-semibold">{commit.subject}</p>
        {commit.body && <p className="mt-2 whitespace-pre-wrap">{commit.body}</p>}
        <p className="mt-2 text-muted-foreground">{commit.author}, {formatDate(commit.date)}</p>
        <p className="font-mono text-[12px] break-all text-muted-foreground">{commit.id}</p>
      </Detail>
    </Split>
  )
}

export function StashView({ repo, stash, onOp }: { repo: string; stash: Stash; onOp: (s: Stash, op: StashOp) => void }) {
  return (
    <Detail repo={repo} id={stash.id} files={api.stashFiles}>
      <p className="text-sm/snug font-semibold">{stashName(stash.message)}</p>
      <p className="mt-2 text-muted-foreground">{t.stashedAt(formatDate(stash.date))}</p>
      <div className="mt-3 flex gap-2">
        <Button title={t.applyTitle} onClick={() => onOp(stash, 'apply')}>{t.apply}</Button>
        <Button variant="outline" title={t.popTitle} onClick={() => onOp(stash, 'pop')}>{t.pop}</Button>
        <Button variant="ghost" className="text-del" onClick={() => onOp(stash, 'drop')}>{t.deleteStash}</Button>
      </div>
    </Detail>
  )
}
