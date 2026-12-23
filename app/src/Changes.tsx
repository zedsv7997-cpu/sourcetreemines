import { AlertTriangle, CheckCircle2, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  /** Đổi số này để đưa con trỏ vào ô nhập nội dung bản ghi (khi bấm nút Ghi trên thanh công cụ). */
  focusCommit?: number
}

const DANGER_GHOST = 'text-del/85 hover:bg-del-soft hover:text-del'

/** Thao tác Git đang dở: nói rõ đang ở đâu và bước tiếp theo là gì. */
function StateBar({ status, conflicts, onStep }: { status: Status; conflicts: number; onStep: (step: Step) => void }) {
  const { state, rebasing, step, files } = status
  const merge = state === 'merge'
  // Chỉ phần đã stage mới vào commit; file chưa theo dõi hay chưa stage không giúp đi tiếp được.
  const staged = files.some(f => f.index !== ' ')
  const next = conflicts ? t.conflictsLeft(conflicts) : merge ? t.mergeReady : staged ? t.resumeReady : t.nothingToAdd
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b bg-warn-soft px-4 py-2.5 text-warn">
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

/** Khung Ghi bản ghi trải ngang toàn bộ đáy màn hình giống Sourcetree. */
function CommitBox({ status, draft, ready, stagedCount, focusCommit, onDraft, onAmend, onCommit }: Pick<Props, 'status' | 'draft' | 'focusCommit' | 'onDraft' | 'onAmend' | 'onCommit'> & { ready: boolean; stagedCount: number }) {
  const text = draft?.text ?? status.mergeMsg ?? ''
  const amend = draft?.amend ?? false
  const can = text.trim() !== '' && (ready || amend)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (focusCommit) box.current?.focus() }, [focusCommit])
  return (
    <form className="flex h-full gap-3 bg-surface-2 p-3" onSubmit={e => { e.preventDefault(); if (can) onCommit(text, amend) }}>
      <div className="flex min-w-0 flex-1 flex-col rounded-lg border bg-background p-2.5 shadow-2xs transition-all focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15">
        <textarea ref={box} className="min-h-0 flex-1 resize-none bg-transparent leading-5 outline-none placeholder:text-faint"
          placeholder={t.messagePlaceholder} aria-label={t.message} value={text}
          onChange={e => onDraft({ pushed: false, ...draft, amend, text: e.target.value })}
          onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) e.currentTarget.form!.requestSubmit() }} />
        {amend && draft?.pushed && <p className="mt-1.5 rounded-md bg-warn-soft px-2 py-1 text-[12px] text-warn">{t.amendPushed}</p>}
      </div>
      <div className="flex w-52 shrink-0 flex-col justify-between gap-2">
        <div className="space-y-2">
          {!amend && status.state !== 'merge' && (
            <p className={cn('truncate rounded-md px-2 py-1 text-[12px] font-medium', stagedCount > 0 ? 'bg-add-soft text-add' : 'bg-muted/70 text-faint')}>
              {stagedCount > 0 ? t.readyToCommit(stagedCount) : t.needStaged}
            </p>
          )}
          <label className="flex cursor-pointer items-center gap-2 px-0.5 text-muted-foreground transition-colors hover:text-foreground" title={t.amendTitle}>
            <Checkbox checked={amend} disabled={!status.oid || !!status.state} onCheckedChange={onAmend} />{t.amend}
          </label>
        </div>
        <Button type="submit" size="lg" className="w-full rounded-lg" title="Ctrl+Enter" disabled={!can}>
          <span className="truncate">{t.commitTo(status.branch)}</span>
        </Button>
      </div>
    </form>
  )
}

const paths = (files: FileChange[]) => files.map(f => f.path)

