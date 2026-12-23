import { open } from '@tauri-apps/plugin-dialog'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
import { errorText } from './ui'

/** `note` nói trước điều gì sẽ xảy ra. */
function Modal({ title, note, onClose, onSubmit, children }: {
  title: string; note?: string; onClose: () => void; onSubmit: () => void; children: ReactNode
}) {
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit() }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-md" render={<form onSubmit={submit} />}>
        <DialogHeader>
          <DialogTitle className="font-semibold">{title}</DialogTitle>
          {note && <DialogDescription>{note}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

const Err = ({ text }: { text: string | null }) =>
  text && <p role="alert" className="max-h-40 overflow-y-auto rounded-md bg-del-soft p-2 whitespace-pre-wrap text-del select-text">{text}</p>

/** Thao tác mạng chạy ngay trong hộp thoại, lỗi hiện tại chỗ. */
function useWork() {
  const [work, setWork] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const start = async (label: string, action: () => Promise<void>) => {
    setWork(label)
    setError(null)
    try { await action() } catch (e) { if (errorText(e) !== 'CANCELLED') setError(errorText(e)) }
    setWork(null)
  }
  return { work, error, start }
}

const Working = ({ label }: { label: string }) => (
  <p className="flex items-center gap-2 text-muted-foreground">
    <Spinner className="size-3.5" /><span className="flex-1">{label}</span>
    <Button type="button" variant="outline" size="sm" onClick={() => api.cancel()}>Hủy</Button>
  </p>
)

const Close = ({ onClose, disabled }: { onClose: () => void; disabled?: boolean }) =>
  <Button type="button" variant="outline" disabled={disabled} onClick={onClose}>Đóng</Button>

const Accounts = ({ names, value, current, disabled, onChange }: {
  names: string[]; value: string; current?: string | null; disabled: boolean; onChange: (name: string) => void
}) => (
  <RadioGroup className="gap-1.5" aria-label="Tài khoản GitHub" value={value} disabled={disabled} onValueChange={v => onChange(v as string)}>
    {names.map(n => (
      <FieldLabel key={n}>
        <Field orientation="horizontal">
          <RadioGroupItem value={n} /><FieldTitle className="flex-1">{n}</FieldTitle>
          {n === current && <span className="text-muted-foreground">đang dùng</span>}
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
  const { work, error, start } = useWork()
  const reload = async () => setNames(await api.listAccounts())
  useEffect(() => { start('Đang lấy danh sách tài khoản…', reload) }, [])
  const use = async () => {
    try { await api.setAccount(repo, name) } catch (e) {
      // GitHub trả "not found" cho repo mà tài khoản không được vào, dễ hiểu nhầm là mất repo.
      throw await api.accountHint(errorText(e)) ? `${name} không có quyền vào repo này, hãy chọn tài khoản khác.\n\n${errorText(e)}` : e
    }
    onDone()
  }
  return (
    <Modal title="Repo này dùng tài khoản GitHub nào?" note="App thử kết nối trước, được mới lưu. Terminal cũng sẽ dùng tài khoản này cho repo."
      onClose={() => { if (!work) onClose() }}
      onSubmit={() => { if (name) start(`Đang thử kết nối bằng ${name}…`, use) }}>
      {names && names.length > 0 && <Accounts names={names} value={name} current={current} disabled={!!work} onChange={setName} />}
      {names?.length === 0 && <p>Chưa có tài khoản GitHub nào trên máy. Bấm Thêm tài khoản để đăng nhập.</p>}
      {work && <Working label={work} />}
      <Err text={error} />
      <DialogFooter>
        <Button type="button" variant="ghost" className="mr-auto" disabled={!!work}
          onClick={() => start('Hãy đăng nhập trên trình duyệt vừa mở…', async () => { await api.login(); await reload() })}>Thêm tài khoản…</Button>
        <Close onClose={onClose} disabled={!!work} />
        <Button type="submit" disabled={!name || !!work}>Dùng tài khoản này</Button>
      </DialogFooter>
    </Modal>
  )
}

export function CloneDialog({ onDone, onClose }: { onDone: (path: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [parent, setParent] = useState('')
  const [names, setNames] = useState<string[]>([])
  const [account, setAccount] = useState('')
  const { work, error, start } = useWork()
  useEffect(() => { api.listAccounts().then(setNames, () => {}) }, [])
  const github = /^https:\/\/github\.com\//i.test(url.trim())
  const choose = github && names.length > 0
  const ready = url.trim() && parent && (!choose || account)
  return (
    <Modal title="Clone repo" onClose={() => { if (!work) onClose() }}
      onSubmit={() => { if (ready) start('Đang clone…', async () => onDone(await api.clone(url, parent, choose ? account : null))) }}>
      <Field>
        <FieldLabel htmlFor="url">Địa chỉ repo</FieldLabel>
        <Input id="url" value={url} disabled={!!work} placeholder="https://github.com/…" onChange={e => setUrl(e.target.value)} />
      </Field>
      {choose && <Field><FieldTitle>Tài khoản GitHub</FieldTitle><Accounts names={names} value={account} disabled={!!work} onChange={setAccount} /></Field>}
      <Field>
        <FieldLabel htmlFor="parent">Đặt trong thư mục</FieldLabel>
        <div className="flex gap-2">
          <Input id="parent" value={parent} disabled={!!work} onChange={e => setParent(e.target.value)} />
          <Button type="button" variant="outline" disabled={!!work} onClick={async () => setParent(await open({ directory: true }) ?? parent)}>Chọn…</Button>
        </div>
      </Field>
      {work && <Working label={work} />}
      <Err text={error} />
      <DialogFooter><Close onClose={onClose} disabled={!!work} /><Button type="submit" disabled={!ready || !!work}>Clone</Button></DialogFooter>
    </Modal>
  )
}

export function BranchDialog({ from, onRun, onClose }: { from: string; onRun: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  return (
    <Modal title="Tạo nhánh" note={`Bắt đầu từ ${from}. Tạo xong sẽ chuyển sang nhánh mới.`} onClose={onClose} onSubmit={() => { if (name.trim()) onRun(name.trim()) }}>
      <Field><FieldLabel htmlFor="name">Tên nhánh</FieldLabel><Input id="name" value={name} onChange={e => setName(e.target.value)} /></Field>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name.trim()}>Tạo nhánh</Button></DialogFooter>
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
    <Modal title="Tạo tag" note={`Gắn vào ${from}.`} onClose={onClose} onSubmit={() => { if (name.trim()) onRun(name.trim(), message.trim(), push) }}>
      <Field><FieldLabel htmlFor="name">Tên tag</FieldLabel><Input id="name" value={name} placeholder="v1.0.0" onChange={e => setName(e.target.value)} /></Field>
      <Field><FieldLabel htmlFor="message">Ghi chú (không bắt buộc)</FieldLabel><Input id="message" value={message} onChange={e => setMessage(e.target.value)} /></Field>
      {remote && <Check checked={push} onChange={setPush}>Push tag này lên remote luôn</Check>}
      <DialogFooter><Close onClose={onClose} /><Button type="submit" disabled={!name.trim()}>Tạo tag</Button></DialogFooter>
    </Modal>
  )
}

export function StashDialog({ onRun, onClose }: { onRun: (message: string, untracked: boolean) => void; onClose: () => void }) {
  const [message, setMessage] = useState('')
  const [untracked, setUntracked] = useState(true)
  return (
    <Modal title="Cất thay đổi vào stash" note="Thư mục làm việc trở về như commit cuối, lấy lại thay đổi bằng Apply hoặc Pop." onClose={onClose} onSubmit={() => onRun(message.trim(), untracked)}>
      <Field><FieldLabel htmlFor="message">Tên (không bắt buộc)</FieldLabel><Input id="message" value={message} onChange={e => setMessage(e.target.value)} /></Field>
      <Check checked={untracked} onChange={setUntracked}>Gồm cả file chưa được Git theo dõi</Check>
      <DialogFooter><Close onClose={onClose} /><Button type="submit">Stash</Button></DialogFooter>
    </Modal>
  )
}

const MODES: [ResetMode, string, string][] = [
  ['soft', 'Soft', 'Giữ mọi thay đổi, để ở phần đã stage.'],
  ['mixed', 'Mixed', 'Giữ mọi thay đổi, để ở phần chưa stage.'],
  ['hard', 'Hard', 'Xóa mọi thay đổi chưa commit, không lấy lại được.'],
]

export function ResetDialog({ branch, commit, onRun, onClose }: {
  branch: string; commit: Commit; onRun: (mode: ResetMode) => void; onClose: () => void
}) {
  const [mode, setMode] = useState<ResetMode>('mixed')
  return (
    <Modal title={`Reset ${branch} về commit này?`} note={`${commit.id.slice(0, 7)} ${commit.subject}. Các commit mới hơn sẽ không còn trên ${branch}.`} onClose={onClose} onSubmit={() => onRun(mode)}>
      <RadioGroup className="gap-1.5" aria-label="Kiểu reset" value={mode} onValueChange={v => setMode(v as ResetMode)}>
        {MODES.map(([m, title, what]) => (
          <FieldLabel key={m}>
            <Field orientation="horizontal">
              <RadioGroupItem value={m} />
              <FieldContent><FieldTitle className={m === 'hard' ? 'text-del' : ''}>{title}</FieldTitle><FieldDescription>{what}</FieldDescription></FieldContent>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <DialogFooter><Close onClose={onClose} /><Button type="submit" variant={mode === 'hard' ? 'destructive' : 'default'}>Reset {mode}</Button></DialogFooter>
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
          <AlertDialogCancel ref={cancel}>Đóng</AlertDialogCancel>
          <Button variant={c.safe ? 'default' : 'destructive'} onClick={c.run}>{c.action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
