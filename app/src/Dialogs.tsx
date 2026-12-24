import { open } from '@tauri-apps/plugin-dialog'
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
import { api, GITLAB, type AddedAccount, type Commit, type ResetMode } from './api'
import { known, t } from './text'
import { cn } from '@/lib/utils'
import { ErrorBody, plain, rawError } from './ui'

/** `note` nói trước điều gì sẽ xảy ra. */
export function Modal({ title, note, wide, onClose, onSubmit, children }: {
  title: string; note?: string; wide?: boolean; onClose: () => void; onSubmit: () => void; children: ReactNode
}) {
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit() }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} className={cn(wide ? 'sm:max-w-3xl' : 'sm:max-w-md')} render={<form onSubmit={submit} />}>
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
const Err = ({ failure }: { failure: Failure | null }) =>
  failure && <div role="alert" className="rounded-md bg-del-soft p-2 text-del"><ErrorBody {...failure} /></div>

/** Thao tác mạng chạy ngay trong hộp thoại, lỗi hiện tại chỗ. `noAccess` nói thay cho lỗi do sai tài khoản. */
function useWork() {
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

const Working = ({ label }: { label: string }) => (
  <p className="flex items-center gap-2 text-muted-foreground">
    <Spinner className="size-3.5" /><span className="flex-1">{label}</span>
    <Button type="button" variant="outline" size="sm" onClick={() => api.cancel()}>{t.stop}</Button>
  </p>
)

export const Close = ({ onClose, disabled }: { onClose: () => void; disabled?: boolean }) =>
  <Button type="button" variant="outline" disabled={disabled} onClick={onClose}>{t.cancel}</Button>

type Start = ReturnType<typeof useWork>['start']

/** Tài khoản người dùng đã thêm vào app. `windows` là các tài khoản có sẵn trong Windows, chỉ lấy khi người dùng hỏi tới. */
function useAccounts(start: Start, current?: string | null, onSignedIn?: () => void) {
  const [list, setList] = useState<AddedAccount[] | null>(null)
  const [windows, setWindows] = useState<string[] | null>(null)
  const [name, setName] = useState('')
  const load = async (pick?: string | null) => {
    const list = await api.listAccounts()
    setList(list)
    if (list.some(a => a.name === pick && a.signedIn)) setName(pick!)
  }
  const askWindows = async () => setWindows(await api.windowsAccounts())
  const added = async (name: string) => { await load(name); onSignedIn?.() }
  // Tải ngầm: hộp sao chép đang cho gõ địa chỉ thì không được khóa ô nhập.
  useEffect(() => { load(current).catch(e => start(t.loadingAccounts, () => Promise.reject(e))) }, [])
  return {
    list, name, setName,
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

/** `only`: chỉ dùng cho repo ở nơi đó. GitHub thì chọn một trong nhiều tài khoản, GitLab chỉ có một. */
const Accounts = ({ of: a, current, disabled, only }: {
  of: ReturnType<typeof useAccounts>; current?: string | null; disabled: boolean; only?: 'github' | 'gitlab'
}) => (
  <>
    {!a.list && <p className="text-muted-foreground">{t.loadingAccounts}</p>}
    {a.list?.length === 0 && only !== 'gitlab' && <p>{t.noAccounts}</p>}
    {!!a.list?.length && (
      <RadioGroup className="gap-1.5" aria-label={t.accounts} value={a.name} disabled={disabled} onValueChange={v => a.setName(v as string)}>
        {a.list.filter(({ name }) => only !== 'gitlab' || name === GITLAB).map(({ name, signedIn }) => {
          const label = name === GITLAB ? 'GitLab' : name
          return (
            <div key={name} className="flex items-center gap-1">
              <FieldLabel className="flex-1">
                <Field orientation="horizontal">
                  {only === 'github' && name !== GITLAB && <RadioGroupItem value={name} disabled={!signedIn} />}<FieldTitle className="flex-1">{label}</FieldTitle>
                  {!signedIn ? <span className="text-warn">{t.signedOut}</span>
                    : name === current ? <span className="text-muted-foreground">{t.inUse}</span>
                    : only === 'github' && name === GITLAB && <span className="text-muted-foreground">{t.forGitLab}</span>}
                </Field>
              </FieldLabel>
              <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={t.removeNamed(label)} title={t.removeNamed(label)} onClick={() => a.remove(name)}><X /></Button>
            </div>
          )
        })}
      </RadioGroup>
    )}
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

export function CloneDialog({ onDone, onClose }: { onDone: (path: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [parent, setParent] = useState('')
  const { work, failure, start } = useWork()
  const accounts = useAccounts(start)
  const github = /^https:\/\/github\.com\//i.test(url.trim())
  const gitlab = /^https:\/\/gitlab\.com\//i.test(url.trim())
  const choose = github && accounts.list?.some(a => a.signedIn && a.name !== GITLAB)
  const ready = url.trim() && parent && (!choose || accounts.name)
  return (
    <Modal title={t.cloneTitle} onClose={() => { if (!work) onClose() }}
      onSubmit={() => { if (ready) start(t.cloning, async () => onDone(await api.clone(url, parent, choose ? accounts.name : null))) }}>
      <Field>
        <FieldLabel htmlFor="url">{t.repoUrl}</FieldLabel>
        <Input id="url" value={url} disabled={!!work} placeholder="https://github.com/…" onChange={e => setUrl(e.target.value)} />
      </Field>
      {github && <Field><FieldTitle>{t.accounts}</FieldTitle><Accounts of={accounts} disabled={!!work} only="github" /></Field>}
      {gitlab && <Field><FieldTitle>GitLab</FieldTitle><Accounts of={accounts} disabled={!!work} only="gitlab" /></Field>}
      <Field>
        <FieldLabel htmlFor="parent">{t.intoFolder}</FieldLabel>
        <div className="flex gap-2">
          <Input id="parent" value={parent} disabled={!!work} onChange={e => setParent(e.target.value)} />
          <Button type="button" variant="outline" disabled={!!work} onClick={async () => setParent(await open({ directory: true, title: t.intoFolder }) ?? parent)}>{t.browse}</Button>
        </div>
      </Field>
      {work && <Working label={work} />}
      <Err failure={failure} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /><Button type="submit" disabled={!ready || !!work}>{t.clone}</Button></DialogFooter>
    </Modal>
  )
}

export function BranchDialog({ from, onRun, onClose }: { from: string; onRun: (name: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  // Tên nhánh không được có dấu cách: đổi thành gạch như Sourcetree, và cho thấy tên sẽ tạo.
  const name = text.trim().replace(/\s+/g, '-')
  return (
    <Modal title={t.branchTitle} note={t.branchFrom(from)} onClose={onClose} onSubmit={() => { if (name) onRun(name) }}>
      <Field>
        <FieldLabel htmlFor="name">{t.branchName}</FieldLabel><Input id="name" value={text} onChange={e => setText(e.target.value)} />
        {name !== text.trim() && <FieldDescription>{name}</FieldDescription>}
      </Field>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name}>{t.branchRun}</Button></DialogFooter>
    </Modal>
  )
}

const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) =>
  <label className="flex items-center gap-2"><Checkbox checked={checked} onCheckedChange={onChange} />{children}</label>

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
export interface Confirm { title: string; items?: string[]; note: string; action: string; safe?: boolean; run: () => void }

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
          <Button variant={c.safe ? 'default' : 'destructive'} onClick={c.run}>{c.action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
