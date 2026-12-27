import { Ellipsis } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import { api, PAGE, type Commit, type CommitFile, type DiffText, type LogView, type RefLabel, type Stash, type StashOp } from './api'
import { DiffView } from './DiffView'
import { commitColors, edgePath, laneCount, layout, line, lineName } from './graph'
import { t } from './text'
import { BranchLabel, Drop, errorText, FilePath, formatDate, gitDate, Kind, List, longDate, Ring, Rows, SearchBox, Split, stashName, useKeys, useSettled, useSort, useSteady, type MenuItem } from './ui'

const ROW = 19
const LANE = 12
const MAX_LANES = 16

/** Lịch sử có thể dài hàng chục nghìn hàng nên chỉ vẽ quanh chỗ đang xem: một cụm phía trên và bảy cụm từ đó xuống, cao hơn mọi màn hình. */
const CHUNK = 30

/** Dòng "Uncommitted changes" trên cùng, không phải một commit thật. */
const WORK = 'work'

const isHead = (c: Commit) => c.refs.some(r => r.kind === 'head')

interface GraphData { colors: Map<string, number>; width: number; rows: ReturnType<typeof layout> }

/** Mỗi nhánh một màu, một nét liền. Phần chưa commit là chấm rỗng. Chỉ vẽ các hàng `from`…`to`. */
const Graph = memo(function Graph({ commits, colors, width, rows, from, to }: GraphData & { commits: Commit[]; from: number; to: number }) {
  const straight: string[] = [], turns: string[] = [], bridges: string[] = []
  // Đường tới hàng đầu bắt đầu từ hàng ngay trên nó.
  for (let i = Math.max(0, from - 1); i < to; i++) for (const e of rows[i].edges) {
    // Kho nhiều nhánh có tới hàng trăm làn, phần vượt mép phải không thấy được.
    if (Math.min(e.from, e.to) > MAX_LANES) continue
    const d = edgePath(e, i, LANE, ROW)
    const group = e.from === e.to ? straight : turns
    group[e.color] = (group[e.color] ?? '') + d
    // Cắt ngang nhánh khác thì chừa viền để thấy rõ đường nào đi đâu.
    if (Math.abs(e.from - e.to) > 1) bridges.push(d)
  }
  const lines = (paths: string[]) => paths.map((d, color) => <path key={color} d={d} stroke={line(color)} />)
  const height = (to - from) * ROW
  return (
    <svg className="pointer-events-none absolute top-0 left-2 overflow-hidden" width={width} height={height} viewBox={`0 ${from * ROW} ${width} ${height}`} aria-hidden
      fill="none" strokeWidth="1.8" strokeLinecap="round">
      {lines(straight)}
      <path d={bridges.join('')} stroke="var(--background)" strokeWidth="6" strokeLinecap="butt" />
      {lines(turns)}
      {commits.slice(from, to).map((c, n) => {
        const at = { cx: LANE * (rows[from + n].col + 1), cy: ROW * (from + n + .5) }
        const color = line(colors.get(c.id) ?? 0)
        return c.id === WORK ? <circle key={c.id} {...at} r="3.5" fill="var(--background)" stroke="var(--faint)" /> : <circle key={c.id} {...at} r="3.5" fill={color} />
      })}
    </svg>
  )
})

/** Không ở nhánh nào thì Git ghi trơ chữ HEAD. */
const refName = (r: RefLabel) => r.name === 'HEAD' ? t.headHere : r.name

/** Ba cột bên phải, dùng chung cho tiêu đề và từng dòng. Khung hẹp thì ẩn dần. */
const DATE = 'hidden w-29 shrink-0 truncate px-1.5 @lg:block'
const AUTHOR = 'hidden w-28 shrink-0 truncate px-1.5 @3xl:block'
const COMMIT = 'hidden w-15 shrink-0 truncate px-1.5 @2xl:block'

/** Commit có nhiều nhãn thì gom phần dư như Sourcetree, để không đẩy mất tiêu đề. */
const MAX_REFS = 2

