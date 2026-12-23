import { Check, Cloud, Copy, Ellipsis, GitCommitHorizontal, Search, Tag as TagIcon, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { api, type Commit, type CommitFile, type RefLabel, type Stash, type StashOp } from './api'
import { DiffView } from './DiffView'
import { commitColors, edgePath, layout, line, lineName } from './graph'
import { t } from './text'
import { errorText, FilePath, formatDate, formatWhen, Kind, List, Split, stashName } from './ui'

const ROW = 32
const LANE = 15
const MAX_LANES = 16

const isHead = (c: Commit) => c.refs.some(r => r.kind === 'head')

/** Mỗi nhánh một màu, một nét liền. Commit merge là chấm rỗng, commit đang đứng có vòng ngoài. */
function Graph({ commits, colors, width, rows }: { commits: Commit[]; colors: Map<string, number>; width: number; rows: ReturnType<typeof layout> }) {
  const straight: string[] = [], turns: string[] = [], bridges: string[] = []
  rows.forEach((r, i) => r.edges.forEach(e => {
    const d = edgePath(e, i, LANE, ROW)
    const group = e.from === e.to ? straight : turns
    group[e.color] = (group[e.color] ?? '') + d
    // Cắt ngang nhánh khác thì chừa viền để thấy rõ đường nào đi đâu.
    if (Math.abs(e.from - e.to) > 1) bridges.push(d)
  }))
  const lines = (paths: string[]) => paths.map((d, color) => <path key={color} d={d} stroke={line(color)} />)
  return (
    <svg className="pointer-events-none absolute top-0 left-2 overflow-hidden" width={width} height={rows.length * ROW} aria-hidden
      fill="none" strokeWidth="2.1" strokeLinecap="round">
      {lines(straight)}
      <path d={bridges.join('')} stroke="var(--background)" strokeWidth="6" strokeLinecap="butt" />
      {lines(turns)}
      {commits.map((c, i) => {
        const at = { cx: LANE * (rows[i].col + 1), cy: ROW * (i + .5) }
        const color = line(colors.get(c.id) ?? 0)
        if (isHead(c)) return <g key={c.id}><circle {...at} r="6" fill="var(--background)" stroke={color} /><circle {...at} r="2.75" fill={color} /></g>
        return c.parents.length > 1 ? <circle key={c.id} {...at} r="3.75" fill="var(--background)" stroke={color} /> : <circle key={c.id} {...at} r="4" fill={color} />
      })}
    </svg>
  )
}

/** Nhánh trên máy chủ nằm cùng chỗ với nhánh cùng tên trên máy thì chung một nhãn với nhánh đó, có thêm hình đám mây. */
function labels(refs: RefLabel[]): { ref: RefLabel; remotes: string[] }[] {
  const all = refs.map(ref => ({
    ref, remotes: ref.kind === 'head' || ref.kind === 'branch' ? refs.filter(r => r.kind === 'remote' && lineName(r.name, true) === ref.name).map(r => r.name) : [],
  }))
  const joined = all.flatMap(l => l.remotes)
  return all.filter(({ ref }) => ref.kind !== 'remote' || !joined.includes(ref.name))
}

function Ref({ r, remotes, color }: { r: RefLabel; remotes: string[]; color: number }) {
  const outline = 'border-(--c)/35 bg-(--c)/10 text-(--c)'
  const style: Record<RefLabel['kind'], string> = { head: 'border-transparent bg-(--c) font-semibold text-on-line shadow-2xs', branch: outline, remote: outline, tag: 'border-border bg-surface-2 text-muted-foreground' }
  // Không ở nhánh nào thì Git ghi trơ chữ HEAD.
  const name = r.name === 'HEAD' ? t.headHere : r.name
  return (
    // Thiếu chỗ thì chỉ tên dài mới bị rút gọn; "main" hay "v1.0" mà rút nữa thì không đọc được.
    <span className={cn('flex h-5 max-w-44 items-center gap-1 rounded-md border px-1.75 text-[11.5px] font-medium', name.length > 10 ? 'min-w-16' : 'shrink-0', style[r.kind])}
      title={[name, ...remotes].join('\n')} style={{ '--c': line(color) } as CSSProperties}>
      {r.kind === 'tag' && <TagIcon className="size-2.75 shrink-0" />}<span className="truncate">{name}</span>{remotes.length > 0 && <Cloud className="size-3.25 shrink-0" />}
    </span>
  )
}

/** Commit có nhiều nhãn thì gom phần dư, để không đẩy mất tiêu đề. */
const MAX_REFS = 2

const Row = memo(function Row({ commit: c, selected, pad, names, onMenu }: {
  commit: Commit; selected: boolean; pad: number; names: Map<string, number>; onMenu: (e: MouseEvent, c: Commit) => void
}) {
  const refs = labels(c.refs), more = refs.slice(MAX_REFS)
  return (
    <div role="option" aria-selected={selected} data-id={c.id} className="row group relative border-b border-border/35" style={{ height: ROW, paddingLeft: pad }}>
      <span className="flex min-w-0 flex-1 items-center gap-1.75">
        {refs.length > 0 && (
          <span className="flex shrink-0 gap-1">
            {refs.slice(0, MAX_REFS).map(({ ref: r, remotes }) => <Ref key={r.kind + r.name} r={r} remotes={remotes} color={names.get(lineName(r.name, r.kind === 'remote')) ?? 0} />)}
            {more.length > 0 && <span className="h-5 shrink-0 rounded-md bg-muted px-1.25 text-[11px] leading-5 text-faint" title={more.flatMap(l => [l.ref.name, ...l.remotes]).join('\n')}>+{more.length}</span>}
          </span>
        )}
        <span className={cn('min-w-16 flex-1 truncate', isHead(c) && 'font-semibold')} title={c.subject}>{c.subject}</span>
      </span>
      <span className="hidden w-36 shrink-0 truncate pl-2 text-[12px] text-muted-foreground @xl:block">{c.author}</span>
      <span className="hidden w-24 shrink-0 text-right text-[12px] whitespace-nowrap text-faint tabular-nums @md:block" title={formatDate(c.date)}>{formatWhen(c.date)}</span>
      <span className="hidden w-16 shrink-0 text-right font-mono text-[12px] text-faint @2xl:block">{c.id.slice(0, 7)}</span>
      <Button variant="outline" size="icon-sm" className="absolute right-2 opacity-0 shadow-xs transition-opacity group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0"
        aria-label={t.actionsFor(c.subject)} title={t.actions} onClick={e => onMenu(e, c)}><Ellipsis /></Button>
    </div>
  )
})

/** Khung chi tiết chia Trái (thông tin + danh sách tệp) | Phải (Diff) chuẩn Sourcetree. */
function Detail({ repo, id, files: read, children }: {
  repo: string; id: string; files: (repo: string, id: string) => Promise<CommitFile[]>; children: ReactNode
}) {
  const [files, setFiles] = useState<{ list: CommitFile[]; error?: string }>({ list: [] })
  const [path, setPath] = useState<string | null>(null)
  useEffect(() => {
    // Thường đọc xong ngay, nên giữ danh sách cũ tới lúc đó để phần bên dưới không nhảy lên xuống; lâu quá mới bỏ.
    const slow = setTimeout(() => setFiles({ list: [] }), 200)
    let current = true
    const show = (f: typeof files) => { if (current) { clearTimeout(slow); setFiles(f) } }
    read(repo, id).then(list => show({ list }), e => show({ list: [], error: errorText(e) }))
    return () => { current = false; clearTimeout(slow) }
  }, [repo, id, read])

  const { list, error } = files
  const file = list.find(f => f.path === path) ?? list[0]
  const load = useCallback(() => api.diffCommit(repo, file!), [repo, file?.id, file?.path])
  const left = (
    <div className="flex h-full flex-col bg-background">
      <div className="max-h-[48%] shrink-0 overflow-y-auto border-b bg-surface-2/70 px-4 py-3 select-text">{children}</div>
      {error && <p className="px-4 py-3 text-del">{error}</p>}
      {list.length > 0 && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-8 shrink-0 items-center gap-1.5 border-b bg-surface-2/40 px-4 text-[11px] font-semibold tracking-wider text-faint uppercase">
            <span>{t.commitFiles}</span>
            <span className="rounded-full bg-muted px-1.75 py-0.25 text-[11px] font-semibold text-foreground tabular-nums">{list.length}</span>
          </div>
          <List className="min-h-0 flex-1 overflow-y-auto py-1" aria-label={t.commitFiles}>
            {list.map(f => (
              <div key={f.path} role="option" className="row h-7.5 px-4" aria-selected={f === file} onClick={() => setPath(f.path)}>
                <FilePath path={f.path} orig={f.orig} /><Kind code={f.status} />
              </div>
            ))}
          </List>
        </div>
      )}
    </div>
  )
  const diff = file ? <div className="h-full bg-surface-2/35"><DiffView id={`${file.id} ${file.path}`} load={load} /></div> : null
  return <Split id="detail" fixed={0} size={370} min={260} rest={300}>{left}{diff}</Split>
}

