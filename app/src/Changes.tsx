import { Undo2 } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { api, type FileChange, type HunkOp, type Status, type Step } from './api'
import { DiffView } from './DiffView'
import { FilePath, Letter, List, Split } from './ui'

export interface Draft { text: string; amend: boolean; pushed: boolean }

interface Props {
  repo: string
  status: Status
  draft: Draft | undefined
  onDraft: (d: Draft) => void
  onAmend: (on: boolean) => void
  onStage: (paths: string[]) => void
  onUnstage: (paths: string[]) => void
  onDiscard: (files: FileChange[]) => void
  onHunk: (path: string, id: string, op: HunkOp, title: string) => void
  onEdit: (path: string) => void
  onStep: (step: Step) => void
  onCommit: (message: string, amend: boolean) => void
}

/** Thao tác Git đang dở: nói rõ đang ở đâu và bước tiếp theo là gì. */
function StateBar({ status, conflicts, onStep }: { status: Status; conflicts: number; onStep: (step: Step) => void }) {
  const { state, rebasing, step, files } = status
  const merge = state === 'merge'
  const next = conflicts ? `Còn ${conflicts} file xung đột: mở file để sửa, xong thì bấm Đã xử lý.`
    : merge ? 'Đã hết xung đột, commit để kết thúc.'
    : files.length ? 'Đã hết xung đột, bấm Tiếp tục.'
    : 'Commit này không còn thay đổi nào để thêm, bấm Bỏ qua.'
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-warn-soft px-4 py-2 text-warn">
      <p className="min-w-0 flex-1">
        <b className="font-semibold">Đang {state} dở{rebasing && ` nhánh ${rebasing}`}{step && ` (bước ${step[0]}/${step[1]})`}.</b> {next}
      </p>
      <Button variant="outline" onClick={() => onStep('abort')}>Hủy {state}…</Button>
      {!merge && <Button variant="outline" onClick={() => onStep('skip')}>Bỏ qua commit này{files.length > 0 && '…'}</Button>}
      {!merge && <Button disabled={conflicts > 0 || !files.length} onClick={() => onStep('continue')}>Tiếp tục</Button>}
    </div>
  )
}

function CommitBox({ status, draft, ready, onDraft, onAmend, onCommit }: Pick<Props, 'status' | 'draft' | 'onDraft' | 'onAmend' | 'onCommit'> & { ready: boolean }) {
  const text = draft?.text ?? status.mergeMsg ?? ''
  const amend = draft?.amend ?? false
  const can = text.trim() !== '' && (ready || amend)
  return (
    <form className="flex h-full flex-col gap-2 bg-sidebar p-3" onSubmit={e => { e.preventDefault(); if (can) onCommit(text, amend) }}>
      <Textarea className="min-h-0 flex-1 bg-background text-xs [field-sizing:fixed]" placeholder="Nội dung commit" aria-label="Nội dung commit" value={text}
        onChange={e => onDraft({ pushed: false, ...draft, amend, text: e.target.value })}
        onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) e.currentTarget.form!.requestSubmit() }} />
      {amend && draft?.pushed && <p className="text-[12px] text-warn">Commit này đã được push. Sửa xong thì phải force push.</p>}
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2" title="Sửa commit cuối thay vì tạo commit mới">
          <Checkbox checked={amend} disabled={!status.oid || !!status.state} onCheckedChange={onAmend} />Amend
        </label>
        <Button type="submit" size="lg" className="ml-auto min-w-0 shrink" title="Ctrl+Enter" disabled={!can}>
          <span className="truncate">Commit{status.branch && ` vào ${status.branch}`}</span>
        </Button>
      </div>
    </form>
  )
}

const paths = (files: FileChange[]) => files.map(f => f.path)

