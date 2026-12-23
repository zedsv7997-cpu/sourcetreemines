import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { api, PAGE, type Commit, type CommitFile, type RefLabel } from './api'
import { Diff } from './DiffView'
import { layout } from './graph'
import { errorText, FilePath, formatDate, Letter } from './ui'

const ROW = 26
const LANE = 14
const MAX_LANES = 16
const COLORS = ['#2f81f7', '#e5534b', '#2da44e', '#bf8700', '#a371f7', '#1b9aaa', '#db61a2', '#e0823d']
const REF: Record<RefLabel['kind'], string> = {
  head: 'bg-accent text-on-accent', branch: 'bg-sel', remote: 'border border-line text-mute', tag: 'bg-warn-soft text-warn',
}

const x = (col: number) => LANE * (col + 1)
const y = (row: number) => ROW * (row + .5)

function Graph({ commits }: { commits: Commit[] }) {
  const rows = useMemo(() => layout(commits), [commits])
  const lanes = Math.min(MAX_LANES, Math.max(1, ...rows.flatMap(r => [r.col + 1, ...r.edges.map(e => e.to + 1)])))
  return (
    <svg className="shrink-0 overflow-hidden" width={x(lanes)} height={rows.length * ROW} aria-hidden>
      {rows.map((r, i) => r.edges.map((e, n) => (
        <path key={`${i}.${n}`} fill="none" stroke={COLORS[e.color % COLORS.length]} strokeWidth="2"
          d={e.from === e.to ? `M${x(e.from)} ${y(i)}V${y(i + 1)}` : `M${x(e.from)} ${y(i)}C${x(e.from)} ${y(i + .6)} ${x(e.to)} ${y(i + .4)} ${x(e.to)} ${y(i + 1)}`} />
      )))}
      {rows.map((r, i) => <circle key={i} cx={x(r.col)} cy={y(i)} r="4" fill={COLORS[r.color % COLORS.length]} stroke="var(--bg)" strokeWidth="1.5" />)}
    </svg>
  )
}

export function History({ repo, commits, onMore, onMenu }: {
  repo: string; commits: Commit[]; onMore: () => void; onMenu: (e: MouseEvent, c: Commit) => void
}) {
  const [id, setId] = useState<string | null>(null)
  const [files, setFiles] = useState<{ id: string; list: CommitFile[]; error?: string } | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const commit = commits.find(c => c.id === id)

  useEffect(() => {
    if (!id) return
    let current = true
    api.commitFiles(repo, id).then(
      list => { if (current) { setFiles({ id, list }); setPath(list[0]?.path ?? null) } },
      e => { if (current) setFiles({ id, list: [], error: errorText(e) }) },
    )
    return () => { current = false }
  }, [repo, id])

  const list = files?.id === id ? files : null
  const load = useMemo(() => list && id && path ? () => api.diffCommit(repo, id, path) : null, [repo, id, path, list])

  if (!commits.length) return <p className="p-4 text-mute">Repo chưa có commit nào.</p>
  return (
    <div className="flex flex-col flex-1 min-w-0">
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="flex min-w-max w-full">
          <Graph commits={commits} />
          <div className="flex-1 min-w-0" role="listbox" aria-label="Lịch sử commit">
            {commits.map(c => (
              <div key={c.id} role="option" className="row" style={{ height: ROW }} aria-selected={c.id === id}
                onClick={() => setId(c.id)} onContextMenu={e => { setId(c.id); onMenu(e, c) }}>
                {c.refs.map(r => <span key={r.kind + r.name} className={`px-1.5 rounded text-[11px] leading-[18px] whitespace-nowrap ${REF[r.kind]}`}>{r.name}</span>)}
                <span className="truncate flex-1 w-80" title={c.subject}>{c.subject}</span>
                <span className="truncate w-36 text-mute">{c.author}</span>
                <span className="w-32 text-mute tabular-nums">{formatDate(c.date)}</span>
                <span className="w-16 text-mute font-mono text-[12px]">{c.id.slice(0, 7)}</span>
              </div>
            ))}
          </div>
        </div>
        {commits.length % PAGE === 0 && <button className="btn m-3" onClick={onMore}>Tải thêm commit cũ hơn</button>}
      </div>
      {commit && (
        <div className="h-1/2 border-t border-line flex min-h-0">
          <div className="w-[38%] min-w-64 border-r border-line flex flex-col min-h-0">
            <div className="p-3 border-b border-line max-h-[45%] overflow-y-auto shrink-0 select-text">
              <p className="font-semibold">{commit.subject}</p>
              {commit.body && <p className="mt-1.5 whitespace-pre-wrap">{commit.body}</p>}
              <p className="mt-1.5 text-mute">{commit.author}, {formatDate(commit.date)}</p>
              <p className="text-mute font-mono text-[12px] break-all">{commit.id}</p>
            </div>
            <div className="flex-1 overflow-y-auto" role="listbox" aria-label="File trong commit">
              {list?.error && <p className="p-3 text-del">{list.error}</p>}
              {list?.list.map(f => (
                <div key={f.path} role="option" className="row" aria-selected={f.path === path} onClick={() => setPath(f.path)}>
                  <Letter code={f.status} /><FilePath path={f.path} orig={f.orig} />
                </div>
              ))}
            </div>
          </div>
          <div className="flex-1 min-w-0 overflow-hidden"><Diff load={load} /></div>
        </div>
      )}
    </div>
  )
}
