import { Cloud, Tag as TagIcon } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { api, type Commit, type CommitFile, type RefLabel, type Stash, type StashOp } from './api'
import { DiffView } from './DiffView'
import { commitColors, edgePath, layout, line, lineName } from './graph'
import { t } from './text'
import { errorText, FilePath, formatDate, formatWhen, Kind, List, Split, stashName } from './ui'

const ROW = 30
const LANE = 14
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
    <svg className="pointer-events-none absolute top-0 left-1.5 overflow-hidden" width={width} height={rows.length * ROW} aria-hidden
      fill="none" strokeWidth="2" strokeLinecap="round">
      {lines(straight)}
      <path d={bridges.join('')} stroke="var(--background)" strokeWidth="6" strokeLinecap="butt" />
      {lines(turns)}
      {commits.map((c, i) => {
        const at = { cx: LANE * (rows[i].col + 1), cy: ROW * (i + .5) }
        const color = line(colors.get(c.id) ?? 0)
        if (isHead(c)) return <g key={c.id}><circle {...at} r="6" fill="var(--background)" stroke={color} /><circle {...at} r="2.5" fill={color} /></g>
        return c.parents.length > 1 ? <circle key={c.id} {...at} r="3.5" fill="var(--background)" stroke={color} /> : <circle key={c.id} {...at} r="4" fill={color} />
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
  const outline = 'border-(--c)/40 text-(--c)'
  const style: Record<RefLabel['kind'], string> = { head: 'border-transparent bg-(--c) font-semibold text-on-line', branch: outline, remote: outline, tag: 'text-muted-foreground' }
  // Không ở nhánh nào thì Git ghi trơ chữ HEAD.
  const name = r.name === 'HEAD' ? t.headHere : r.name
  return (
    // Thiếu chỗ thì chỉ tên dài mới bị rút gọn; "main" hay "v1.0" mà rút nữa thì không đọc được.
    <span className={cn('flex h-5 max-w-40 items-center gap-1 rounded-md border px-1.75 text-[12px] font-medium', name.length > 10 ? 'min-w-16' : 'shrink-0', style[r.kind])}
      title={[name, ...remotes].join('\n')} style={{ '--c': line(color) } as CSSProperties}>
      {r.kind === 'tag' && <TagIcon className="size-2.75 shrink-0" />}<span className="truncate">{name}</span>{remotes.length > 0 && <Cloud className="size-3.25 shrink-0" />}
    </span>
  )
}

/** Commit có nhiều nhãn thì gom phần dư, để không đẩy mất tiêu đề. */
const MAX_REFS = 2

const Row = memo(function Row({ commit: c, selected, pad, names }: { commit: Commit; selected: boolean; pad: number; names: Map<string, number> }) {
  const refs = labels(c.refs), more = refs.slice(MAX_REFS)
  return (
    <div role="option" aria-selected={selected} data-id={c.id} className="row" style={{ height: ROW, paddingLeft: pad }}>
      <span className={cn('min-w-16! flex-1 truncate', isHead(c) && 'font-semibold')} title={c.subject}>{c.subject}</span>
      {refs.length > 0 && (
        <span className="flex min-w-0 gap-1.5">
          {refs.slice(0, MAX_REFS).map(({ ref: r, remotes }) => <Ref key={r.kind + r.name} r={r} remotes={remotes} color={names.get(lineName(r.name, r.kind === 'remote')) ?? 0} />)}
          {more.length > 0 && <span className="h-5 shrink-0 text-[12px] leading-5 text-faint" title={more.flatMap(l => [l.ref.name, ...l.remotes]).join('\n')}>+{more.length}</span>}
        </span>
      )}
      <span className="hidden w-32 shrink-0 truncate pl-2 text-[12px] text-faint @3xl:block">{c.author}</span>
      <span className="hidden w-16 shrink-0 text-right text-[12px] whitespace-nowrap text-faint tabular-nums @min-[25rem]:block" title={formatDate(c.date)}>{formatWhen(c.date)}</span>
      <span className="hidden w-14 shrink-0 font-mono text-[12px] text-faint @4xl:block">{c.id.slice(0, 7)}</span>
    </div>
  )
})

/** File và diff của một commit hoặc một stash. `wide`: diff nằm bên phải thay vì bên dưới. */
function Detail({ repo, id, files: read, wide, children }: {
  repo: string; id: string; files: (repo: string, id: string) => Promise<CommitFile[]>; wide?: boolean; children: ReactNode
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
  const load = useCallback(() => api.diffCommit(repo, file!.id, file!.path), [repo, file?.id, file?.path])
  const info = <>
    <div className={cn('shrink-0 overflow-y-auto border-b px-4.5 pt-4 pb-3 select-text', wide ? 'max-h-[55%]' : 'max-h-[round(down,35%,4px)]')}>{children}</div>
    {error && <p className="px-4.5 py-4 text-del">{error}</p>}
    {list.length > 0 && (
      <List className={cn('overflow-y-auto py-1', wide ? 'min-h-0 flex-1' : 'max-h-[round(down,30%,4px)] shrink-0 border-b')} aria-label={t.commitFiles}>
        {list.map(f => (
          <div key={f.path} role="option" className="row px-4.5" aria-selected={f === file} onClick={() => setPath(f.path)}>
            <FilePath path={f.path} orig={f.orig} /><Kind code={f.status} />
          </div>
        ))}
      </List>
    )}
  </>
  const diff = file ? <DiffView id={`${file.id} ${file.path}`} load={load} /> : null
  return wide
    ? <Split id="detail" fixed={0} size={350} min={260}><div className="flex h-full flex-col">{info}</div>{diff}</Split>
    : <div className="flex h-full flex-col">{info}<div className="min-h-0 flex-1">{diff}</div></div>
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
    <Split id="log" fixed={1} size={500} min={300} rest={360}>
      <List ref={list} className="@container h-full overflow-x-hidden overflow-y-auto" aria-label={t.commitList} onContextMenu={open}
        onClick={e => { const id = at(e); if (id) onSelect(id) }}>
        <div className="relative">
          {commits.map(c => <Row key={c.id} commit={c} selected={c === commit} pad={width + 6} names={names} />)}
          <Graph commits={commits} colors={colors} width={width} rows={rows} />
        </div>
        {more && <Button variant="outline" className="sticky left-4 my-3 ml-4" onClick={onMore}>{t.loadMore}</Button>}
      </List>
      <Detail repo={repo} id={commit.id} files={api.commitFiles}>
        <p className="text-lg/6 font-semibold">{commit.subject}</p>
        {commit.body && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{commit.body}</p>}
        <p className="mt-3 flex flex-wrap items-baseline gap-x-3.5 text-muted-foreground">
          <span className="font-medium text-foreground">{commit.author}</span><span>{formatDate(commit.date)}</span>
          {/* Chỉ hiện 7 ký tự, nhưng bấm đúp rồi chép thì được cả mã. */}
          <span className="w-[7ch] overflow-hidden font-mono text-[12px] leading-4" title={commit.id}>{commit.id}</span>
        </p>
      </Detail>
    </Split>
  )
}

export function StashView({ repo, stash, onOp }: { repo: string; stash: Stash; onOp: (s: Stash, op: StashOp) => void }) {
  return (
    <Detail wide repo={repo} id={stash.id} files={api.stashFiles}>
      <p className="text-lg/6 font-semibold">{stashName(stash.message)}</p>
      <p className="mt-1 text-muted-foreground">{t.stashedAt(formatDate(stash.date))}</p>
      <div className="mt-3 flex gap-2">
        <Button title={t.applyTitle} onClick={() => onOp(stash, 'apply')}>{t.apply}</Button>
        <Button variant="outline" title={t.popTitle} onClick={() => onOp(stash, 'pop')}>{t.pop}</Button>
        <Button variant="ghost" className="text-del" onClick={() => onOp(stash, 'drop')}>{t.deleteStash}</Button>
      </div>
    </Detail>
  )
}
