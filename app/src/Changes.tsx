import { Undo2 } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import { api, type FileChange, type HunkOp, type Status, type Step } from './api'
import type { Hunk } from './diff'
import { DiffView, Note } from './DiffView'
import { t } from './text'
import { FilePath, Kind, List, Split } from './ui'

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
  onDiscard: (files: FileChange[]) => void
  onHunk: (path: string, id: string, h: Hunk, lines: number[], op: HunkOp) => void
  onEdit: (path: string) => void
  onStep: (step: Step) => void
  onCommit: (message: string, amend: boolean) => void
}

/** Thao tác Git đang dở: nói rõ đang ở đâu và bước tiếp theo là gì. */
function StateBar({ status, conflicts, onStep }: { status: Status; conflicts: number; onStep: (step: Step) => void }) {
  const { state, rebasing, step, files } = status
  const merge = state === 'merge'
  // Chỉ phần đã stage mới vào commit; file chưa theo dõi hay chưa stage không giúp đi tiếp được.
  const staged = files.some(f => f.index !== ' ')
  const next = conflicts ? t.conflictsLeft(conflicts) : merge ? t.mergeReady : staged ? t.resumeReady : t.nothingToAdd
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-warn-soft px-4 py-2 text-warn">
      <p className="min-w-0 flex-1">
        <b className="font-semibold">{t.inProgress(state!, rebasing, step)}</b> {next}
      </p>
      <Button variant="outline" onClick={() => onStep('abort')}>{t.abort(state!)}</Button>
      {!merge && <Button variant="outline" onClick={() => onStep('skip')}>{t.skip}{files.some(f => !f.untracked) && '…'}</Button>}
      {!merge && <Button disabled={conflicts > 0 || !staged} onClick={() => onStep('continue')}>{t.resume}</Button>}
    </div>
  )
}

function CommitBox({ status, draft, ready, onDraft, onAmend, onCommit }: Pick<Props, 'status' | 'draft' | 'onDraft' | 'onAmend' | 'onCommit'> & { ready: boolean }) {
  const text = draft?.text ?? status.mergeMsg ?? ''
  const amend = draft?.amend ?? false
  const can = text.trim() !== '' && (ready || amend)
  return (
    <form className="flex h-full flex-col" onSubmit={e => { e.preventDefault(); if (can) onCommit(text, amend) }}>
      <textarea className="min-h-0 flex-1 resize-none bg-transparent px-3.5 pt-3 leading-5 outline-none placeholder:text-faint" placeholder={t.message} aria-label={t.message} value={text}
        onChange={e => onDraft({ pushed: false, ...draft, amend, text: e.target.value })}
        onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) e.currentTarget.form!.requestSubmit() }} />
      {amend && draft?.pushed && <p className="px-3.5 pt-2 text-[12px] text-warn">{t.amendPushed}</p>}
      <div className="flex items-center gap-3 py-2.5 pr-2.5 pl-3.5">
        <label className="flex shrink-0 items-center gap-2.25 text-muted-foreground" title={t.amendTitle}>
          <Checkbox checked={amend} disabled={!status.oid || !!status.state} onCheckedChange={onAmend} />{t.amend}
        </label>
        <Button type="submit" size="lg" className="ml-auto min-w-0 shrink px-3.75" title="Ctrl+Enter" disabled={!can}>
          <span className="truncate">{t.commitTo(status.branch)}</span>
        </Button>
      </div>
    </form>
  )
}

const paths = (files: FileChange[]) => files.map(f => f.path)

const Head = ({ title, count, children }: { title: string; count: number; children?: ReactNode }) => (
  <div className="sticky top-0 z-10 flex h-9 items-center bg-background pt-1 pr-1.5 pl-3.5 not-first:mt-2">
    <span className="flex-1 truncate font-semibold">{title} <span className="ml-0.5 font-normal text-faint tabular-nums">{count}</span></span>{children}
  </div>
)

