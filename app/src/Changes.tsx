import { AlertTriangle, Clock, Ellipsis, Minus, Plus, UserRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { api, type Commit, type FileChange, type HunkOp, type Status, type Step } from './api'
import type { Hunk } from './diff'
import { DiffView, Note } from './DiffView'
import { t } from './text'
import { FilePath, Kind, List, MenuItems, Rows, SearchBox, Split, useKeys, useSort, type MenuItem } from './ui'

/** `oid` và `message` là của commit đang được amend. */
export interface Draft { text: string; amend: boolean; pushed: boolean; oid?: string | null; message?: string }

interface Props {
  repo: string
  status: Status
  draft: Draft | undefined
  onDraft: (d: Draft) => void
  onAmend: (on: boolean) => void
  onStage: (paths: string[]) => void
  onUnstage: (paths: string[]) => void
  onHunk: (path: string, id: string, h: Hunk, lines: number[], op: HunkOp) => void
  onEdit: (path: string) => void
  onStep: (step: Step) => void
  onCommit: (message: string, amend: boolean, push: boolean) => void
  onMenu: (e: MouseEvent, items: MenuItem[]) => void
  /** Menu của các tệp này, đều ở cùng một danh sách. */
  menuOf: (files: FileChange[], staged: boolean) => MenuItem[]
  /** "Tên <email>" mà bản ghi tới sẽ mang. */
  identity: string
  /** "remote/nhánh" mà nhánh này gửi lên, có khi khác nơi lấy về. */
  target: string | null
  /** Các bản ghi gần nhất, để dùng lại nội dung. */
  recent: Commit[]
  /** Chỉ có danh sách tệp và phần khác biệt, dùng ở History. */
  bare?: boolean
  /** Đổi số này để đưa con trỏ vào ô nhập nội dung bản ghi (khi bấm nút Ghi trên thanh công cụ). */
  focusCommit?: number
}

/** Thao tác Git đang dở: nói rõ đang ở đâu và bước tiếp theo là gì. */
function StateBar({ status, conflicts, onStep }: { status: Status; conflicts: number; onStep: (step: Step) => void }) {
  const { state, rebasing, step, files } = status
  const merge = state === 'merge'
  // Chỉ phần đã stage mới vào commit; file chưa theo dõi hay chưa stage không giúp đi tiếp được.
  const staged = files.some(f => f.index !== ' ')
  const next = conflicts ? t.conflictsLeft(conflicts) : merge ? t.mergeReady : staged ? t.resumeReady : t.nothingToAdd
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b bg-warn-soft px-3 py-1.5 text-warn">
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 leading-5">
        <b className="font-semibold">{t.inProgress(state!, rebasing, step)}</b> {next}
      </p>
      <Button variant="outline" size="sm" onClick={() => onStep('abort')}>{t.abort(state!)}</Button>
      {!merge && <Button variant="outline" size="sm" onClick={() => onStep('skip')}>{t.skip}{files.some(f => !f.untracked) && '…'}</Button>}
      {!merge && <Button size="sm" disabled={conflicts > 0 || !staged} onClick={() => onStep('continue')}>{t.resume}</Button>}
    </div>
  )
}