const Row = memo(function Row({ commit: c, selected, pad, names, onMenu }: {
  commit: Commit; selected: boolean; pad: number; names: Map<string, number>; onMenu: (e: MouseEvent, c: Commit) => void
}) {
  const more = c.refs.slice(MAX_REFS), work = c.id === WORK
  return (
    <div role="option" aria-selected={selected} data-id={c.id} className={cn('row group relative gap-0 p-0', (isHead(c) || work) && 'font-semibold')} style={{ height: ROW, paddingLeft: pad }}>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 pr-2">
        {isHead(c) && <Ring />}
        {c.refs.slice(0, MAX_REFS).map(r => (
          <BranchLabel key={r.kind + r.name} name={refName(r)} tag={r.kind === 'tag'} style={{ '--c': line(names.get(lineName(r.name, r.kind === 'remote')) ?? 0) } as CSSProperties} />
        ))}
        {more.length > 0 && <span className="h-4.25 shrink-0 border bg-surface-2 px-1 text-[11px] leading-3.5 font-normal text-muted-foreground" title={more.map(refName).join('\n')}>…</span>}
        <span className="min-w-16 flex-1 truncate" title={c.subject}>{c.subject}</span>
      </span>
      <span className={DATE}>{gitDate(c.date)}</span>
      <span className={AUTHOR} title={work ? undefined : `${c.author} <${c.email}>`}>{work ? '*' : `${c.author} <${c.email}>`}</span>
      <span className={COMMIT}>{work ? '*' : c.id.slice(0, 7)}</span>
      {!work && <Button variant="outline" size="icon-xs" className="absolute right-1 h-4.25 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0"
        aria-label={t.actionsFor(c.subject)} title={t.actions} onClick={e => onMenu(e, c)}><Ellipsis /></Button>}
    </div>
  )
})

/** Danh sách bản ghi, kèm sơ đồ nhánh khi không tìm. */
function Table({ commits, selected, jump, names, graph, onSelect, onMenu, children }: {
  commits: Commit[]; selected: Commit
  /** Đổi giá trị là cuộn tới dòng đang chọn. */
  jump: number
  names: Map<string, number>; graph: GraphData | null; onSelect: (id: string) => void; onMenu: (e: MouseEvent, c: Commit) => void
  /** Phần đứng sau dòng cuối. */
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [chunk, setChunk] = useState(0)
  // Danh sách vừa ngắn lại thì trình duyệt chưa kịp kéo thanh cuộn về.
  const at = Math.min(chunk, Math.floor(commits.length / CHUNK))
  const from = Math.max(0, at - 1) * CHUNK, to = Math.min(commits.length, (at + 7) * CHUNK)
  const sync = () => setChunk(Math.floor(box.current!.scrollTop / ROW / CHUNK))
  const scroll = (top: number) => { box.current!.scrollTop = top; sync() }
  useLayoutEffect(() => scroll(commits.indexOf(selected) * ROW - box.current!.clientHeight / 2), [jump])

  // Dòng đang chọn có thể không được vẽ, nên đi theo thứ tự trong danh sách chứ không theo các dòng trên màn hình.
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step || e.target !== e.currentTarget) return
    e.preventDefault()
    const n = commits.indexOf(selected) + step
    if (!commits[n]) return
    onSelect(commits[n].id)
    scroll(Math.min(n * ROW, Math.max(box.current!.scrollTop, (n + 1) * ROW - box.current!.clientHeight)))
  }
  const row = (e: MouseEvent) => {
    const id = (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id
    return commits.find(c => c.id === id)
  }
  return (
    <List ref={box} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]" aria-label={t.commitList} onScroll={sync} onKeyDown={move}
      onContextMenu={e => { const c = row(e); if (c && c.id !== WORK) onMenu(e, c) }} onClick={e => { const c = row(e); if (c) onSelect(c.id) }}>
      <div className="relative" style={{ height: commits.length * ROW }}>
        <div className="absolute inset-x-0" style={{ top: from * ROW }}>
          {commits.slice(from, to).map(c => <Row key={c.id} commit={c} selected={c === selected} pad={graph ? graph.width + 18 : 8} names={names} onMenu={onMenu} />)}
          {graph && <Graph commits={commits} {...graph} from={from} to={to} />}
        </div>
      </div>
      {children}
    </List>
  )
}