export function Changes(p: Props) {
  const { repo, status } = p
  const [sel, setSel] = useState<{ path: string; staged: boolean } | null>(null)
  const conflicts = status.files.filter(f => f.conflict)
  const staged = status.files.filter(f => !f.conflict && f.index !== ' ')
  const unstaged = status.files.filter(f => !f.conflict && f.worktree !== ' ')

  // File vừa stage/bỏ stage thì theo nó sang danh sách kia; hết hẳn thì về file đầu.
  const rows = [...conflicts.map(file => ({ file, staged: false })), ...staged.map(file => ({ file, staged: true })), ...unstaged.map(file => ({ file, staged: false }))]
  const same = rows.filter(r => r.file.path === sel?.path)
  const shown = same.find(r => r.staged === sel?.staged) ?? same[0] ?? rows[0]
  const file = shown?.file
  const load = useCallback(
    () => api.diffFile(repo, file!.path, shown!.staged),
    // status đổi nghĩa là vừa làm mới: đọc lại diff.
    [repo, file?.path, shown?.staged, status],
  )

  const row = (f: FileChange, isStaged: boolean, buttons: ReactNode) => (
    <div key={f.path} role="option" className="row group scroll-mt-10" aria-selected={file?.path === f.path && shown.staged === isStaged}
      onClick={() => setSel({ path: f.path, staged: isStaged })}>
      {!f.conflict && <Checkbox checked={isStaged} aria-label={(isStaged ? t.unstageOne : t.stageOne)(f.path)}
        onClick={e => e.stopPropagation()} onCheckedChange={() => (isStaged ? p.onUnstage : p.onStage)([f.path])} />}
      <FilePath path={f.path} orig={isStaged ? f.orig : null} />
      {buttons}
      <Kind code={f.conflict ? 'U' : isStaged ? f.index : f.worktree} />
    </div>
  )
  const click = (run: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); run() }

  // Có thể tới cả nghìn file: gõ nội dung commit không được vẽ lại danh sách và diff.
  const files = useMemo(() => (
    <List className="h-full overflow-y-auto pb-2" aria-label={t.changedFiles}>
      {conflicts.length > 0 && <>
        <Head title={t.conflicts} count={conflicts.length} />
        {conflicts.map(f => row(f, false, <>
          <Button variant="ghost" size="sm" onClick={click(() => p.onEdit(f.path))}>{t.openFile}</Button>
          <Button variant="outline" size="sm" onClick={click(() => p.onStage([f.path]))}>{t.resolved}</Button>
        </>))}
      </>}
      <Head title={t.staged} count={staged.length}>
        {staged.length > 0 && <Button variant="ghost" size="sm" onClick={() => p.onUnstage(paths(staged))}>{t.unstageAll}</Button>}
      </Head>
      {staged.map(f => row(f, true, null))}
      <Head title={t.unstaged} count={unstaged.length}>
        {unstaged.length > 0 && <>
          <Button variant="ghost" size="sm" onClick={() => p.onDiscard(unstaged)}>{t.discard}</Button>
          <Button variant="ghost" size="sm" onClick={() => p.onStage(paths(unstaged))}>{t.stageAll}</Button>
        </>}
      </Head>
      {unstaged.map(f => row(f, false, (
        <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0" title={t.discard}
          aria-label={t.discardOne(f.path)} onClick={click(() => p.onDiscard([f]))}><Undo2 /></Button>
      )))}
    </List>
  ), [status, sel])

  const hunk = (id: string, h: Hunk, lines: number[]) => {
    const n = lines.length
    // Đang chọn dòng thì nút sáng lên: nó chỉ còn làm với các dòng đó.
    const button = (op: HunkOp, label: string) => (
      <Button variant="ghost" size="sm" className={cn(n > 0 && 'text-foreground')} title={n ? undefined : t.lineHelp} onClick={() => p.onHunk(file!.path, id, h, lines, op)}>{label}</Button>
    )
    return shown!.staged ? button('unstage', t.unstagePart(n)) : <>{button('discard', t.discardPart(n))}{button('stage', t.stagePart(n))}</>
  }

  const pane = useMemo(() => file ? (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center border-b pr-2 pl-4.5">
        <FilePath className="font-semibold" path={file.path} orig={shown.staged ? file.orig : null} />
        {file.conflict ? <>
          <Button variant="ghost" onClick={() => p.onEdit(file.path)}>{t.openFile}</Button>
          <Button variant="outline" onClick={() => p.onStage([file.path])}>{t.resolved}</Button>
        </> : shown.staged ? <Button variant="ghost" onClick={() => p.onUnstage([file.path])}>{t.unstageFile}</Button> : <>
          <Button variant="ghost" onClick={() => p.onDiscard([file])}>{t.discard}</Button>
          <Button variant="ghost" onClick={() => p.onStage([file.path])}>{t.stageFile}</Button>
        </>}
      </div>
      <div className="min-h-0 flex-1">
        {/* Git chỉ ghi tên thư mục, không ghi từng file, khi đó là một repo khác. */}
        {file.untracked && file.path.endsWith('/') ? <Note>{t.nested}</Note> : <DiffView id={`${shown.staged} ${file.path}`} load={load} actions={hunk} />}
      </div>
    </div>
  ) : (
    <div className="grid h-full place-content-center gap-1 p-6 text-center">
      <p className="text-sm font-semibold">{t.noChanges}</p>
      <p className="text-muted-foreground">{t.noChangesHelp}</p>
    </div>
  ), [status, sel])

  const commitBox = <CommitBox {...p} ready={!conflicts.length && (staged.length > 0 || status.state === 'merge')} />
  return (
    <div className="flex h-full flex-col">
      {status.state && <StateBar status={status} conflicts={conflicts.length} onStep={p.onStep} />}
      <div className="min-h-0 flex-1">
        <Split id="changes" fixed={0} size={350} min={300} rest={320}>
          {/* Rebase, cherry-pick, revert tự commit khi bấm Tiếp tục. */}
          {status.state && status.state !== 'merge' ? files : <Split id="commit" vertical fixed={1} size={168} min={130}>{files}{commitBox}</Split>}
          {pane}
        </Split>
      </div>
    </div>
  )
}
