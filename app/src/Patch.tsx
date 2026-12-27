import { open, save } from '@tauri-apps/plugin-dialog'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { api, PAGE, type Commit, type FileChange, type PatchUse } from './api'
import { Check, Close, Err, Line, Modal, Pick, useWork } from './Dialogs'
import { t } from './text'
import { gitDate, Rows } from './ui'

const FILTERS = [{ name: 'Patch', extensions: ['patch', 'diff'] }]

/** Tệp chỉ chọn qua hộp của Windows: lúc ghi thì hộp đó hỏi trước khi đè lên tệp có sẵn. */
const PathLine = ({ label, path, onBrowse }: { label: string; path: string; onBrowse: () => void }) => (
  <Line label={label}><Input aria-label={label} readOnly value={path} title={path} /><Button type="button" variant="outline" onClick={onBrowse}>{t.browse}</Button></Line>
)

const ROW = 'flex h-6 items-center gap-2 px-2'
const toggle = (list: Set<string>, one: string, on: boolean) => { const next = new Set(list); if (on) next.add(one); else next.delete(one); return next }

/** `commits` xếp mới nhất trước. `commit`: mở ở phần bản ghi và chọn sẵn bản ghi này. */
export function CreatePatchDialog({ repo, files, commits, commit, onDone, onClose }: {
  repo: string; files: FileChange[]; commits: Commit[]; commit?: Commit; onDone: () => void; onClose: () => void
}) {
  const able = files.filter(f => !f.untracked || !f.nested)
  const shown = commits.slice(0, PAGE), log = commit && !shown.includes(commit) ? [...shown, commit] : shown
  const [byCommit, setByCommit] = useState(!!commit)
  const [paths, setPaths] = useState(() => new Set(able.map(f => f.path)))
  const [ids, setIds] = useState(() => new Set(commit && [commit.id]))
  const [each, setEach] = useState(false)
  const [file, setFile] = useState('')
  const { work, failure, start } = useWork()
  const what = byCommit ? log.map(c => c.id).filter(id => ids.has(id)).reverse() : able.map(f => f.path).filter(path => paths.has(path))
  const ready = what.length > 0 && file && !work
  const create = async () => {
    await api.createPatch(repo, file, { from: byCommit ? 'commits' : 'files', what }, byCommit && each)
    onDone()
  }
  const tab = (commits: boolean, label: string) => (
    <button type="button" role="tab" aria-selected={byCommit === commits} onClick={() => setByCommit(commits)}
      className={cn('h-7 border-b-2 px-3', byCommit === commits ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{label}</button>
  )
  return (
    <Modal wide title={t.patchTitle} onClose={onClose} onSubmit={() => { if (ready) start(t.loading, create) }}>
      <div>
        <div role="tablist" className="flex">{tab(false, t.workingChanges)}{tab(true, t.logTab)}</div>
        <div role="group" aria-label={byCommit ? t.commitList : t.filesToPick} className="h-[45vh] overflow-y-auto border">
          {byCommit ? <Rows key="commits" items={log} at={-1}>{(c, style) => (
            <label key={c.id} className={cn(ROW, 'hover:bg-hover', c.parents.length > 1 && 'opacity-50')} style={style}>
              <Checkbox checked={ids.has(c.id)} disabled={c.parents.length > 1} onCheckedChange={on => setIds(all => toggle(all, c.id, on))} />
              <span className="min-w-0 flex-1 truncate" title={c.subject}>{c.subject}</span><span className="text-muted-foreground">{gitDate(c.date)}</span><span className="w-15">{c.id.slice(0, 7)}</span>
            </label>
          )}</Rows> : <Rows key="files" items={able} at={-1}>{(f, style) => (
            <label key={f.path} className={cn(ROW, 'hover:bg-hover')} style={style}>
              <Checkbox checked={paths.has(f.path)} onCheckedChange={on => setPaths(all => toggle(all, f.path, on))} /><span className="truncate" title={f.path}>{f.path}</span>
            </label>
          )}</Rows>}
        </div>
      </div>
      {byCommit && <Check checked={each} onChange={setEach}>{t.eachCommit}</Check>}
      <PathLine label={t.patchFile} path={file} onBrowse={async () => setFile(await save({ title: t.patchTitle, filters: FILTERS }) ?? file)} />
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.createPatchRun}</Button></DialogFooter>
    </Modal>
  )
}

export function ApplyPatchDialog({ repo, onDone, onClose }: { repo: string; onDone: () => void; onClose: () => void }) {
  const [file, setFile] = useState('')
  /** Chưa rõ là loại gì thì rỗng. */
  const [hasCommit, setHasCommit] = useState<boolean | null>(null)
  const [how, setHow] = useState<PatchUse>({ mode: 'files', dry: false, strip: 1, base: '' })
  const [fits, setFits] = useState(false)
  const { work, failure, start } = useWork()
  const ready = hasCommit !== null && !work
  const change = (to: Partial<PatchUse>) => { setHow({ ...how, ...to }); setFits(false) }
  const dry = how.dry && how.mode !== 'commit'
  const browse = async () => {
    const path = await open({ title: t.applyTitle, filters: [...FILTERS, { name: t.allFiles, extensions: ['*'] }] })
    if (!path) return
    setFile(path)
    setHasCommit(null)
    change({ mode: 'files' })
    start(t.loading, async () => setHasCommit(await api.patchHasCommit(repo, path)))
  }
  const apply = async () => {
    setFits(false)
    await api.applyPatch(repo, file, { ...how, dry, base: how.base.trim() })
    if (dry) setFits(true)
    else onDone()
  }
  const modes = (['files', 'index', 'commit'] as const).filter(m => m !== 'commit' || hasCommit)
  return (
    <Modal wide title={t.applyTitle} onClose={onClose} onSubmit={() => { if (ready) start(t.loading, apply) }}>
      <PathLine label={t.fileName} path={file} onBrowse={browse} />
      {hasCommit !== null && <p className="-mt-2 ml-38 text-muted-foreground">{hasCommit ? t.hasCommits : t.noCommitsIn}</p>}
      <Line label={t.patchMode}><Pick label={t.patchMode} value={t.patchModes[how.mode]} list={modes.map(m => t.patchModes[m])} onChange={v => change({ mode: modes.find(m => t.patchModes[m] === v) })} /></Line>
      <div className="ml-38"><Check checked={dry} disabled={how.mode === 'commit'} onChange={dry => change({ dry })}>{t.dryRun}</Check></div>
      <Line label={t.basePath}><Input aria-label={t.basePath} value={how.base} onChange={e => change({ base: e.target.value })} /></Line>
      <Line label={t.strip}><Input aria-label={t.strip} type="number" min={0} className="w-20" value={how.strip} onChange={e => change({ strip: Math.max(0, e.target.valueAsNumber || 0) })} /></Line>
      {fits && <p role="status" className="rounded-md bg-add-soft p-2 text-add">{t.patchFits}</p>}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.ok}</Button></DialogFooter>
    </Modal>
  )
}
