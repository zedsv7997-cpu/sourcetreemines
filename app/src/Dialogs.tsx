import { open } from '@tauri-apps/plugin-dialog'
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
import { api, type Commit, type ResetMode } from './api'
import { known, t } from './text'
import { cn } from '@/lib/utils'
import { ErrorBody, rawError } from './ui'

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

const Accounts = ({ names, value, current, disabled, onChange }: {
  names: string[]; value: string; current?: string | null; disabled: boolean; onChange: (name: string) => void
}) => (
  <RadioGroup className="gap-1.5" aria-label={t.accounts} value={value} disabled={disabled} onValueChange={v => onChange(v as string)}>
    {names.map(n => (
      <FieldLabel key={n}>
        <Field orientation="horizontal">
          <RadioGroupItem value={n} /><FieldTitle className="flex-1">{n}</FieldTitle>
          {n === current && <span className="text-muted-foreground">{t.inUse}</span>}
        </Field>
      </FieldLabel>
    ))}
  </RadioGroup>
)

export function AccountDialog({ repo, current, onDone, onClose }: {
  repo: string; current: string | null; onDone: () => void; onClose: () => void
}) {
  const [names, setNames] = useState<string[] | null>(null)
  const [name, setName] = useState(current ?? '')
  const { work, failure, start } = useWork()
  const reload = async () => setNames(await api.listAccounts())
  useEffect(() => { start(t.loadingAccounts, reload) }, [])
  const use = async () => {
    await api.setAccount(repo, name)
    onDone()
  }
  return (
    <Modal title={t.whichAccount} note={t.whichAccountHelp}
      onClose={() => { if (!work) onClose() }}
      onSubmit={() => { if (name) start(t.testing(name), use, t.noAccess(name)) }}>
      {names && names.length > 0 && <Accounts names={names} value={name} current={current} disabled={!!work} onChange={setName} />}
      {names?.length === 0 && <p>{t.noAccounts}</p>}
      {work && <Working label={work} />}
      <Err failure={failure} />
      <DialogFooter>
        <Button type="button" variant="ghost" className="mr-auto" disabled={!!work}
          onClick={() => start(t.signIn, async () => { await api.login(); await reload() })}>{t.addAccount}</Button>
        <Close onClose={onClose} disabled={!!work} />
        <Button type="submit" disabled={!name || !!work}>{t.useAccount}</Button>
      </DialogFooter>
    </Modal>
  )
}

export function CloneDialog({ onDone, onClose }: { onDone: (path: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [parent, setParent] = useState('')
  const [names, setNames] = useState<string[]>([])
  const [account, setAccount] = useState('')
  const { work, failure, start } = useWork()
  useEffect(() => { api.listAccounts().then(setNames, () => {}) }, [])
  const github = /^https:\/\/github\.com\//i.test(url.trim())
  const choose = github && names.length > 0
  const ready = url.trim() && parent && (!choose || account)
  return (
    <Modal title={t.cloneTitle} onClose={() => { if (!work) onClose() }}
      onSubmit={() => { if (ready) start(t.cloning, async () => onDone(await api.clone(url, parent, choose ? account : null))) }}>
      <Field>
        <FieldLabel htmlFor="url">{t.repoUrl}</FieldLabel>
        <Input id="url" value={url} disabled={!!work} placeholder="https://github.com/…" onChange={e => setUrl(e.target.value)} />
      </Field>
      {choose && <Field><FieldTitle>{t.accounts}</FieldTitle><Accounts names={names} value={account} disabled={!!work} onChange={setAccount} /></Field>}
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
  const [name, setName] = useState('')
  return (
    <Modal title={t.branchTitle} note={t.branchFrom(from)} onClose={onClose} onSubmit={() => { if (name.trim()) onRun(name.trim()) }}>
      <Field><FieldLabel htmlFor="name">{t.branchName}</FieldLabel><Input id="name" value={name} onChange={e => setName(e.target.value)} /></Field>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name.trim()}>{t.branchTitle}</Button></DialogFooter>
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
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name.trim()}>{t.tagTitle}</Button></DialogFooter>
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
        {!!c.items?.length && <ul className="max-h-60 overflow-y-auto rounded-md bg-muted px-3 py-2 break-all">{c.items.map((i, n) => <li key={n}>{i}</li>)}</ul>}
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>{t.cancel}</AlertDialogCancel>
          <Button variant={c.safe ? 'default' : 'destructive'} onClick={c.run}>{c.action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