const Head = ({ title, count, children }: { title: string; count: number; children?: ReactNode }) => (
  <div className="sticky top-0 z-10 flex h-9 items-center gap-1 bg-background px-2 pt-1">
    <span className="flex-1 truncate font-semibold">{title} <span className="ml-0.5 font-normal text-muted-foreground tabular-nums">{count}</span></span>{children}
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
      {!f.conflict && <Checkbox checked={isStaged} aria-label={`${isStaged ? 'Bỏ stage' : 'Stage'} ${f.path}`}
        onClick={e => e.stopPropagation()} onCheckedChange={() => (isStaged ? p.onUnstage : p.onStage)([f.path])} />}
      <FilePath path={f.path} orig={isStaged ? f.orig : null} />
      {buttons}
      <Letter code={f.conflict ? 'U' : isStaged ? f.index : f.worktree} />
    </div>
  )
  const click = (run: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); run() }

  // Có thể tới cả nghìn file: gõ nội dung commit không được vẽ lại danh sách và diff.
  const files = useMemo(() => (
    <List className="h-full overflow-y-auto px-2 pb-2" aria-label="File thay đổi">
      {conflicts.length > 0 && <>
        <Head title="Xung đột" count={conflicts.length} />
        {conflicts.map(f => row(f, false, <>
          <Button variant="ghost" size="sm" onClick={click(() => p.onEdit(f.path))}>Mở file</Button>
          <Button variant="outline" size="sm" onClick={click(() => p.onStage([f.path]))}>Đã xử lý</Button>
        </>))}
      </>}
      <Head title="Đã stage" count={staged.length}>
        {staged.length > 0 && <Button variant="ghost" size="sm" onClick={() => p.onUnstage(paths(staged))}>Bỏ stage tất cả</Button>}
      </Head>
      {staged.map(f => row(f, true, null))}
      <Head title="Chưa stage" count={unstaged.length}>
        {unstaged.length > 0 && <>
          <Button variant="ghost" size="sm" onClick={() => p.onDiscard(unstaged)}>Bỏ thay đổi…</Button>
          <Button variant="ghost" size="sm" onClick={() => p.onStage(paths(unstaged))}>Stage tất cả</Button>
        </>}
      </Head>
      {unstaged.map(f => row(f, false, (
        <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0" title="Bỏ thay đổi…"
          aria-label={`Bỏ thay đổi ${f.path}`} onClick={click(() => p.onDiscard([f]))}><Undo2 /></Button>
      )))}
    </List>
  ), [status, sel])

  const hunk = (id: string, title: string) => {
    const act = (op: HunkOp) => () => p.onHunk(file!.path, id, op, title)
    return shown!.staged ? <Button variant="outline" size="sm" onClick={act('unstage')}>Bỏ stage đoạn</Button> : <>
      <Button variant="ghost" size="sm" onClick={act('discard')}>Bỏ đoạn…</Button>
      <Button variant="outline" size="sm" onClick={act('stage')}>Stage đoạn</Button>
    </>
  }

  const pane = useMemo(() => file ? (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <FilePath path={file.path} orig={shown.staged ? file.orig : null} />
        {file.conflict ? <>
          <Button variant="ghost" onClick={() => p.onEdit(file.path)}>Mở file</Button>
          <Button variant="outline" onClick={() => p.onStage([file.path])}>Đã xử lý</Button>
        </> : shown.staged ? <Button variant="outline" onClick={() => p.onUnstage([file.path])}>Bỏ stage file</Button> : <>
          <Button variant="ghost" onClick={() => p.onDiscard([file])}>Bỏ thay đổi…</Button>
          <Button variant="outline" onClick={() => p.onStage([file.path])}>Stage file</Button>
        </>}
      </div>
      <div className="min-h-0 flex-1"><DiffView id={`${shown.staged} ${file.path}`} load={load} actions={hunk} /></div>
    </div>
  ) : (
    <div className="grid h-full place-content-center gap-1 p-6 text-center">
      <p className="text-sm font-semibold">Không có thay đổi nào</p>
      <p className="text-muted-foreground">Sửa file trong repo rồi quay lại đây để commit.</p>
    </div>
  ), [status, sel])

  const commitBox = <CommitBox {...p} ready={!conflicts.length && (staged.length > 0 || status.state === 'merge')} />
  return (
    <div className="flex h-full flex-col">
      {status.state && <StateBar status={status} conflicts={conflicts.length} onStep={p.onStep} />}
      <div className="min-h-0 flex-1">
        <Split id="changes" fixed={0} size={400} min={300}>
          {/* Rebase, cherry-pick, revert tự commit khi bấm Tiếp tục. */}
          {status.state && status.state !== 'merge' ? files : <Split id="commit" vertical fixed={1} size={190} min={130}>{files}{commitBox}</Split>}
          {pane}
        </Split>
      </div>
    </div>
  )
}
