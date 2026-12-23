import { open } from '@tauri-apps/plugin-dialog'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, type Commit, type ResetMode } from './api'
import { Buttons, errorText, Modal } from './ui'

const Err = ({ text }: { text: string | null }) =>
  text && <p role="alert" className="text-del whitespace-pre-wrap max-h-40 overflow-y-auto select-text">{text}</p>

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
  <p className="flex items-center gap-3 text-mute"><span className="flex-1">{label}</span><button type="button" className="btn" onClick={() => api.cancel()}>Hủy</button></p>
)

const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="flex flex-col gap-1">{label}{children}</label>

const submit = (run: () => void) => (e: FormEvent) => { e.preventDefault(); run() }

export function AccountDialog({ repo, current, onDone, onClose }: {
  repo: string; current: string | null; onDone: () => void; onClose: () => void
}) {
  const [names, setNames] = useState<string[] | null>(null)
  const { work, error, start } = useWork()
  const reload = async () => setNames(await api.listAccounts())
  useEffect(() => { start('Đang lấy danh sách tài khoản…', reload) }, [])
  return (
    <Modal title="Repo này dùng tài khoản GitHub nào?" onClose={() => { if (!work) onClose() }}>
      <p className="text-mute">App thử kết nối trước, được mới lưu. Terminal cũng sẽ dùng tài khoản này cho repo.</p>
      <div className="flex flex-col gap-1.5">
        {names?.map(n => (
          <button key={n} className="btn justify-between py-2" disabled={!!work}
            onClick={() => start(`Đang thử kết nối bằng ${n}…`, async () => { await api.setAccount(repo, n); onDone() })}>
            {n}{n === current && <span className="text-mute">đang dùng</span>}
          </button>
        ))}
        {names?.length === 0 && <p>Chưa có tài khoản GitHub nào trên máy.</p>}
      </div>
      {work && <Working label={work} />}
      <Err text={error} />
      <Buttons>
        <button className="btn mr-auto" disabled={!!work}
          onClick={() => start('Hãy đăng nhập trên trình duyệt vừa mở…', async () => { await api.login(); await reload() })}>Thêm tài khoản…</button>
        <button className="btn" disabled={!!work} onClick={onClose}>Đóng</button>
      </Buttons>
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
    <Modal title="Clone repo" onClose={() => { if (!work) onClose() }}>
      <form className="flex flex-col gap-3" onSubmit={submit(() => {
        if (ready) start('Đang clone…', async () => onDone(await api.clone(url, parent, choose ? account : null)))
      })}>
        <Field label="Địa chỉ repo"><input data-focus value={url} disabled={!!work} placeholder="https://github.com/…" onChange={e => setUrl(e.target.value)} /></Field>
        {choose && (
          <Field label="Tài khoản GitHub">
            <select value={account} disabled={!!work} onChange={e => setAccount(e.target.value)}>
              <option value="">Chọn tài khoản</option>
              {names.map(n => <option key={n}>{n}</option>)}
            </select>
          </Field>
        )}
        <Field label="Đặt trong thư mục">
          <span className="flex gap-2">
            <input className="flex-1" value={parent} disabled={!!work} onChange={e => setParent(e.target.value)} />
            <button type="button" className="btn" disabled={!!work} onClick={async () => setParent(await open({ directory: true }) ?? parent)}>Chọn…</button>
          </span>
        </Field>
        {work && <Working label={work} />}
        <Err text={error} />
        <Buttons>
          <button type="button" className="btn" disabled={!!work} onClick={onClose}>Đóng</button>
          <button className="btn btn-main" disabled={!ready || !!work}>Clone</button>
        </Buttons>
      </form>
    </Modal>
  )
}

export function BranchDialog({ from, onRun, onClose }: { from: string; onRun: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  return (
    <Modal title="Tạo nhánh" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={submit(() => { if (name.trim()) onRun(name.trim()) })}>
        <p className="text-mute truncate">Bắt đầu từ: {from}. Tạo xong sẽ chuyển sang nhánh mới.</p>
        <Field label="Tên nhánh"><input data-focus value={name} onChange={e => setName(e.target.value)} /></Field>
        <Buttons>
          <button type="button" className="btn" onClick={onClose}>Đóng</button>
          <button className="btn btn-main" disabled={!name.trim()}>Tạo nhánh</button>
        </Buttons>
      </form>
    </Modal>
  )
}

export function StashDialog({ onRun, onClose }: { onRun: (message: string, untracked: boolean) => void; onClose: () => void }) {
  const [message, setMessage] = useState('')
  const [untracked, setUntracked] = useState(true)
  return (
    <Modal title="Cất thay đổi vào stash" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={submit(() => onRun(message.trim(), untracked))}>
        <Field label="Tên (không bắt buộc)"><input data-focus value={message} onChange={e => setMessage(e.target.value)} /></Field>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={untracked} onChange={e => setUntracked(e.target.checked)} /> Gồm cả file chưa được Git theo dõi
        </label>
        <Buttons>
          <button type="button" className="btn" onClick={onClose}>Đóng</button>
          <button className="btn btn-main">Stash</button>
        </Buttons>
      </form>
    </Modal>
  )
}

const MODES: [ResetMode, string][] = [
  ['soft', 'Soft: giữ mọi thay đổi, để ở phần đã stage'],
  ['mixed', 'Mixed: giữ mọi thay đổi, để ở phần chưa stage'],
  ['hard', 'Hard: xóa mọi thay đổi chưa commit'],
]

export function ResetDialog({ branch, commit, onRun, onClose }: {
  branch: string; commit: Commit; onRun: (mode: ResetMode) => void; onClose: () => void
}) {
  const [mode, setMode] = useState<ResetMode>('mixed')
  return (
    <Modal title={`Reset ${branch} về commit này?`} onClose={onClose}>
      <p className="truncate"><span className="font-mono">{commit.id.slice(0, 7)}</span> {commit.subject}</p>
      <p className="text-mute">Các commit mới hơn sẽ không còn trên {branch}.</p>
      {MODES.map(([m, label]) => (
        <label key={m} className={`flex items-center gap-2 ${m === 'hard' ? 'text-del' : ''}`}>
          <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} /> {label}
        </label>
      ))}
      <Buttons>
        <button className="btn" data-focus onClick={onClose}>Đóng</button>
        <button className={`btn ${mode === 'hard' ? 'btn-danger' : 'btn-main'}`} onClick={() => onRun(mode)}>Reset {mode}</button>
      </Buttons>
    </Modal>
  )
}

export interface Confirm { title: string; items: string[]; note?: string; action: string; run: () => void }

export function ConfirmDialog({ confirm, onClose }: { confirm: Confirm; onClose: () => void }) {
  return (
    <Modal title={confirm.title} onClose={onClose}>
      <ul className="max-h-60 overflow-y-auto border border-line rounded px-3 py-1.5 break-all">{confirm.items.map(i => <li key={i}>{i}</li>)}</ul>
      {confirm.note && <p className="text-del">{confirm.note}</p>}
      <Buttons>
        <button className="btn" data-focus onClick={onClose}>Đóng</button>
        <button className="btn btn-danger" onClick={confirm.run}>{confirm.action}</button>
      </Buttons>
    </Modal>
  )
}
