import { useMemo, useState, type ReactNode } from 'react'
import { api, type FileChange, type Status } from './api'
import { Diff } from './DiffView'
import { FilePath, Letter } from './ui'

export interface Draft { text: string; amend: boolean; pushed: boolean }

interface Props {
  repo: string
  status: Status
  draft: Draft | undefined
  onDraft: (d: Draft | undefined) => void
  onAmend: (on: boolean) => void
  onStage: (paths: string[]) => void
  onUnstage: (paths: string[]) => void
  onDiscard: (files: FileChange[]) => void
  onEdit: (path: string) => void
  onAbort: () => void
  onCommit: (message: string, amend: boolean) => void
}

const paths = (files: FileChange[]) => files.map(f => f.path)

export function Changes(p: Props) {
  const { repo, status } = p
  const [sel, setSel] = useState<{ path: string; staged: boolean } | null>(null)
  const conflicts = status.files.filter(f => f.conflict)
  const staged = status.files.filter(f => !f.conflict && f.index !== ' ')
  const unstaged = status.files.filter(f => !f.conflict && f.worktree !== ' ')

  const shown = sel && (sel.staged ? staged : [...conflicts, ...unstaged]).some(f => f.path === sel.path) ? sel : null
  const load = useMemo(
    () => shown && (() => api.diffFile(repo, shown.path, shown.staged)),
    // status đổi nghĩa là vừa làm mới: đọc lại diff.
    [repo, shown?.path, shown?.staged, status],
  )

  const text = p.draft?.text ?? status.mergeMsg ?? ''
  const amend = p.draft?.amend ?? false
  const canCommit = text.trim() !== '' && !conflicts.length && (staged.length > 0 || amend || status.state === 'merge')

  const row = (f: FileChange, isStaged: boolean, buttons: ReactNode) => (
    <div key={f.path} role="option" className="row group" aria-selected={shown?.path === f.path && shown.staged === isStaged}
      onClick={() => setSel({ path: f.path, staged: isStaged })}>
      {!f.conflict && <input type="checkbox" checked={isStaged} aria-label={`${isStaged ? 'Bỏ stage' : 'Stage'} ${f.path}`}
        onClick={e => e.stopPropagation()} onChange={() => (isStaged ? p.onUnstage : p.onStage)([f.path])} />}
      <Letter code={f.conflict ? 'U' : isStaged ? f.index : f.worktree} />
      <FilePath path={f.path} orig={isStaged ? f.orig : null} />
      {buttons}
    </div>
  )
  const hidden = 'btn-text opacity-0 group-hover:opacity-100 focus:opacity-100'

  return (
    <div className="flex flex-col flex-1 min-w-0">
      {status.state && (
        <div className="flex items-center gap-3 px-3 py-2 bg-warn-soft text-warn border-b border-line">
          {status.state === 'merge' ? <>
            <span className="flex-1">
              {conflicts.length ? `Đang merge dở: còn ${conflicts.length} file xung đột. Sửa file rồi đánh dấu đã xử lý.` : 'Đang merge dở: đã hết xung đột, commit để kết thúc.'}
            </span>
            <button className="btn" onClick={p.onAbort}>Hủy merge</button>
          </> : <span>Repo đang {status.state} dở. App chưa hỗ trợ thao tác này, hãy hoàn tất ở terminal.</span>}
        </div>
      )}
      <div className="flex flex-1 min-h-0">
        <div className="w-[38%] min-w-64 border-r border-line flex flex-col min-h-0 overflow-y-auto" role="listbox" aria-label="File thay đổi">
          {conflicts.length > 0 && <>
            <div className="head text-del">Xung đột ({conflicts.length})</div>
            {conflicts.map(f => row(f, false, <>
              <button className="btn-text" onClick={e => { e.stopPropagation(); p.onEdit(f.path) }}>Mở file</button>
              <button className="btn-text" onClick={e => { e.stopPropagation(); p.onStage([f.path]) }}>Đã xử lý</button>
            </>))}
          </>}
          <div className="head">
            <span className="flex-1">Đã stage ({staged.length})</span>
            <button className="btn-text font-normal" disabled={!staged.length} onClick={() => p.onUnstage(paths(staged))}>Bỏ stage tất cả</button>
          </div>
          {staged.map(f => row(f, true, null))}
          <div className="head border-t">
            <span className="flex-1">Chưa stage ({unstaged.length})</span>
            <button className="btn-text font-normal" disabled={!unstaged.length} onClick={() => p.onDiscard(unstaged)}>Bỏ thay đổi…</button>
            <button className="btn-text font-normal" disabled={!unstaged.length} onClick={() => p.onStage(paths(unstaged))}>Stage tất cả</button>
          </div>
          {unstaged.map(f => row(f, false,
            <button className={hidden} aria-label={`Bỏ thay đổi ${f.path}`} onClick={e => { e.stopPropagation(); p.onDiscard([f]) }}>Bỏ…</button>))}
          {!status.files.length && <p className="p-4 text-mute">Không có thay đổi nào.</p>}
        </div>
        <div className="flex-1 min-w-0 overflow-hidden"><Diff load={load} /></div>
      </div>
      <form className="border-t border-line bg-panel p-3 flex flex-col gap-2" onSubmit={e => { e.preventDefault(); if (canCommit) p.onCommit(text, amend) }}>
        <textarea rows={3} className="resize-none w-full" placeholder="Nội dung commit" aria-label="Nội dung commit" value={text}
          onChange={e => p.onDraft({ pushed: false, ...p.draft, amend, text: e.target.value })}
          onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) e.currentTarget.form!.requestSubmit() }} />
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={amend} disabled={!status.oid || !!status.state} onChange={e => p.onAmend(e.target.checked)} />
            Amend (sửa commit cuối)
          </label>
          {amend && p.draft?.pushed && <span className="text-warn">Commit này đã được push. Sửa xong sẽ không push thường được nữa.</span>}
          <button className="btn btn-main ml-auto" disabled={!canCommit}>Commit{status.branch ? ` vào ${status.branch}` : ''}</button>
        </div>
      </form>
    </div>
  )
}