/** Khung chi tiết chia Trái (thông tin + danh sách tệp) | Phải (Diff) chuẩn Sourcetree. `menuOf`: menu chuột phải của một tệp. */
function Detail({ repo, id, files: read, menuOf, onMenu, children }: {
  repo: string; id: string; files: (repo: string, id: string) => Promise<CommitFile[]>
  menuOf?: (f: CommitFile) => MenuItem[]; onMenu?: (e: MouseEvent, items: MenuItem[]) => void; children: ReactNode
}) {
  const [files, setFiles] = useState<{ list: CommitFile[]; error?: string }>({ list: [] })
  const [path, setPath] = useState<string | null>(null)
  const { menu, sorted, order } = useSort([t.sortedStatus, t.sortedPath])
  /** Tệp hiện trước và diff của nó, hỏi cùng lúc với danh sách để chỉ phải xem lại kho một lần. Người dùng chọn tệp khác thì bỏ. */
  const first = useRef<Promise<[CommitFile, DiffText] | null>>(undefined)
  const pick = (path: string) => { first.current = undefined; setPath(path) }
  const settled = useSettled()
  useEffect(() => {
    let current = true, slow: ReturnType<typeof setTimeout>
    const show = (f: typeof files) => { if (current) { clearTimeout(slow); setFiles(f) } }
    const stop = settled(() => {
      // Thường đọc xong ngay, nên giữ danh sách cũ tới lúc đó để phần bên dưới không nhảy lên xuống; lâu quá mới bỏ.
      slow = setTimeout(() => setFiles({ list: [] }), 400)
      first.current = read === api.commitFiles ? api.firstDiff(repo, id, path, order).catch(() => null) : undefined
      read(repo, id).then(list => show({ list }), e => show({ list: [], error: errorText(e) }))
    })
    return () => { current = false; clearTimeout(slow); stop() }
  }, [repo, id, read])

  const { error } = files
  const list = sorted(files.list, f => f.status)
  const file = list.find(f => f.path === path) ?? list[0]
  useKeys(file && menuOf ? menuOf(file) : [])
  const load = useCallback(async () => {
    const [at, diff] = await first.current ?? []
    return diff && at?.id === file!.id && at.path === file!.path ? diff : api.diffCommit(repo, file!)
  }, [repo, file?.id, file?.path])
  const image = useCallback((old: boolean) => api.imageCommit(repo, file!, old), [load])
  const left = (
    <div className="flex h-full flex-col bg-background">
      <div className="flex h-7.5 shrink-0 items-center gap-3 border-b bg-surface-2 px-0.5">{menu}<span className="truncate">{t.files(list.length)}</span></div>
      <div className="max-h-[50%] shrink-0 overflow-y-auto border-b px-0.75 py-1 select-text">{children}</div>
      {error && <p className="px-1.5 py-2 text-del">{error}</p>}
      <List className="min-h-0 flex-1 overflow-y-auto" aria-label={t.commitFiles}>
        <Rows items={list} at={list.indexOf(file)}>{(f, style) => (
          <div key={f.path} role="option" className="row" style={style} aria-selected={f === file} onClick={() => pick(f.path)}
            onContextMenu={menuOf && (e => { pick(f.path); onMenu!(e, menuOf(f)) })}>
            <Kind code={f.status} /><FilePath path={f.path} orig={f.orig} />
          </div>
        )}</Rows>
      </List>
    </div>
  )
  const diff = (
    <div className="flex h-full flex-col bg-background">
      <div className="flex h-7.5 shrink-0 items-center gap-2 border-b bg-surface-2 px-1.5">{file && <><Kind code={file.status} /><FilePath path={file.path} orig={file.orig} /></>}</div>
      <div className="min-h-0 flex-1">{file && <DiffView id={`${file.id} ${file.path}`} load={load} sides={{ path: file.path, load: image }} />}</div>
    </div>
  )
  return <Split id="detail" fixed={0} size={532} min={260} rest={300}>{left}{diff}</Split>
}

