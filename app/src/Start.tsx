import { FolderGit2, Globe, Pencil, RotateCw, SquareTerminal } from 'lucide-react'
import { useCallback, useEffect, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { api, type Status } from './api'
import { t } from './text'
import { BranchLabel, folder, List, SearchBox } from './ui'

const Tool = ({ icon, label, ...props }: { icon: ReactNode; label: string } & ComponentProps<'button'>) => (
  <button type="button" {...props} className="flex h-full items-center gap-2.5 px-3 hover:bg-hover disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-5 [&_svg]:stroke-[1.4]">{icon}{label}</button>
)

/** Trang của New tab như Sourcetree: danh sách kho trên máy, bấm đúp để mở. */
export function Start({ repos, onOpen, onMenu, onRemote, onTerminal }: {
  repos: string[]; onOpen: (path: string) => void; onMenu: (e: MouseEvent, path: string) => void
  onRemote: (path: string) => void; onTerminal: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [info, setInfo] = useState<Record<string, Status>>({})
  // Kho chưa tin hoặc đã mất thư mục thì chỉ thiếu nhánh và số tệp, mở ra mới báo.
  const load = useCallback(() => {
    for (const r of repos) api.status(r).then(s => setInfo(all => ({ ...all, [r]: s })), () => {})
  }, [repos])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'F5') load() }
    load()
    addEventListener('focus', load)
    addEventListener('keydown', key)
    return () => { removeEventListener('focus', load); removeEventListener('keydown', key) }
  }, [load])
  const shown = repos.filter(r => r.toLowerCase().includes(query.trim().toLowerCase()))
  const at = repos.find(r => r === picked)
  return (
    <main className="flex h-full flex-col bg-background">
      <div className="min-h-0 flex-1 overflow-y-auto px-13 pt-13 pb-6">
        <h1 className="text-[40px] leading-none font-light">{t.localRepos}</h1>
        <SearchBox className="mt-4.5 h-7.5 max-w-198 border-2 px-3 text-[14px]" value={query} onChange={setQuery} />
        {repos.length === 0 && <div className="mt-5 pl-5"><p className="text-[14px] font-semibold">{t.firstRepo}</p><p className="mt-1 text-muted-foreground">{t.firstRepoHelp}</p></div>}
        <List className="mt-2.5 max-w-198" aria-label={t.localRepos} onKeyUp={e => { if (e.key === 'Enter' && at) onOpen(at) }}>
          {shown.map(r => {
            const s = info[r], name = s?.branch ?? s?.rebasing
            return (
              <div key={r} role="option" aria-selected={r === at} className="row h-11.25 gap-2.5 pl-4.5" onClick={() => setPicked(r)} onDoubleClick={() => onOpen(r)} onContextMenu={e => onMenu(e, r)}>
                <span className="grid size-7.5 shrink-0 place-items-center rounded-full bg-primary-soft text-primary"><FolderGit2 className="size-4.5 stroke-[1.6]" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[13px]">
                    <b className="truncate font-semibold">{folder(r)}</b>
                    {s && s.files.length > 0 && <><span className="grid size-3.75 place-items-center bg-primary-soft text-primary"><Pencil className="size-2.5" aria-hidden /></span>{s.files.length}</>}
                  </p>
                  <p className="mt-0.5 flex items-center gap-2 text-faint">{name && <BranchLabel name={name} />}<span className="truncate">{r.replaceAll('/', '\\')}</span></p>
                </div>
              </div>
            )
          })}
        </List>
      </div>
      <div className={cn('flex h-12 shrink-0 items-center border-t bg-surface-2 px-10', 'text-[13px]')}>
        <Tool icon={<RotateCw aria-hidden />} label={t.refresh} onClick={load} />
        <span className="mx-2 h-7 border-l" aria-hidden />
        <Tool icon={<Globe aria-hidden />} label={t.viewRemote} disabled={!at} onClick={() => onRemote(at!)} />
        <Tool icon={<SquareTerminal aria-hidden />} label={t.terminalHere} disabled={!at} onClick={() => onTerminal(at!)} />
      </div>
    </main>
  )
}