/** Màn hình Lịch sử chuẩn Sourcetree: trên là bảng sơ đồ 5 cột hết chiều ngang, dưới chia Thông tin+Tệp | Diff. */
export function History({ repo, commits, more, names, selected, jump, onSelect, onMore, onMenu }: {
  repo: string; commits: Commit[]; names: Map<string, number>; selected: string | null
  /** Có thể còn commit cũ chưa tải. */
  more: boolean
  /** Đổi giá trị là cuộn tới commit đang chọn. */
  jump: number
  onSelect: (id: string) => void; onMore: () => void; onMenu: (e: MouseEvent, c: Commit) => void
}) {
  const [copied, setCopied] = useState(false)
  const [query, setQuery] = useState('')
  const colors = useMemo(() => commitColors(commits, names), [commits, names])
  const rows = useMemo(() => layout(commits, colors), [commits, colors])
  const lanes = useMemo(() => Math.min(MAX_LANES, Math.max(1, ...rows.flatMap(r => [r.col + 1, ...r.edges.map(e => e.to + 1)]))), [rows])
  const width = Math.max(64, LANE * (lanes + 1))
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' }) }, [jump])
  useEffect(() => setCopied(false), [selected])

  const trimmed = query.trim().toLowerCase()
  const shown = useMemo(
    () => trimmed ? commits.filter(c => c.subject.toLowerCase().includes(trimmed) || c.author.toLowerCase().includes(trimmed) || c.id.toLowerCase().startsWith(trimmed)) : commits,
    [commits, trimmed],
  )

  const commit = shown.find(c => c.id === selected) ?? commits.find(c => c.id === selected) ?? shown.find(isHead) ?? shown[0] ?? commits[0]
  if (!commit) return (
    <div className="grid h-full place-content-center place-items-center gap-2.5 bg-surface-2/30 p-6 text-center">
      <span className="grid size-12 place-items-center rounded-2xl border bg-background text-primary shadow-2xs" aria-hidden><GitCommitHorizontal className="size-5.5" /></span>
      <p className="text-sm font-semibold">{t.noCommits}</p>
      <p className="max-w-72 text-muted-foreground">{t.noCommitsHelp}</p>
    </div>
  )

  const at = (e: MouseEvent) => (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id
  const openMenuFor = useCallback((e: MouseEvent, c: Commit) => {
    onSelect(c.id)
    onMenu(e, c)
  }, [onSelect, onMenu])
  const open = (e: MouseEvent) => {
    const c = commits.find(c => c.id === at(e))
    if (c) openMenuFor(e, c)
  }
  const copyId = () => {
    navigator.clipboard?.writeText(commit.id).then(() => {
      setCopied(true)
      toast.success(t.copiedId)
      setTimeout(() => setCopied(false), 1500)
    }, () => {})
  }
  return (
    <Split id="log" vertical fixed={1} size={300} min={200} rest={200}>
      {/* Nửa trên: bảng lịch sử 5 cột chuẩn Sourcetree */}
      <div className="@container flex h-full flex-col bg-background">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-surface-2/60 px-3">
          <div className="flex h-7 max-w-md min-w-0 flex-1 items-center gap-2 rounded-md border bg-background px-2.5 focus-within:border-primary/60">
            <Search className="size-3.5 shrink-0 text-faint" aria-hidden />
            <input type="text" value={query} onChange={e => setQuery(e.target.value)} placeholder={t.searchCommits} aria-label={t.searchCommits}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-faint" />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label={t.clearSearch} title={t.clearSearch} className="rounded p-0.5 text-faint hover:bg-muted hover:text-foreground">
                <X className="size-3" aria-hidden />
              </button>
            )}
          </div>
        </div>
        {/* Tiêu đề cột chuẩn Sourcetree */}
        <div className="flex h-7.5 shrink-0 items-center gap-2.5 border-b bg-surface-2/90 pr-3.5 text-[11px] font-semibold tracking-wider text-faint uppercase" style={{ paddingLeft: 12 }}>
          {!trimmed && <span className="shrink-0" style={{ width: width - 2 }}>{t.colGraph}</span>}
          <span className="min-w-0 flex-1">{t.colDescription}</span>
          <span className="hidden w-36 shrink-0 pl-2 @xl:block">{t.colAuthor}</span>
          <span className="hidden w-24 shrink-0 text-right @md:block">{t.colDate}</span>
          <span className="hidden w-16 shrink-0 text-right @2xl:block">{t.colCommit}</span>
        </div>
        <List ref={list} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto" aria-label={t.commitList} onContextMenu={open}
          onClick={e => { const id = at(e); if (id) onSelect(id) }}>
          {shown.length === 0 ? (
            <p className="px-4 py-10 text-center text-muted-foreground">{t.noSearchResults}</p>
          ) : (
            <div className="relative">
              {shown.map(c => <Row key={c.id} commit={c} selected={c === commit} pad={trimmed ? 14 : width + 12} names={names} onMenu={openMenuFor} />)}
              {!trimmed && <Graph commits={commits} colors={colors} width={width} rows={rows} />}
            </div>
          )}
          {more && !trimmed && <Button variant="outline" className="sticky left-4 my-3 ml-4" onClick={onMore}>{t.loadMore}</Button>}
        </List>
      </div>

      {/* Nửa dưới: chi tiết bản ghi & tệp bên trái, diff bên phải */}
      <Detail repo={repo} id={commit.id} files={api.commitFiles}>
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-sm/5.5 font-semibold">{commit.subject}</p>
          <Button variant="outline" size="sm" className="shrink-0 gap-1 rounded-md" onClick={e => onMenu(e, commit)}>
            <Ellipsis className="size-3.5" aria-hidden />{t.actions}
          </Button>
        </div>
        {commit.body && <p className="mt-1.5 whitespace-pre-wrap leading-5 text-muted-foreground">{commit.body}</p>}
        <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
          <span className="font-medium text-foreground">{commit.author}</span>
          <span>{formatDate(commit.date)}</span>
          <button type="button" onClick={copyId} title={`${t.copyId}: ${commit.id}`}
            className="inline-flex items-center gap-1 rounded border bg-background px-1.75 py-0.5 font-mono text-[11.5px] leading-4 text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">
            <span>{commit.id.slice(0, 7)}</span>
            {copied ? <Check className="size-3 text-add" aria-hidden /> : <Copy className="size-3 text-faint" aria-hidden />}
          </button>
        </p>
      </Detail>
    </Split>
  )
}

export function StashView({ repo, stash, onOp }: { repo: string; stash: Stash; onOp: (s: Stash, op: StashOp) => void }) {
  return (
    <Detail repo={repo} id={stash.id} files={api.stashFiles}>
      <p className="text-sm/5.5 font-semibold">{stashName(stash.message)}</p>
      <p className="mt-1 text-muted-foreground">{t.stashedAt(formatDate(stash.date))}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" title={t.applyTitle} onClick={() => onOp(stash, 'apply')}>{t.apply}</Button>
        <Button size="sm" variant="outline" title={t.popTitle} onClick={() => onOp(stash, 'pop')}>{t.pop}</Button>
        <Button size="sm" variant="ghost" className="text-del hover:bg-del-soft hover:text-del" onClick={() => onOp(stash, 'drop')}>{t.deleteStash}</Button>
      </div>
    </Detail>
  )
}