const Head = ({ title, count, accent, children }: { title: string; count: number; accent?: string; children?: ReactNode }) => (
  <div className="sticky top-0 z-10 flex h-9 items-center gap-1 border-b bg-surface-2/90 pr-2 pl-3.5 backdrop-blur-xs not-first:border-t">
    <span className={cn('flex-1 truncate text-[11.5px] font-semibold tracking-wide uppercase', accent ?? 'text-muted-foreground')}>
      {title} <span className="ml-1 rounded-full bg-muted px-1.75 py-0.25 text-[11px] font-semibold text-foreground tabular-nums">{count}</span>
    </span>
    {children}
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
    () => api.diffFile(repo, file!, shown!.staged),
    // status đổi nghĩa là vừa làm mới: đọc lại diff.
    [repo, file?.path, shown?.staged, status],
  )

  const row = (f: FileChange, isStaged: boolean, buttons: ReactNode) => (
    <div key={f.path} role="option" className="row group h-8 scroll-mt-10 px-3" aria-selected={file?.path === f.path && shown.staged === isStaged}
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
    <List className="h-full overflow-y-auto bg-background pb-2" aria-label={t.changedFiles}>
      {conflicts.length > 0 && <>
        <Head title={t.conflicts} count={conflicts.length} accent="text-del" />
        {conflicts.map(f => row(f, false, <>
          <Button variant="ghost" size="sm" onClick={click(() => p.onEdit(f.path))}>{t.openFile}</Button>
          <Button variant="outline" size="sm" onClick={click(() => p.onStage([f.path]))}>{t.resolved}</Button>
        </>))}
      </>}
      <Head title={t.staged} count={staged.length} accent={staged.length > 0 ? 'text-add' : undefined}>
        {staged.length > 0 && <Button variant="ghost" size="sm" onClick={() => p.onUnstage(paths(staged))}>{t.unstageAll}</Button>}
      </Head>
      {staged.length === 0 && unstaged.length > 0 && conflicts.length === 0 && (
        <p className="mx-3 my-2 rounded-lg border border-dashed bg-surface-2/60 px-3 py-2 text-[12px] text-muted-foreground">{t.stagedHint}</p>
      )}
      {staged.map(f => row(f, true, null))}
      <Head title={t.unstaged} count={unstaged.length}>
        {unstaged.length > 0 && <>
          <Button variant="ghost" size="sm" className={DANGER_GHOST} onClick={() => p.onDiscard(unstaged)}>{t.discard}</Button>
          <Button variant="ghost" size="sm" onClick={() => p.onStage(paths(unstaged))}>{t.stageAll}</Button>
        </>}
      </Head>
      {unstaged.map(f => row(f, false, (
        <Button variant="ghost" size="icon-sm" className={cn('opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0', DANGER_GHOST)} title={t.discard}
          aria-label={t.discardOne(f.path)} onClick={click(() => p.onDiscard([f]))}><Undo2 /></Button>
      )))}
    </List>
  ), [status, sel])

  const hunk = (id: string, h: Hunk, lines: number[]) => {
    const n = lines.length
    // Đang chọn dòng thì nút sáng lên: nó chỉ còn làm với các dòng đó.
    const button = (op: HunkOp, label: string) => (
      <Button variant={n > 0 && op !== 'discard' ? 'default' : 'ghost'} size="sm"
        className={cn(op === 'discard' && DANGER_GHOST)}
        title={n ? undefined : t.lineHelp} onClick={() => p.onHunk(file!.path, id, h, lines, op)}>{label}</Button>
    )
    return shown!.staged ? button('unstage', t.unstagePart(n)) : <>{button('discard', t.discardPart(n))}{button('stage', t.stagePart(n))}</>
  }

  const pane = useMemo(() => {
    if (!file) return (
      <div className="grid h-full place-content-center place-items-center gap-2.5 bg-surface-2/30 p-6 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-add-soft text-add shadow-2xs" aria-hidden><CheckCircle2 className="size-5.5" /></span>
        <p className="text-sm font-semibold">{t.noChanges}</p>
        <p className="max-w-72 text-muted-foreground">{t.noChangesHelp}</p>
      </div>
    )
    const cut = file.path.lastIndexOf('/', file.path.length - 2) + 1
    const fileName = file.path.slice(cut)
    const dir = shown.staged && file.orig ? t.fromPath(file.orig) : file.path.slice(0, Math.max(0, cut - 1))
    return (
      <div className="flex h-full flex-col bg-surface-2/35">
        <div className="flex min-h-12 shrink-0 items-center gap-3 border-b bg-background px-4 py-1.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                file.conflict ? 'bg-del-soft text-del' : shown.staged ? 'bg-add-soft text-add' : 'bg-muted text-muted-foreground')}>
                {file.conflict ? t.conflicts : shown.staged ? t.staged : t.unstaged}
              </span>
              <span className="truncate text-sm font-semibold" title={file.path}>{fileName}</span>
            </div>
            {dir && <p className="mt-0.5 truncate text-[12px] text-faint" title={shown.staged && file.orig ? `${file.orig} → ${file.path}` : file.path}>{dir}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {file.conflict ? <>
              <Button variant="ghost" size="sm" onClick={() => p.onEdit(file.path)}>{t.openFile}</Button>
              <Button variant="outline" size="sm" onClick={() => p.onStage([file.path])}>{t.resolved}</Button>
            </> : shown.staged ? <Button variant="outline" size="sm" onClick={() => p.onUnstage([file.path])}>{t.unstageFile}</Button> : <>
              <Button variant="ghost" size="sm" className={DANGER_GHOST} onClick={() => p.onDiscard([file])}>{t.discard}</Button>
              <Button variant="outline" size="sm" onClick={() => p.onStage([file.path])}>{t.stageFile}</Button>
            </>}
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {/* Git chỉ ghi tên thư mục, không ghi từng file, khi đó là một repo khác. */}
          {file.untracked && file.path.endsWith('/') ? <Note>{t.nested}</Note> : <DiffView id={`${shown.staged} ${file.path}`} load={load} actions={hunk} />}
        </div>
      </div>
    )
  }, [status, sel])

  const top = (
    <Split id="changes" fixed={0} size={360} min={280} rest={320}>
      {files}
      {pane}
    </Split>
  )
  const commitBox = <CommitBox {...p} stagedCount={staged.length} ready={!conflicts.length && (staged.length > 0 || status.state === 'merge')} />
  return (
    <div className="flex h-full flex-col">
      {status.state && <StateBar status={status} conflicts={conflicts.length} onStep={p.onStep} />}
      <div className="min-h-0 flex-1">
        {/* Bố cục Sourcetree: trên chia Tệp | Diff, dưới là khung Ghi trải hết chiều ngang. */}
        {status.state && status.state !== 'merge' ? top : <Split id="commit" vertical fixed={1} size={132} min={108} rest={200}>{top}{commitBox}</Split>}
      </div>
    </div>
  )
}