const Field = ({ name, children }: { name: string; children: ReactNode }) => <p className="break-all"><b className="font-semibold">{name}:</b> {children}</p>

/** Màn hình Lịch sử như Sourcetree: trên là thanh lọc và bảng năm cột, dưới chia Thông tin + Tệp | Diff. */
export function History({ repo, commits, more, names, selected, jump, view, work, searching, fileMenu, onView, onSelect, onGoto, onMore, onMenu, onFileMenu }: {
  repo: string; commits: Commit[]; names: Map<string, number>; selected: string | null
  /** Có thể còn commit cũ chưa tải. */
  more: boolean
  /** Đổi giá trị là cuộn tới commit đang chọn. */
  jump: number
  view: LogView
  /** Phần chưa commit: commit đang đứng, và khung bên dưới khi chọn nó. Không có thay đổi thì rỗng. */
  work: { oid: string | null; pane: ReactNode } | null
  /** Mở từ mục Search: đưa con trỏ vào ô tìm. */
  searching: boolean
  onView: (v: LogView) => void; onSelect: (id: string) => void; onGoto: (id: string) => void; onMore: () => void; onMenu: (e: MouseEvent, c: Commit) => void
  fileMenu: (f: CommitFile) => MenuItem[]; onFileMenu: (e: MouseEvent, items: MenuItem[]) => void
}) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(PAGE)
  const [found, setFound] = useState<{ list: Commit[]; error?: string } | null>(null)
  const text = query.trim()
  // Kho đổi thì tìm lại. Kết quả cũ ở lại tới khi có kết quả mới.
  useEffect(() => {
    if (!text) return setFound(null)
    let current = true
    const show = (f: typeof found) => { if (current) setFound(f) }
    const timer = setTimeout(() => {
      api.search(repo, view, text, count).then(list => show({ list }), e => show({ list: [], error: errorText(e) }))
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [repo, view, text, count, commits])
  const results = text ? found : null

  const all = useMemo((): Commit[] => work && commits.length
    ? [{ id: WORK, parents: work.oid ? [work.oid] : [], author: '', email: '', date: Date.now() / 1000, refs: [], subject: t.uncommitted, body: '' }, ...commits] : commits, [commits, !!work, work?.oid])
  const colors = useMemo(() => {
    const map = commitColors(commits, names)
    return work?.oid ? new Map(map).set(WORK, map.get(work.oid) ?? 0) : map
  }, [commits, names, work?.oid])
  const rows = useMemo(() => layout(all, colors), [all, colors])
  const width = useMemo(() => Math.max(68, LANE * (Math.min(MAX_LANES, laneCount(rows)) + 1)), [rows])

  const shown = results?.list ?? all
  const commit = shown.find(c => c.id === selected) ?? all.find(c => c.id === selected) ?? shown.find(isHead) ?? shown.find(c => c.id !== WORK) ?? commits[0]
  const { openMenuFor } = useSteady({ openMenuFor: (e: MouseEvent, c: Commit) => {
    onSelect(c.id)
    onMenu(e, c)
  } })
  if (!commit) return (
    <div className="grid h-full place-content-center gap-1 bg-background p-6 text-center">
      <p className="text-base">{t.noCommits}</p>
      <p className="max-w-72 text-muted-foreground">{t.noCommitsHelp}</p>
    </div>
  )

  return (
    <Split id="log" vertical fixed={1} size={305} min={200} rest={160}>
      <div className="@container flex h-full flex-col bg-background">
        <div className="flex h-7.5 shrink-0 items-center gap-3 border-b bg-surface-2 px-0.5">
          <Drop label={view.all ? t.allBranches : t.currentBranch} items={[
            { label: t.allBranches, checked: view.all, run: () => onView({ ...view, all: true }) }, { label: t.currentBranch, checked: !view.all, run: () => onView({ ...view, all: false }) },
          ]} />
          <label className={cn('flex min-w-0 items-center gap-1.5', view.all ? 'cursor-pointer' : 'text-faint')}>
            <Checkbox checked={view.all && view.remotes} disabled={!view.all} onCheckedChange={remotes => onView({ ...view, remotes })} /><span className="truncate">{t.showRemotes}</span>
          </label>
          <Drop label={view.date ? t.dateOrder : t.ancestorOrder} items={[
            { label: t.dateOrder, checked: view.date, run: () => onView({ ...view, date: true }) }, { label: t.ancestorOrder, checked: !view.date, run: () => onView({ ...view, date: false }) },
          ]} />
          <SearchBox className="ml-auto w-72 min-w-24" value={query} onChange={q => { setQuery(q); setCount(PAGE) }} label={t.searchCommits} autoFocus={searching} />
        </div>
        <div className="flex h-5 shrink-0 items-center overflow-hidden border-b text-center text-muted-foreground [scrollbar-gutter:stable] *:leading-5 *:not-first:border-l">
          {!results && <span className="shrink-0 truncate" style={{ width: width + 12 }}>{t.colGraph}</span>}
          <span className="min-w-0 flex-1">{t.colDescription}</span>
          <span className={DATE}>{t.colDate}</span>
          <span className={AUTHOR}>{t.colAuthor}</span>
          <span className={COMMIT}>{t.colCommit}</span>
        </div>
        <Table commits={shown} selected={commit} jump={jump} names={names} graph={results ? null : { colors, width, rows }} onSelect={onSelect} onMenu={openMenuFor}>
          {results?.error ? <p className="px-4 py-10 text-center text-del">{results.error}</p>
          : results && !results.list.length ? <p className="px-4 py-10 text-center text-muted-foreground">{t.noSearchResults}</p>
          : (results ? results.list.length === count : more) && <Button variant="outline" className="sticky left-4 my-3 ml-4" onClick={results ? () => setCount(n => n + PAGE) : onMore}>{t.loadMore}</Button>}
        </Table>
      </div>

      {commit.id === WORK ? work!.pane : (
        <Detail repo={repo} id={commit.id} files={api.commitFiles} menuOf={fileMenu} onMenu={onFileMenu}>
          <Field name={t.colCommit}>{commit.id} [{commit.id.slice(0, 7)}]</Field>
          {commit.parents.length > 0 && <Field name={t.parents}>{commit.parents.map(id => <button key={id} type="button" className="mr-1.5 text-primary hover:underline" onClick={() => onGoto(id)}>{id.slice(0, 7)}</button>)}</Field>}
          <Field name={t.colAuthor}>{commit.author} &lt;{commit.email}&gt;</Field>
          <Field name={t.colDate}>{longDate(commit.date)}</Field>
          {commit.refs.length > 0 && <Field name={t.labels}>{commit.refs.map(refName).join(', ')}</Field>}
          <p className="mt-3">{commit.subject}</p>
          {commit.body && <p className="mt-2 whitespace-pre-wrap">{commit.body}</p>}
          {commit.cut && <p className="mt-2 text-warn">{t.commitCut}</p>}
        </Detail>
      )}
    </Split>
  )
}

export function StashView({ repo, stash, onOp }: { repo: string; stash: Stash; onOp: (s: Stash, op: StashOp) => void }) {
  return (
    <Detail repo={repo} id={stash.id} files={api.stashFiles}>
      <p className="font-semibold">{stashName(stash.message)}</p>
      <p className="text-muted-foreground">{t.stashedAt(formatDate(stash.date))}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => onOp(stash, 'apply')}>{t.apply}</Button>
        <Button size="sm" variant="outline" onClick={() => onOp(stash, 'pop')}>{t.pop}</Button>
        <Button size="sm" variant="ghost" className="text-del hover:bg-del-soft hover:text-del" onClick={() => onOp(stash, 'drop')}>{t.deleteStash}</Button>
      </div>
    </Detail>
  )
}