/** Khung ghi ở đáy màn hình như Sourcetree: người ghi, ô nội dung hết chiều ngang, dưới cùng là các ô đánh dấu và nút ghi. */
function CommitBox({ status, draft, ready, focusCommit, identity, target, recent, onDraft, onAmend, onCommit }: Pick<Props, 'status' | 'draft' | 'focusCommit' | 'identity' | 'target' | 'recent' | 'onDraft' | 'onAmend' | 'onCommit'> & { ready: boolean }) {
  const text = draft?.text ?? status.mergeMsg ?? ''
  const amend = draft?.amend ?? false
  const can = text.trim() !== '' && (ready || amend)
  const [push, setPush] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (focusCommit) box.current?.focus() }, [focusCommit])
  const write = (text: string) => onDraft({ pushed: false, ...draft, amend, text })
  return (
    <form className="flex h-full flex-col gap-1.5 bg-surface-2 py-2 pr-2.5 pl-10" onSubmit={e => { e.preventDefault(); if (can) onCommit(text, amend, push && !!status.upstream) }}>
      <div className="-ml-7.5 flex h-6 shrink-0 items-center gap-2">
        <span className="grid size-6 place-items-center bg-muted text-muted-foreground"><UserRound className="size-4.5" aria-hidden /></span>
        <b className="min-w-0 flex-1 truncate text-[13px] font-semibold">{identity}</b>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="icon-sm" disabled={!recent.length} aria-label={t.recent} title={t.recent} />}><Clock /></DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto max-w-120" align="end"><MenuItems items={recent.map(c => ({ label: c.subject, run: () => write(c.body ? `${c.subject}\n\n${c.body}` : c.subject) }))} /></DropdownMenuContent>
        </DropdownMenu>
      </div>
      <textarea ref={box} className="min-h-0 flex-1 resize-none border border-input bg-background px-1.5 py-1 outline-none placeholder:text-faint focus:border-primary"
        placeholder={t.messagePlaceholder} aria-label={t.message} value={text} onChange={e => write(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) e.currentTarget.form!.requestSubmit() }} />
      <div className="flex h-6 shrink-0 items-center gap-6">
        <label className={cn('flex min-w-0 items-center gap-1.5', status.upstream ? 'cursor-pointer' : 'text-faint')}>
          <Checkbox checked={push && !!status.upstream} disabled={!status.upstream} onCheckedChange={setPush} /><span className="truncate">{t.pushNow(target ?? '-')}</span>
        </label>
        <label className="flex shrink-0 cursor-pointer items-center gap-1.5">
          <Checkbox checked={amend} disabled={!status.oid || !!status.state} onCheckedChange={onAmend} />{t.amend}
        </label>
        <p className="min-w-0 flex-1 truncate text-warn" title={t.amendPushed}>{amend && draft?.pushed && t.amendPushed}</p>
        <Button type="submit" size="sm" className="w-23" disabled={!can} aria-label={t.commitTo(status.branch)}>{t.commitNav}</Button>
      </div>
    </form>
  )
}

const paths = (files: FileChange[]) => files.map(f => f.path)

interface Row { file: FileChange; staged: boolean }
/** Cùng ở một danh sách: đã stage, chưa stage, hoặc xung đột. */
const alike = (a: Row, b: Row) => a.staged === b.staged && a.file.conflict === b.file.conflict

const Head = ({ title, count, accent, children }: { title: string; count: number; accent?: string; children?: ReactNode }) => (
  <div className="sticky top-0 z-10 flex h-7.25 shrink-0 items-center gap-2 border-b bg-surface-2 pr-1.5 pl-1.5">
    <span className={cn('min-w-0 flex-1 truncate', accent)}>{title}<span className="ml-3">{t.files(count)}</span></span>
    {children}
  </div>
)

