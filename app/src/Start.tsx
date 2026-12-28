import { open } from '@tauri-apps/plugin-dialog'
import { ChevronRight, FolderGit2, Globe, Pencil, Plus, RotateCw, SquareTerminal, X } from 'lucide-react'
import { useCallback, useEffect, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { api, GITLAB, type Status } from './api'
import { Accounts, AddAccountDialog, Check, named, Naming, useAccounts, type Start as Work } from './Dialogs'
import { t } from './text'
import { BranchLabel, folder, List, SearchBox } from './ui'

const Tool = ({ icon, label, ...props }: { icon: ReactNode; label: string } & ComponentProps<'button'>) => (
  <button type="button" {...props} className="flex h-full items-center gap-2.5 px-3 hover:bg-hover disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-5 [&_svg]:stroke-[1.4]">{icon}{label}</button>
)

const Title = ({ children }: { children: ReactNode }) => <h1 className="text-[40px] leading-none font-light">{children}</h1>

/** Trang Local của New tab như Sourcetree: danh sách kho trên máy, bấm đúp để mở. */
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
        <Title>{t.localRepos}</Title>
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

const PAGE = 'h-full overflow-y-auto bg-background px-14 pt-13 pb-6'

/** Trang Remote: các tài khoản đã thêm vào app. */
export function RemotePage({ busy, start }: { busy: boolean; start: Work }) {
  const accounts = useAccounts(start)
  const [adding, setAdding] = useState(false)
  const added = () => { setAdding(false); accounts.reload() }
  return (
    <main className={PAGE}>
      <Title>{t.remoteAccounts}</Title>
      <ul className="mt-6 -ml-3.5 w-89" aria-label={t.remoteAccounts}>
        {!accounts.list && <li className="pl-3.5 text-muted-foreground">{t.loadingAccounts}</li>}
        {accounts.list?.length === 0 && <li className="pl-3.5 text-muted-foreground">{t.noAccountYet}</li>}
        {accounts.list?.map(account => {
          const { name, signedIn, nickname } = account, label = name === GITLAB ? 'GitLab' : name
          return (
            <li key={name} className="mb-0.5 flex h-13.5 items-center gap-2.5 pr-3 pl-3.5 hover:bg-hover">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[14px] font-semibold text-primary uppercase" aria-hidden>{label[0]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold">{label}</p>
                <p className="text-[13px] text-muted-foreground">{name === GITLAB ? GITLAB : 'GitHub'}{nickname && ` · ${nickname}`}{!named(account) && <span className="text-warn"> · {t.noNickname}</span>}{!signedIn && <span className="text-warn"> · {t.signedOut}</span>}</p>
              </div>
              {name !== GITLAB && <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={t.nicknameFor(label)} title={t.nicknameFor(label)} onClick={() => accounts.setNaming(account)}><Pencil /></Button>}
              <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={t.removeNamed(label)} title={t.removeNamed(label)} onClick={() => accounts.remove(name)}><X /></Button>
            </li>
          )
        })}
      </ul>
      <button type="button" className="group mt-5 -ml-1.5 flex items-center gap-2.5 text-[13px] text-muted-foreground hover:text-foreground" onClick={() => setAdding(true)}>
        <span className="grid size-8 place-items-center border border-input bg-muted text-foreground group-hover:bg-accent"><Plus className="size-4" aria-hidden /></span>{t.addAccount}
      </button>
      {adding && <AddAccountDialog onClose={added} onDone={added} />}
      <Naming of={accounts} />
    </main>
  )
}

/** Ô đường dẫn kiểu Sourcetree: tên ô nằm trong ô. `picker`: tiêu đề hộp chọn thư mục của nút Browse. */
const PathBox = ({ label, value, picker, onChange, onPick = onChange, ...props }: {
  label: string; value: string; picker: string; onChange: (path: string) => void; onPick?: (path: string) => void; autoFocus?: boolean
}) => (
  <div className="mt-4 flex items-center gap-3.5">
    <SearchBox className="h-7.75 w-122 border-2 px-3 text-[14px]" label={label} placeholder={`${label}:`} value={value} onChange={onChange} {...props} />
    <Button type="button" variant="secondary" size="lg" className="w-24 text-[14px]" onClick={async () => { const path = await open({ directory: true, title: picker }); if (path) onPick(path) }}>{t.browse}</Button>
  </div>
)

const RunBtn = (props: ComponentProps<typeof Button>) => <Button type="submit" size="lg" className="mt-6 w-24 text-[14px] font-semibold" {...props} />

/** Trang Add và Create: chỉ cần một thư mục. */
export function FolderPage({ title, note, label, picker, run, onRun }: { title: string; note?: string; label: string; picker: string; run: string; onRun: (path: string) => void }) {
  const [text, setText] = useState('')
  const path = text.trim()
  return (
    <main className={PAGE}>
      <Title>{title}</Title>
      {note && <p className="mt-2 text-[14px] text-muted-foreground">{note}</p>}
      <form className={note ? undefined : 'mt-10'} onSubmit={e => { e.preventDefault(); if (path) onRun(path) }}>
        <PathBox autoFocus label={label} picker={picker} value={text} onChange={setText} />
        <RunBtn disabled={!path}>{run}</RunBtn>
      </form>
    </main>
  )
}

/** Tên thư mục mà `git clone` tự đặt theo địa chỉ. */
const nameOf = (url: string) => url.trim().replace(/[\\/]+$/, '').split(/[\\/:]/).at(-1)!.replace(/\.git$/, '')

/** `inside`: lấy luôn các submodule. */
export function ClonePage({ busy, start, onRemote, onRun }: {
  busy: boolean; start: Work; onRemote: () => void; onRun: (url: string, dest: string, account: string | null, inside: boolean) => void
}) {
  const [url, setUrl] = useState('')
  /** Thư mục vừa chọn bằng Browse, tên kho tự nối vào sau. Gõ tay vào ô thì lấy đúng chữ đã gõ. */
  const [parent, setParent] = useState('')
  const [typed, setTyped] = useState<string | null>(null)
  const [inside, setInside] = useState(true)
  const accounts = useAccounts(start)
  const name = nameOf(url)
  const dest = typed ?? (parent && name ? `${parent.replace(/[\\/]+$/, '')}\\${name}` : parent)
  const github = /^https:\/\/github\.com\//i.test(url.trim())
  const gitlab = /^https:\/\/gitlab\.com\//i.test(url.trim())
  const signedIn = accounts.list?.filter(a => a.signedIn)
  // Chỉ có tài khoản GitLab thì vẫn sao chép được kho công khai trên GitHub.
  const choose = github && !(signedIn?.length && signedIn.every(a => a.name === GITLAB))
  const ready = url.trim() && dest.trim() && (!choose || accounts.name)
  return (
    <main className={PAGE}>
      <Title>{t.clone}</Title>
      <p className="mt-2 text-[14px] text-muted-foreground">{t.cloneHint}<button type="button" className="text-foreground hover:underline" onClick={onRemote}>{t.remoteAccount}</button></p>
      <form onSubmit={e => { e.preventDefault(); if (ready) onRun(url.trim(), dest.trim(), choose ? accounts.name : null, inside) }}>
        <PathBox autoFocus label={t.sourcePath} picker={t.pickSource} value={url} onChange={setUrl} />
        {(github || gitlab) && <div className="mt-3 flex w-122 flex-col gap-2"><Accounts of={accounts} disabled={busy} only={github ? 'github' : 'gitlab'} /></div>}
        <PathBox label={t.destPath} picker={t.intoFolder} value={dest} onChange={setTyped} onPick={path => { setParent(path); setTyped(null) }} />
        <Collapsible className="mt-6">
          <CollapsibleTrigger className="group flex items-center gap-2.5 pl-1 text-[13px] text-muted-foreground hover:text-foreground"><ChevronRight className="size-4 group-data-panel-open:rotate-90" aria-hidden />{t.advanced}</CollapsibleTrigger>
          <CollapsibleContent className="pt-3 pl-7.5 text-[13px]"><Check checked={inside} disabled={busy} onChange={setInside}>{t.recurse}</Check></CollapsibleContent>
        </Collapsible>
        <RunBtn disabled={!ready}>{t.clone}</RunBtn>
      </form>
    </main>
  )
}
