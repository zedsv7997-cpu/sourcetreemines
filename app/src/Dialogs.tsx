import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Spinner } from '@/components/ui/spinner'
import { api, GITLAB, type AddedAccount, type Branch, type Commit, type Exposed, type Fetch, type Ignore, type Pull, type Remote, type ResetMode, type Send } from './api'
import { known, t } from './text'
import { cn } from '@/lib/utils'
import { ErrorBody, extensionsOf, plain, rawError } from './ui'

/** `note` nói trước điều gì sẽ xảy ra. */
export function Modal({ title, note, wide, onClose, onSubmit, children }: {
  title: string; note?: string; wide?: boolean | 'full'; onClose: () => void; onSubmit: () => void; children: ReactNode
}) {
  // Hộp mở từ trong một form khác thì React chuyển cả sự kiện này lên form đó.
  const submit = (e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit() }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} className={cn(wide === 'full' ? 'sm:max-w-[94vw]' : wide ? 'sm:max-w-3xl' : 'sm:max-w-md')} render={<form onSubmit={submit} />}>
        <DialogHeader>
          <DialogTitle className="font-semibold">{title}</DialogTitle>
          {note && <DialogDescription>{note}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** Bảng Hướng dẫn: tên từng nút và cách dùng. */
export function GuideDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal wide title={t.guideTitle} onClose={onClose} onSubmit={onClose}>
      <div className="max-h-[65vh] overflow-y-auto rounded-md border select-text" tabIndex={0}>
        <table className="w-full text-left">
          {t.guide.map(([part, rows]) => (
            <tbody key={part}>
              <tr><th colSpan={2} scope="rowgroup" className="border-b bg-surface-2 px-3 py-1.5 font-semibold text-muted-foreground">{part}</th></tr>
              {rows.map(([name, how]) => (
                <tr key={name} className="border-b align-top">
                  <th scope="row" className="w-56 px-3 py-1.5 font-semibold">{name}</th>
                  <td className="px-3 py-1.5 text-muted-foreground">{how}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <DialogFooter><Button type="submit">{t.closeWindow}</Button></DialogFooter>
    </Modal>
  )
}

type Failure = ComponentProps<typeof ErrorBody>
export const Err = ({ failure }: { failure: Failure | null }) =>
  failure && <div role="alert" className="rounded-md bg-del-soft p-2 text-del"><ErrorBody {...failure} /></div>

/** Thao tác mạng chạy ngay trong hộp thoại, lỗi hiện tại chỗ. `noAccess` nói thay cho lỗi do sai tài khoản. */
export function useWork() {
  const [work, setWork] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const start = async (label: string, action: () => Promise<void>, noAccess?: string) => {
    setWork(label)
    setFailure(null)
    try { await action() } catch (e) {
      const error = rawError(e)
      if (error !== 'CANCELLED') setFailure({ error, hint: known(error) === 'account' ? noAccess : undefined })
    }
    setWork(null)
  }
  return { work, failure, start }
}

export const Working = ({ label }: { label: string }) => (
  <p className="flex items-center gap-2 text-muted-foreground">
    <Spinner className="size-3.5" /><span className="flex-1">{label}</span>
    <Button type="button" variant="outline" size="sm" onClick={() => api.cancel()}>{t.stop}</Button>
  </p>
)

export const Close = ({ onClose, disabled }: { onClose: () => void; disabled?: boolean }) =>
  <Button type="button" variant="outline" disabled={disabled} onClick={onClose}>{t.cancel}</Button>

export type Start = (...args: Parameters<ReturnType<typeof useWork>['start']>) => void

/** GitLab thì không cần nickname. */
export const named = (a: AddedAccount) => a.name === GITLAB || !!a.nickname

/** Tài khoản người dùng đã thêm vào app. `windows` là các tài khoản có sẵn trong Windows, chỉ lấy khi người dùng hỏi tới. */
export function useAccounts(start: Start, current?: string | null, onSignedIn?: () => void) {
  const [list, setList] = useState<AddedAccount[] | null>(null)
  const [windows, setWindows] = useState<string[] | null>(null)
  const [name, setName] = useState('')
  /** Tài khoản đang được hỏi nickname. */
  const [naming, setNaming] = useState<AddedAccount | null>(null)
  const load = async (pick?: string | null) => {
    const list = await api.listAccounts()
    setList(list)
    const picked = list.find(a => a.name === pick)
    if (picked?.signedIn && named(picked)) setName(picked.name)
    return picked
  }
  const askWindows = async () => setWindows(await api.windowsAccounts())
  /** Tài khoản GitHub mới thêm phải có nickname rồi mới đi tiếp. */
  const added = async (name: string) => {
    const account = await load(name)
    if (account && !named(account)) setNaming(account)
    else onSignedIn?.()
  }
  // Tải ngầm: trang Clone đang cho gõ địa chỉ thì không được khóa ô nhập.
  useEffect(() => { load(current).catch(e => start(t.loadingAccounts, () => Promise.reject(e))) }, [])
  return {
    list, name, setName, naming, setNaming,
    onNamed: () => { setNaming(null); start(t.loadingAccounts, () => added(naming!.name)) },
    reload: () => start(t.loadingAccounts, async () => { await load() }),
    windows: windows?.filter(n => !list?.some(a => a.name === n)),
    signIn: () => start(t.signIn, async () => {
      const [name] = await api.login()
      await (name ? added(name) : askWindows())
    }),
    signInGitLab: () => start(t.signIn, async () => { await api.loginGitlab(); await added(GITLAB) }),
    fromWindows: () => start(t.loadingAccounts, askWindows),
    add: (n: string) => start(t.loadingAccounts, async () => { await api.addAccount(n); await added(n) }),
    remove: (n: string) => start(t.loadingAccounts, async () => {
      await api.removeAccount(n)
      if (n === name) setName('')
      await load()
    }),
  }
}

/** Bắt buộc với mỗi tài khoản GitHub: commit mang nickname này và địa chỉ ẩn của GitHub, không mang tên và email thật. */
export function NicknameDialog({ account, old, onDone, onClose }: { account: string; old?: string | null; onDone: () => void; onClose: () => void }) {
  const [text, setText] = useState(old ?? '')
  const { work, failure, start } = useWork()
  const nickname = text.trim(), ready = nickname && !work
  const save = async () => {
    await api.setNickname(account, nickname)
    onDone()
  }
  return (
    <Modal title={t.nicknameTitle(account)} note={t.nicknameHelp} onClose={() => { if (!work) onClose() }} onSubmit={() => { if (ready) start(t.savingNickname, save) }}>
      <Field><FieldLabel htmlFor="nickname">{t.nickname}</FieldLabel><Input id="nickname" value={text} disabled={!!work} onChange={e => setText(e.target.value)} /></Field>
      {work && <p className="flex items-center gap-2 text-muted-foreground"><Spinner className="size-3.5" />{work}</p>}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /><Button type="submit" disabled={!ready}>{t.saveNickname}</Button></DialogFooter>
    </Modal>
  )
}

export const Naming = ({ of: a }: { of: ReturnType<typeof useAccounts> }) =>
  a.naming && <NicknameDialog account={a.naming.name} old={a.naming.nickname} onDone={a.onNamed} onClose={() => a.setNaming(null)} />

/** Các cách thêm tài khoản. `only`: chỉ của nơi đó. */
const SignIns = ({ of: a, disabled, only }: { of: ReturnType<typeof useAccounts>; disabled: boolean; only?: 'github' | 'gitlab' }) => (
  <>
    {a.windows && (
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="w-full text-muted-foreground">{a.windows.length ? t.inWindows : t.noneInWindows}</p>
        {a.windows.map(n => <Button key={n} type="button" variant="outline" size="sm" disabled={disabled} onClick={() => a.add(n)}>{t.addNamed(n)}</Button>)}
      </div>
    )}
    <div className="flex flex-wrap gap-1.5">
      {only !== 'gitlab' && <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={a.signIn}>{t.signInGitHub}</Button>}
      {only !== 'github' && <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={a.signInGitLab}>{t.signInGitLab}</Button>}
      {only !== 'gitlab' && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={a.fromWindows}>{t.fromWindows}</Button>}
    </div>
    <Naming of={a} />
  </>
)

/** `only`: chỉ dùng cho repo ở nơi đó. GitHub thì chọn một trong nhiều tài khoản, GitLab chỉ có một. */
export const Accounts = ({ of: a, current, disabled, only }: {
  of: ReturnType<typeof useAccounts>; current?: string | null; disabled: boolean; only?: 'github' | 'gitlab'
}) => (
  <>
    {!a.list && <p className="text-muted-foreground">{t.loadingAccounts}</p>}
    {a.list?.length === 0 && only !== 'gitlab' && <p>{t.noAccounts}</p>}
    {!!a.list?.length && (
      <RadioGroup className="gap-1.5" aria-label={t.accounts} value={a.name} disabled={disabled} onValueChange={v => a.setName(v as string)}>
        {a.list.filter(({ name }) => only !== 'gitlab' || name === GITLAB).map(account => {
          const { name, signedIn } = account, label = name === GITLAB ? 'GitLab' : name
          return (
            <div key={name} className="flex items-center gap-1">
              <FieldLabel className="flex-1">
                <Field orientation="horizontal">
                  {only === 'github' && name !== GITLAB && <RadioGroupItem value={name} disabled={!signedIn || !named(account)} />}<FieldTitle className="flex-1">{label}</FieldTitle>
                  {!signedIn ? <span className="text-warn">{t.signedOut}</span>
                    : !named(account) ? <span className="text-warn">{t.noNickname}</span>
                    : name === current ? <span className="text-muted-foreground">{t.inUse}</span>
                    : only === 'github' && name === GITLAB && <span className="text-muted-foreground">{t.forGitLab}</span>}
                </Field>
              </FieldLabel>
              {!named(account) && <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={t.nicknameFor(label)} onClick={() => a.setNaming(account)}>{t.setNickname}</Button>}
              <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={t.removeNamed(label)} title={t.removeNamed(label)} onClick={() => a.remove(name)}><X /></Button>
            </div>
          )
        })}
      </RadioGroup>
    )}
    <SignIns of={a} disabled={disabled} only={only} />
  </>
)

/** `gone`: tài khoản của repo không còn đăng nhập nên thao tác vừa bấm chưa chạy. */
export function AccountDialog({ repo, current, gone, onDone, onClose }: {
  repo: string; current: string | null; gone?: string | null; onDone: () => void; onClose: () => void
}) {
  const { work, failure, start } = useWork()
  const accounts = useAccounts(start, current)
  const { name } = accounts
  const use = async () => {
    await api.setAccount(repo, name)
    onDone()
  }
  return (
    <Modal title={t.whichAccount} note={t.whichAccountHelp}
      onClose={() => { if (!work) onClose() }}
      onSubmit={() => { if (name) start(t.testing(name), use, t.noAccess(name)) }}>
      {gone && !name && <p role="status" className="rounded-md bg-warn-soft p-2 text-warn">{t.errors.SIGNED_OUT(gone)}</p>}
      <Accounts of={accounts} current={current} disabled={!!work} only="github" />
      {work && <Working label={work} />}
      <Err failure={failure} />
      <DialogFooter>
        <Close onClose={onClose} disabled={!!work} />
        <Button type="submit" disabled={!name || !!work}>{t.useAccount}</Button>
      </DialogFooter>
    </Modal>
  )
}

/** Phải có tài khoản mới đi tiếp. `gitlab`: chỉ tài khoản GitLab mới được, còn không thì tài khoản nào cũng được. */
export function SignInDialog({ gitlab, onDone, onClose }: { gitlab?: boolean; onDone: () => void; onClose: () => void }) {
  const { work, failure, start } = useWork()
  const accounts = useAccounts(start, null, onDone)
  return (
    <Modal title={gitlab ? t.signInForGitLab : t.signInFirst} note={gitlab ? t.signInForGitLabHelp : t.signInFirstHelp}
      onClose={() => { if (!work) onClose() }} onSubmit={() => {}}>
      <Accounts of={accounts} disabled={!!work} only={gitlab ? 'gitlab' : undefined} />
      {work && <Working label={work} />}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /></DialogFooter>
    </Modal>
  )
}

/** Hộp Add an account của trang Remote: chọn nơi rồi đăng nhập. */
export function AddAccountDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [host, setHost] = useState('GitHub')
  const { work, failure, start } = useWork()
  const accounts = useAccounts(start, null, onDone)
  return (
    <Modal title={t.addAccountTitle} note={t.addAccountHelp} onClose={() => { if (!work) onClose() }} onSubmit={() => {}}>
      <Line label={t.hostingService}><Pick label={t.hostingService} value={host} list={['GitHub', 'GitLab']} onChange={setHost} /></Line>
      <div className="ml-38 flex flex-col gap-2"><SignIns of={accounts} disabled={!!work} only={host === 'GitHub' ? 'github' : 'gitlab'} /></div>
      {work && <Working label={work} />}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /></DialogFooter>
    </Modal>
  )
}

/** Tên hay địa chỉ của remote để hiện lên: bỏ tài khoản ghi trong địa chỉ, vì có thể kèm mật khẩu. */
const place = (remote: string) => plain(remote.replace(/:\/\/[^/]*@/, '://'))

/** Tạo nhánh từ `from`, hoặc đổi tên nhánh `old`. */
export function BranchDialog({ from = '', old, onRun, onClose }: { from?: string; old?: Branch; onRun: (name: string) => void; onClose: () => void }) {
  const [text, setText] = useState(old?.name ?? '')
  // Tên nhánh không được có dấu cách: đổi thành gạch như Sourcetree, và cho thấy tên sẽ tạo.
  const name = text.trim().replace(/\s+/g, '-')
  const ready = name && name !== old?.name
  return (
    <Modal title={old ? t.renameTitle(old.name) : t.branchTitle} note={old ? t.renameHelp(old.upstream && place(old.upstream.join('/'))) : t.branchFrom(from)} onClose={onClose} onSubmit={() => { if (ready) onRun(name) }}>
      <Field>
        <FieldLabel htmlFor="name">{t.branchName}</FieldLabel><Input id="name" value={text} onChange={e => setText(e.target.value)} />
        {name !== text.trim() && <FieldDescription>{name}</FieldDescription>}
      </Field>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{old ? t.renameRun : t.branchRun}</Button></DialogFooter>
    </Modal>
  )
}

export const Check = ({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; children: ReactNode }) =>
  <label className={cn('flex items-center gap-2', disabled && 'opacity-50')}><Checkbox checked={checked} disabled={disabled} onCheckedChange={onChange} />{children}</label>

/** Commit sắp gửi còn mang email thật. Cái được đánh dấu thì đổi thành nickname, cái còn lại là của người khác. */
export function EmailsDialog({ repo, found: { refs, emails }, onDone, onClose }: { repo: string; found: Exposed; onDone: () => void; onClose: () => void }) {
  const [mine, setMine] = useState(() => new Set(emails.filter(e => e.mine).map(e => e.email)))
  const { work, failure, start } = useWork()
  const all = emails.map(e => e.email)
  const save = async () => {
    await api.hideEmails(repo, refs, all.filter(e => mine.has(e)), all.filter(e => !mine.has(e)))
    onDone()
  }
  const turn = (email: string, on: boolean) => setMine(new Set(all.filter(e => e === email ? on : mine.has(e))))
  return (
    <Modal title={t.emailsTitle} note={t.emailsHelp} onClose={() => { if (!work) onClose() }} onSubmit={() => { if (!work) start(t.hidingEmails, save) }}>
      <div className="flex max-h-60 flex-col gap-2 overflow-y-auto py-2">
        {emails.map(({ name, email, count }) => (
          <Check key={email} checked={mine.has(email)} disabled={!!work} onChange={on => turn(email, on)}>
            <span className="min-w-0 flex-1 break-all">{plain(`${name} <${email}>`.trim())}</span><span className="text-muted-foreground">{t.commitCount(count)}</span>
          </Check>
        ))}
      </div>
      {work && <p className="flex items-center gap-2 text-muted-foreground"><Spinner className="size-3.5" />{work}</p>}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /><Button type="submit" disabled={!!work}>{mine.size ? t.hideAndPush : t.pushAsIs}</Button></DialogFooter>
    </Modal>
  )
}

/** `none`: kho chưa có remote nào. `old`: sửa remote này. Lỗi hiện ngay trong hộp để không mất chữ đã gõ. */
export function RemoteDialog({ repo, old, none, onDone, onClose }: { repo: string; old?: Remote; none: boolean; onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState(old?.name ?? (none ? 'origin' : ''))
  const [url, setUrl] = useState(old?.url ?? '')
  const { work, failure, start } = useWork()
  const ready = name.trim() && url.trim() && !work
  const save = async () => {
    const to = name.trim(), at = url.trim()
    await (old ? api.editRemote(repo, old.name, to, at === old.url ? null : at) : api.addRemote(repo, to, at))
    onDone()
  }
  return (
    <Modal title={t.remoteTitle(old?.name ?? null)} note={none ? t.remoteNeeded : t.remoteHelp} onClose={onClose} onSubmit={() => { if (ready) start(t.loading, save) }}>
      <Field><FieldLabel htmlFor="name">{t.remoteName}</FieldLabel><Input id="name" value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field><FieldLabel htmlFor="url">{t.remoteUrl}</FieldLabel><Input id="url" value={url} placeholder="https://github.com/…" onChange={e => setUrl(e.target.value)} /></Field>
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.ok}</Button></DialogFooter>
    </Modal>
  )
}

export const Pick = ({ label, value, list, onChange }: { label: string; value: string; list: string[]; onChange: (value: string) => void }) => (
  <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}
    className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30">
    {list.map(v => <option key={v} value={v}>{place(v)}</option>)}
  </select>
)

export const Line = ({ label, children }: { label: string; children: ReactNode }) =>
  <div className="flex items-center gap-2"><span className="w-36 shrink-0 text-right">{label}:</span>{children}</div>

const Address = ({ urls }: { urls?: string[] }) =>
  <p className="-mt-2 ml-38 break-all text-muted-foreground select-text">{plain(urls?.join(', ') ?? '')}</p>

/** Tên mọi remote. Nhánh lấy bằng `gh pr checkout` gắn thẳng với một địa chỉ, nên địa chỉ `tied` đó cũng là một chỗ chọn được. */
const places = (remotes: Remote[], tied?: string) => [...new Set([...remotes.map(r => r.name), ...(tied ? [tied] : [])])]
export const usual = (names: string[]) => names.includes('origin') ? 'origin' : names[0]
/** Các nhánh đã biết ở một remote. */
const branchesAt = (branches: Branch[], remote: string) =>
  branches.filter(b => b.remote && b.name.startsWith(`${remote}/`)).map(b => b.name.slice(remote.length + 1))

/** `from`: đánh dấu sẵn nhánh này thay cho nhánh đang đứng. */
export function PushDialog({ branches, remotes, from, remote: given, onRun, onClose }: {
  branches: Branch[]; remotes: Remote[]; from?: string; remote?: string; onRun: (remote: string, list: Send[], tags: boolean) => void; onClose: () => void
}) {
  const local = branches.filter(b => !b.remote)
  const first = local.find(b => from ? b.name === from : b.current)
  const names = places(remotes, first?.target?.[0])
  const [remote, setRemote] = useState(given ?? first?.target?.[0] ?? usual(names))
  const [picked, setPicked] = useState(first ? [first.name] : [])
  const [edits, setEdits] = useState<Record<string, Partial<Send>>>({})
  const [tags, setTags] = useState(false)
  const there = branchesAt(branches, remote)
  const rows = local.map(b => {
    const edit = edits[b.name], to = edit?.to ?? (b.target?.[0] === remote ? b.target[1] : b.name)
    // Đang theo dõi một nơi khác thì không tự đổi sang nơi vừa gửi.
    return { local: b.name, to: to.trim(), track: edit?.track ?? (!b.upstream || (b.upstream[0] === remote && b.upstream[1] === to)), typed: to }
  })
  const chosen = rows.filter(r => picked.includes(r.local))
  const away = chosen.filter(r => r.to !== r.local && there.includes(r.to))
  const ready = (chosen.length > 0 || tags) && chosen.every(r => r.to)
  const change = (name: string, edit: Partial<Send>) => setEdits(all => ({ ...all, [name]: { ...all[name], ...edit } }))
  return (
    <Modal wide title={t.pushTitle} onClose={onClose} onSubmit={() => { if (ready) onRun(remote, chosen.map(({ local, to, track }) => ({ local, to, track })), tags) }}>
      <Line label={t.pushRepo}><Pick label={t.pushRepo} value={remote} list={names} onChange={v => { setRemote(v); setEdits({}) }} /></Line>
      <Address urls={remotes.find(r => r.name === remote)?.push} />
      <datalist id="there">{there.map(name => <option key={name} value={name} />)}</datalist>
      <div className="max-h-[45vh] overflow-y-auto rounded-md border">
        <table className="w-full text-left">
          <thead className="sticky top-0 z-10 bg-surface-2">
            <tr className="border-b">{[t.pushCol, t.localBranch, t.remoteBranch, t.trackCol].map(name => <th key={name} scope="col" className="px-3 py-1.5 font-semibold text-muted-foreground">{name}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(({ local: name, typed, track }) => {
              const on = picked.includes(name)
              return (
                <tr key={name} className="border-b last:border-0">
                  <td className="w-16 px-3"><Checkbox aria-label={`${t.pushCol} ${name}`} checked={on} onCheckedChange={on => setPicked(all => on ? [...all, name] : all.filter(n => n !== name))} /></td>
                  <td className="max-w-60 truncate px-3 py-1" title={name}>{name}</td>
                  <td className="px-3 py-1"><Input list="there" aria-label={`${t.remoteBranch} ${name}`} disabled={!on} value={on ? typed : ''} onChange={e => change(name, { to: e.target.value })} /></td>
                  <td className="w-16 px-3"><Checkbox aria-label={`${t.trackCol} ${name}`} disabled={!on} checked={on && track} onCheckedChange={track => change(name, { track })} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Check checked={!!local.length && picked.length === local.length} onChange={on => setPicked(on ? local.map(b => b.name) : [])}>{t.selectAll}</Check>
      <Check checked={tags} onChange={setTags}>{t.pushTags}</Check>
      {away.length > 0 && <p role="status" className="rounded-md bg-warn-soft p-2 break-all text-warn">{t.pushElsewhere(away.map(r => `${r.local} → ${remote}/${r.to}`).join(', '))}</p>}
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!ready}>{t.push}</Button></DialogFooter>
    </Modal>
  )
}

/** Lấy về nhánh đang đứng `here`. `rebase`: đánh dấu sẵn. */
export function PullDialog({ here, branches, remotes, remote: given, rebase, onRun, onRefresh, onClose }: {
  here: string; branches: Branch[]; remotes: Remote[]; remote?: string; rebase: boolean; onRun: (how: Pull) => void; onRefresh: (remote: string) => void; onClose: () => void
}) {
  const upstream = branches.find(b => b.current)?.upstream
  const names = places(remotes, upstream?.[0])
  const [remote, setRemote] = useState(given ?? upstream?.[0] ?? usual(names))
  const [picked, setPicked] = useState('')
  const [how, setHow] = useState({ rebase, commit: true, log: false, noFf: false })
  const linked = upstream?.[0] === remote ? upstream[1] : undefined
  const known = branchesAt(branches, remote), at = remotes.find(r => r.name === remote)
  const list = [...new Set([...known, ...(linked ? [linked] : known.length ? [] : [here])])]
  const branch = list.includes(picked) ? picked : linked ?? (list.includes(here) ? here : list[0])
  const option = (key: 'commit' | 'log' | 'noFf', label: string) =>
    <Check checked={how[key] && !how.rebase} disabled={how.rebase} onChange={on => setHow({ ...how, [key]: on })}>{label}</Check>
  return (
    <Modal title={t.pullTitle} onClose={onClose} onSubmit={() => onRun({ remote, branch, ...how })}>
      <Line label={t.pullRemote}><Pick label={t.pullRemote} value={remote} list={names} onChange={setRemote} /></Line>
      <Address urls={at && [at.url]} />
      <Line label={t.pullBranch}>
        <Pick label={t.pullBranch} value={branch} list={list} onChange={setPicked} />
        {at && <Button type="button" variant="outline" onClick={() => onRefresh(remote)}>{t.refresh}</Button>}
      </Line>
      {at && !known.length && <p className="-mt-2 ml-38 text-muted-foreground">{t.unknownBranches}</p>}
      <Line label={t.pullInto}><span className="truncate font-semibold">{here}</span></Line>
      <div className="flex flex-col gap-2 border-t pt-3">
        {option('commit', t.mergeCommit)}{option('log', t.mergeLog)}{option('noFf', t.mergeNoFf)}
        <Check checked={how.rebase} onChange={rebase => setHow({ ...how, rebase })}>{t.pullRebase}</Check>
        {how.rebase && <p className="ml-5.75 text-warn">{t.pullRebaseHelp}</p>}
      </div>
      <DialogFooter><Close onClose={onClose} /><Button type="submit">{t.pull}</Button></DialogFooter>
    </Modal>
  )
}

export function FetchDialog({ remotes, onRun, onClose }: { remotes: Remote[]; onRun: (how: Fetch) => void; onClose: () => void }) {
  const names = places(remotes)
  const [all, setAll] = useState(true)
  const [remote, setRemote] = useState(usual(names))
  const [prune, setPrune] = useState(false)
  const [tags, setTags] = useState(false)
  const [force, setForce] = useState(false)
  return (
    <Modal title={t.fetchTitle} onClose={onClose} onSubmit={() => onRun({ remote: all ? null : remote, prune, tags, force: tags && force })}>
      <Check checked={all} onChange={setAll}>{t.fetchAll}</Check>
      {!all && <Line label={t.fetchRemote}><Pick label={t.fetchRemote} value={remote} list={names} onChange={setRemote} /></Line>}
      <Check checked={prune} onChange={setPrune}>{t.prune}</Check>
      <Check checked={tags} onChange={setTags}>{t.fetchTags}</Check>
      <Check checked={tags && force} disabled={!tags} onChange={setForce}>{t.fetchForce}</Check>
      <DialogFooter><Close onClose={onClose} /><Button type="submit">{t.ok}</Button></DialogFooter>
    </Modal>
  )
}

export function TagDialog({ from, remote, onRun, onClose }: {
  from: string; remote: boolean; onRun: (name: string, message: string, push: boolean) => void; onClose: () => void
}) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [push, setPush] = useState(false)
  return (
    <Modal title={t.tagTitle} note={t.tagOn(from)} onClose={onClose} onSubmit={() => { if (name.trim()) onRun(name.trim(), message.trim(), push) }}>
      <Field><FieldLabel htmlFor="name">{t.tagName}</FieldLabel><Input id="name" value={name} placeholder="v1.0.0" onChange={e => setName(e.target.value)} /></Field>
      <Field><FieldLabel htmlFor="message">{t.tagNote}</FieldLabel><Input id="message" value={message} onChange={e => setMessage(e.target.value)} /></Field>
      {remote && <Check checked={push} onChange={setPush}>{t.tagPush}</Check>}
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name.trim()}>{t.tagRun}</Button></DialogFooter>
    </Modal>
  )
}

/** Mẫu để ghi vào .gitignore cho các tệp chưa được theo dõi này. */
export function IgnoreDialog({ paths, onRun, onClose }: { paths: string[]; onRun: (what: Ignore) => void; onClose: () => void }) {
  const extensions = extensionsOf(paths)
  const parts = paths[0].split('/').slice(0, -1)
  const folders = parts.map((_, i) => `${parts.slice(0, parts.length - i).join('/')}/`).filter(dir => paths.every(p => p.startsWith(dir)))
  const [by, setBy] = useState<keyof typeof t.ignoreBy>('paths')
  const [folder, setFolder] = useState(folders[0])
  const [pattern, setPattern] = useState('')
  const what = (): Ignore => by === 'pattern' ? { by, what: pattern.trim() }
    : by === 'extensions' ? { by, what: extensions as string[] } : { by: 'paths', what: by === 'beneath' ? [folder] : paths }
  const option = (value: typeof by, detail: ReactNode, disabled = false) => (
    <FieldLabel>
      <Field orientation="horizontal" data-disabled={disabled}>
        <RadioGroupItem value={value} disabled={disabled} />
        <FieldContent className="min-w-0"><FieldTitle>{t.ignoreBy[value]}</FieldTitle>{detail}</FieldContent>
      </Field>
    </FieldLabel>
  )
  const known = extensions.every(Boolean)
  return (
    <Modal title={t.ignoreTitle(paths.length)} note={t.ignoreHelp} onClose={onClose} onSubmit={() => onRun(what())}>
      <RadioGroup className="gap-1.5" aria-label={t.ignoreRun} value={by} onValueChange={v => setBy(v as typeof by)}>
        {option('paths', <FieldDescription className="max-h-24 overflow-y-auto break-all">{plain(paths.join(', '))}</FieldDescription>)}
        {option('extensions', known && <FieldDescription>{extensions.map(e => `*.${e}`).join(', ')}</FieldDescription>, !known)}
        {option('beneath', folders.length > 0 && <Pick label={t.ignoreBy.beneath} value={folder} list={folders} onChange={v => { setFolder(v); setBy('beneath') }} />, !folders.length)}
        {option('pattern', <Input aria-label={t.ignoreBy.pattern} className="font-normal" value={pattern} placeholder="*.log" onChange={e => { setPattern(e.target.value); setBy('pattern') }} />)}
      </RadioGroup>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={by === 'pattern' && !pattern.trim()}>{t.ignoreRun}</Button></DialogFooter>
    </Modal>
  )
}

export function StashDialog({ onRun, onClose }: { onRun: (message: string, untracked: boolean) => void; onClose: () => void }) {
  const [message, setMessage] = useState('')
  const [untracked, setUntracked] = useState(true)
  return (
    <Modal title={t.stashDialog} note={t.stashHelp} onClose={onClose} onSubmit={() => onRun(message.trim(), untracked)}>
      <Field><FieldLabel htmlFor="message">{t.stashName}</FieldLabel><Input id="message" value={message} onChange={e => setMessage(e.target.value)} /></Field>
      <Check checked={untracked} onChange={setUntracked}>{t.stashUntracked}</Check>
      <DialogFooter><Close onClose={onClose} /><Button type="submit">{t.stash}</Button></DialogFooter>
    </Modal>
  )
}

export function ResetDialog({ branch, commit, onRun, onClose }: {
  branch: string; commit: Commit; onRun: (mode: ResetMode) => void; onClose: () => void
}) {
  const [mode, setMode] = useState<ResetMode>('mixed')
  return (
    <Modal title={t.resetTitle(branch)} note={t.resetHelp(`${commit.id.slice(0, 7)} ${commit.subject}`, branch)} onClose={onClose} onSubmit={() => onRun(mode)}>
      <RadioGroup className="gap-1.5" aria-label={t.resetModes} value={mode} onValueChange={v => setMode(v as ResetMode)}>
        {(['soft', 'mixed', 'hard'] as const).map(m => (
          <FieldLabel key={m}>
            <Field orientation="horizontal">
              <RadioGroupItem value={m} />
              <FieldContent><FieldTitle className={m === 'hard' ? 'text-del' : ''}>{t.reset[m][0]}</FieldTitle><FieldDescription>{t.reset[m][1]}</FieldDescription></FieldContent>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" variant={mode === 'hard' ? 'destructive' : 'default'}>{t.reset[mode][2]}</Button></DialogFooter>
    </Modal>
  )
}

/** `safe`: không mất gì, chỉ cần báo trước. */
/** `also`: cách làm khác, nhẹ hơn `action`. */
export interface Confirm { title: string; items?: string[]; note: string; action: string; safe?: boolean; run: () => void; also?: { action: string; run: () => void } }

export function ConfirmDialog({ confirm: c, onClose }: { confirm: Confirm; onClose: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <AlertDialog open onOpenChange={open => { if (!open) onClose() }}>
      <AlertDialogContent className="sm:max-w-md" initialFocus={cancel}>
        <AlertDialogHeader className="place-items-start text-left">
          <AlertDialogTitle className="font-semibold">{c.title}</AlertDialogTitle>
          <AlertDialogDescription className={c.safe ? '' : 'text-del'}>{c.note}</AlertDialogDescription>
        </AlertDialogHeader>
        {!!c.items?.length && <ul className="max-h-60 overflow-y-auto rounded-md bg-muted px-3 py-2 break-all">{c.items.map((i, n) => <li key={n}>{plain(i)}</li>)}</ul>}
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>{t.cancel}</AlertDialogCancel>
          {c.also && <Button variant="outline" onClick={c.also.run}>{c.also.action}</Button>}
          <Button variant={c.safe ? 'default' : 'destructive'} onClick={c.run}>{c.action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