export function Changes(p: Props) {
  const { repo, status } = p
  /** `path`: tệp bấm gần nhất, cũng là tệp đang xem. `from`: đầu kia của khoảng khi giữ Shift. `all`: mọi tệp đang chọn. */
  const [sel, setSel] = useState<{ path: string; staged: boolean; from: string; all: string[] } | null>(null)
  const [query, setQuery] = useState('')
  const { sort, menu, sorted } = useSort([t.byStatus, t.byPath])
  const ready = !status.files.some(f => f.conflict) && (status.state === 'merge' || status.files.some(f => f.index !== ' '))
  // Đang lọc thì các nút "All" cũng chỉ làm với những tệp đang thấy.
  const text = query.trim().toLowerCase()
  const { conflicts, staged, unstaged, rows } = useMemo(() => {
    const seen = status.files.filter(f => f.path.toLowerCase().includes(text))
    const conflicts = seen.filter(f => f.conflict)
    const staged = sorted(seen.filter(f => !f.conflict && f.index !== ' '), f => f.index)
    const unstaged = sorted(seen.filter(f => !f.conflict && f.worktree !== ' '), f => f.worktree)
    const rows: Row[] = [...conflicts.map(file => ({ file, staged: false })), ...staged.map(file => ({ file, staged: true })), ...unstaged.map(file => ({ file, staged: false }))]
    return { conflicts, staged, unstaged, rows }
  }, [status, sort, text])

  // File vừa stage/bỏ stage thì theo nó sang danh sách kia; hết hẳn thì về file đầu.
  const same = rows.filter(r => r.file.path === sel?.path)
  const shown = same.find(r => r.staged === sel?.staged) ?? same[0] ?? rows[0]
  const file = shown?.file
  const chosen = new Set(same.length ? sel!.all : [])
  const picked = rows.filter(r => r === shown || (alike(r, shown) && chosen.has(r.file.path))).map(r => r.file)
  useKeys(file ? p.menuOf(picked, shown.staged) : [])
  const load = useCallback(
    () => api.diffFile(repo, file!, shown!.staged),
    // status đổi nghĩa là vừa làm mới: đọc lại diff.
    [repo, file?.path, shown?.staged, status],
  )

  const image = useCallback((old: boolean) => api.imageFile(repo, file!, shown!.staged, old), [load])

  const pick = (r: Row, { ctrlKey, shiftKey }: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
    const { staged, file: { path } } = r, alone = { path, staged, from: path, all: [path] }
    if (!(ctrlKey || shiftKey) || !alike(r, shown)) return setSel(alone)
    if (shiftKey) {
      const list = paths(rows.filter(o => alike(o, r)).map(o => o.file))
      const from = sel && list.includes(sel.from) ? sel.from : file!.path
      const [first, last] = [list.indexOf(from), list.indexOf(path)].sort((a, b) => a - b)
      return setSel({ path, staged, from, all: list.slice(first, last + 1) })
    }
    const now = paths(picked), all = now.includes(path) ? now.filter(p => p !== path) : [...now, path]
    // Bỏ chọn tệp cuối cùng thì vẫn giữ nó, để luôn có một tệp đang xem.
    setSel(all.length ? { path: all.includes(path) ? path : all.at(-1)!, staged, from: path, all } : alone)
  }
  const pickAll = (e: KeyboardEvent) => {
    if (!e.ctrlKey || e.key.toLowerCase() !== 'a' || e.target !== e.currentTarget || !file) return
    e.preventDefault()
    setSel({ path: file.path, staged: shown.staged, from: file.path, all: paths(rows.filter(r => alike(r, shown)).map(r => r.file)) })
  }

  const click = (run: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); run() }
  const marked = new Set(picked)
  const row = (f: FileChange, style: CSSProperties, isStaged: boolean, buttons?: ReactNode) => {
    const r = { file: f, staged: isStaged }, on = alike(r, shown) && marked.has(f)
    return (
      <div key={f.path} role="option" className="row group scroll-mt-8 pr-1.5" style={style} aria-selected={on} data-at={(on && f === file) || undefined}
        onClick={e => pick(r, e)} onContextMenu={e => { if (!on) pick(r); p.onMenu(e, p.menuOf(on ? picked : [f], isStaged)) }}>
        <Kind code={f.conflict ? 'U' : isStaged ? f.index : f.worktree} />
        <FilePath path={f.path} orig={isStaged ? f.orig : null} />
        {buttons ?? (
          <button type="button" aria-label={(isStaged ? t.unstageOne : t.stageOne)(f.path)} className="grid size-4 shrink-0 place-items-center bg-muted hover:bg-accent disabled:opacity-50"
            onClick={click(() => (isStaged ? p.onUnstage : p.onStage)([f.path]))}>{isStaged ? <Minus className="size-3.25" /> : <Plus className="size-3.25" />}</button>
        )}
      </div>
    )
  }

  // Có thể tới cả nghìn file: gõ nội dung commit không được vẽ lại danh sách và diff.
  const files = useMemo(() => {
    const at = file && !file.conflict ? shown.staged ? 'staged' : 'unstaged' : null
    return (
      <List className="h-full bg-background" aria-label={t.changedFiles} aria-multiselectable onKeyDownCapture={pickAll}>
        <Split id={p.bare ? 'staged-history' : 'staged'} vertical fixed={0} size={p.bare ? 110 : 240} min={56} rest={80}>
          <div className="h-full overflow-y-auto">
            <Head title={t.staged} count={staged.length}>
              <Button variant="outline" size="sm" disabled={!staged.length} onClick={() => p.onUnstage(paths(staged))}>{t.unstageAll}</Button>
              <Button variant="outline" size="sm" disabled={at !== 'staged'} onClick={() => p.onUnstage(paths(picked))}>{t.unstageSelected}</Button>
            </Head>
            <Rows items={staged} at={staged.indexOf(file)}>{(f, style) => row(f, style, true)}</Rows>
          </div>
          <div className="h-full overflow-y-auto">
            {conflicts.length > 0 && <>
              <Head title={t.conflicts} count={conflicts.length} accent="text-del" />
              <Rows items={conflicts} at={conflicts.indexOf(file)}>{(f, style) => row(f, style, false, <>
                <Button variant="ghost" size="sm" className="h-5" onClick={click(() => p.onEdit(f.path))}>{t.openFile}</Button>
                <Button variant="outline" size="sm" className="h-5" onClick={click(() => p.onStage([f.path]))}>{t.resolved}</Button>
              </>)}</Rows>
            </>}
            <Head title={t.unstaged} count={unstaged.length}>
              <Button variant="outline" size="sm" disabled={!unstaged.length} onClick={() => p.onStage(paths(unstaged))}>{t.stageAll}</Button>
              <Button variant="outline" size="sm" disabled={at !== 'unstaged'} onClick={() => p.onStage(paths(picked))}>{t.stageSelected}</Button>
            </Head>
            <Rows items={unstaged} at={unstaged.indexOf(file)}>{(f, style) => row(f, style, false)}</Rows>
          </div>
        </Split>
      </List>
    )
  }, [status, sel, sort, text])

  const hunk = (id: string, h: Hunk, lines: number[]) => {
    const n = lines.length
    // Đang chọn dòng thì nút sáng lên: nó chỉ còn làm với các dòng đó.
    const button = (op: HunkOp, label: string) => (
      <Button variant={op !== 'discard' && n > 0 ? 'default' : 'outline'} size="sm"
        onClick={() => p.onHunk(file!.path, id, h, lines, op)}>{label}</Button>
    )
    return shown!.staged ? button('unstage', t.unstagePart(n)) : <>{button('stage', t.stagePart(n))}{button('discard', t.discardPart(n))}</>
  }

  const pane = useMemo(() => {
    if (!file) return (
      <div className="grid h-full place-content-center gap-1 bg-background p-6 text-center">
        <p className="text-base">{t.noChanges}</p>
        <p className="max-w-72 text-muted-foreground">{t.noChangesHelp}</p>
      </div>
    )
    return (
      <div className="flex h-full flex-col bg-background">
        <div className="flex h-7.25 shrink-0 items-center gap-2 border-b bg-surface-2 pr-1.5 pl-1.5">
          <Kind code={file.conflict ? 'U' : shown.staged ? file.index : file.worktree} />
          <FilePath path={file.path} orig={shown.staged ? file.orig : null} />
          <Button variant="ghost" size="icon-sm" aria-label={t.actionsFor(file.path)} title={t.actionsFor(file.path)} onClick={e => p.onMenu(e, p.menuOf([file], shown.staged))}><Ellipsis /></Button>
        </div>
        <div className="min-h-0 flex-1">
          {/* Git chỉ ghi tên thư mục, không ghi từng file, khi đó là một repo khác. */}
          {file.untracked && file.nested ? <Note>{t.nested}</Note> : <DiffView id={`${shown.staged} ${file.path}`} load={load} actions={hunk}
            sides={{ path: file.path, names: file.conflict ? [t.mine, t.theirs] : undefined, load: image }} />}
        </div>
      </div>
    )
  }, [status, sel, sort, text])

  const top = (
    <div className="flex h-full flex-col">
      <div className="flex h-7.5 shrink-0 items-center justify-between gap-2 border-b bg-surface-2 px-0.5">
        {menu}<SearchBox className="w-62.5 min-w-24" value={query} onChange={setQuery} />
      </div>
      <div className="min-h-0 flex-1">
        <Split id="changes" fixed={0} size={532} min={280} rest={320}>
          {files}
          {pane}
        </Split>
      </div>
    </div>
  )
  return (
    <div className="flex h-full flex-col">
      {status.state && <StateBar status={status} conflicts={status.files.filter(f => f.conflict).length} onStep={p.onStep} />}
      <div className="min-h-0 flex-1">
        {/* Bố cục Sourcetree: trên chia Tệp | Diff, dưới là khung Ghi trải hết chiều ngang. */}
        {p.bare || (status.state && status.state !== 'merge') ? top : <Split id="commit" vertical fixed={1} size={130} min={116} rest={200}>{top}<CommitBox {...p} ready={ready} /></Split>}
      </div>
    </div>
  )
}
