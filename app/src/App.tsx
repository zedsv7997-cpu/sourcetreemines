import { open } from '@tauri-apps/plugin-dialog'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { api, PAGE, type Account, type Branch, type Commit, type FileChange, type Stash, type StashOp, type Status } from './api'
import { Changes, type Draft } from './Changes'
import { AccountDialog, BranchDialog, CloneDialog, ConfirmDialog, ResetDialog, StashDialog, type Confirm } from './Dialogs'
import { History } from './History'
import { Sidebar } from './Sidebar'
import { errorText, Menu, menuAt, type MenuItem, type MenuState } from './ui'

interface Data { repo: string; status: Status; branches: Branch[]; stashes: Stash[]; commits: Commit[]; account: Account }

type Dialog =
  | { kind: 'account'; then?: () => void }
  | { kind: 'clone' }
  | { kind: 'branch'; start: string; from: string }
  | { kind: 'reset'; commit: Commit; branch: string }
  | { kind: 'stash' }
  | { kind: 'confirm'; confirm: Confirm }

const name = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

export function App() {
  const [repos, setRepos] = useState<string[]>([])
  const [repo, setRepo] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [network, setNetwork] = useState(false)
  const [error, setError] = useState<{ text: string; account: boolean } | null>(null)
  const [noGit, setNoGit] = useState(false)
  const [view, setView] = useState<'changes' | 'history'>('changes')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})

  const repoRef = useRef<string | null>(null)
  const busyRef = useRef(false)
  const loadId = useRef(0)
  const pages = useRef(1)

  const fail = useCallback(async (e: unknown) => {
    const text = errorText(e)
    if (text === 'CANCELLED') return
    if (text === 'GIT_NOT_FOUND') return setNoGit(true)
    setError({ text, account: await api.accountHint(text) })
  }, [])

  /** Lần tải sau luôn thắng lần trước, và chỉ nhận dữ liệu của repo đang mở. */
  const refresh = useCallback(async () => {
    const repo = repoRef.current
    if (!repo) return
    const id = ++loadId.current
    try {
      const [status, branches, stashes, account, ...log] = await Promise.all([
        api.status(repo), api.branches(repo), api.stashes(repo), api.account(repo),
        ...Array.from({ length: pages.current }, (_, i) => api.log(repo, i * PAGE)),
      ])
      if (id === loadId.current) setData({ repo, status, branches, stashes, account, commits: log.flat() })
    } catch (e) {
      if (id === loadId.current) await fail(e)
    }
  }, [fail])

  const show = useCallback(async (path: string | null) => {
    repoRef.current = path
    pages.current = 1
    loadId.current++
    setRepo(path)
    setData(null)
    setError(null)
    await refresh()
  }, [refresh])

  const openRepo = useCallback(async (path: string) => {
    try {
      const root = await api.openRepo(path)
      setRepos(list => list.includes(root) ? list : [...list, root])
      await show(root)
    } catch (e) {
      await fail(e)
    }
  }, [show, fail])

  useEffect(() => {
    api.repos().then(r => {
      setRepos(r.repos)
      const first = r.last ?? r.repos[0]
      if (first) return show(first)
    }).catch(fail)
  }, [show, fail])

  useEffect(() => {
    const focus = () => { if (!busyRef.current) refresh() }
    addEventListener('focus', focus)
    return () => removeEventListener('focus', focus)
  }, [refresh])

  const run = async (label: string, action: () => Promise<void>, isNetwork = false) => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(label)
    setNetwork(isNetwork)
    setError(null)
    setDialog(null)
    let ok = true
    try { await action() } catch (e) { ok = false; await fail(e) }
    await refresh()
    busyRef.current = false
    setBusy(null)
    return ok
  }

  if (noGit) return (
    <main className="h-full grid place-content-center gap-3 text-center">
      <h1 className="text-lg font-semibold">Không tìm thấy Git trên máy</h1>
      <p className="text-mute">Cài Git for Windows từ git-scm.com rồi mở lại app.</p>
    </main>
  )

  const loaded = data?.repo === repo ? data : null
  const current = loaded?.status.branch ?? null

  const online = (label: string, action: (repo: string) => Promise<void>) => {
    if (!loaded || !repo) return
    const go = () => run(label, () => action(repo), true)
    if (loaded.account.needed && !loaded.account.username) setDialog({ kind: 'account', then: go })
    else go()
  }

  const draft = repo ? drafts[repo] : undefined
  const setDraft = (d: Draft | undefined) => { if (repo) setDrafts(all => ({ ...all, [repo]: d })) }

  const setAmend = async (on: boolean) => {
    if (!repo) return
    if (!on) return setDraft(draft?.text ? { ...draft, amend: false } : undefined)
    try {
      const last = await api.lastCommit(repo)
      setDrafts(all => ({ ...all, [repo]: { amend: true, pushed: last.pushed, text: all[repo]?.text.trim() ? all[repo].text : last.message } }))
    } catch (e) {
      await fail(e)
    }
  }

  const commit = async (message: string, amend: boolean) => {
    if (repo && await run('Đang commit…', () => api.commit(repo, message, amend))) setDrafts(all => ({ ...all, [repo]: undefined }))
  }

  const confirm = (c: Omit<Confirm, 'run'>, label: string, action: () => Promise<void>) =>
    setDialog({ kind: 'confirm', confirm: { ...c, run: () => run(label, action) } })

  const discard = (files: FileChange[]) => {
    const gone = files.filter(f => f.untracked).length
    confirm({
      title: `Bỏ thay đổi ở ${files.length} file?`,
      items: files.map(f => f.untracked ? `${f.path} (xóa hẳn file)` : f.path),
      note: gone ? `Không lấy lại được. ${gone} file chưa được Git theo dõi sẽ bị xóa khỏi ổ đĩa.` : 'Không lấy lại được các thay đổi này.',
      action: 'Bỏ thay đổi',
    }, 'Đang bỏ thay đổi…', () => api.discard(repo!, files.map(f => f.path)))
  }

  const abort = () => confirm(
    { title: 'Hủy merge đang dở?', items: loaded!.status.files.map(f => f.path), note: 'Phần xung đột đã sửa sẽ mất.', action: 'Hủy merge' },
    'Đang hủy merge…', () => api.mergeAbort(repo!),
  )

  const checkout = (b: Branch) => { if (!b.current) run(`Đang chuyển sang ${b.name}…`, () => api.checkout(repo!, b.name, b.remote)) }

  const branchItems = (b: Branch): MenuItem[] => b.current ? [] : [
    { label: `Checkout ${b.name}`, run: () => checkout(b) },
    ...(current ? [{ label: `Merge ${b.name} vào ${current}`, run: () => { run(`Đang merge ${b.name}…`, () => api.merge(repo!, b.name)) } }] : []),
  ]

  const openMenu = (e: MouseEvent, items: MenuItem[]) => {
    const m = menuAt(e, items.map(i => ({ ...i, run: () => { setMenu(null); i.run() } })))
    if (items.length && !busyRef.current) setMenu(m)
  }

  const commitMenu = (e: MouseEvent, c: Commit) => openMenu(e, [
    ...loaded!.branches.filter(b => c.refs.some(r => r.name === b.name && (r.kind === 'remote') === b.remote && r.kind !== 'tag')).flatMap(branchItems),
    { label: 'Tạo nhánh tại đây…', run: () => setDialog({ kind: 'branch', start: c.id, from: `${c.id.slice(0, 7)} ${c.subject}` }) },
    ...(current ? [{ label: `Reset ${current} về đây…`, danger: true, run: () => setDialog({ kind: 'reset', commit: c, branch: current }) }] : []),
  ])

  const stashMenu = (e: MouseEvent, s: Stash) => {
    const act = (op: StashOp) => () => api.stashOp(repo!, s, op)
    openMenu(e, [
      { label: 'Apply (giữ lại stash)', run: () => { run('Đang lấy stash ra…', act('apply')) } },
      { label: 'Pop (lấy ra rồi xóa stash)', run: () => { run('Đang lấy stash ra…', act('pop')) } },
      {
        label: 'Xóa stash…', danger: true,
        run: () => confirm({ title: 'Xóa stash này?', items: [s.message], note: 'Các thay đổi trong stash sẽ mất.', action: 'Xóa stash' }, 'Đang xóa stash…', act('drop')),
      },
    ])
  }

  const add = async () => {
    const path = await open({ directory: true, title: 'Chọn thư mục repo' })
    if (path) await openRepo(path)
  }

  const remove = async () => {
    try {
      const r = await api.removeRepo(repo!)
      setRepos(r.repos)
      await show(r.repos[0] ?? null)
    } catch (e) {
      await fail(e)
    }
  }

  const close = () => setDialog(null)
  const { ahead = 0, behind = 0 } = loaded?.status ?? {}
  const repoMenu = (e: MouseEvent) => openMenu(e, [
    { label: 'Thêm repo có sẵn…', run: add },
    { label: 'Clone repo…', run: () => setDialog({ kind: 'clone' }) },
    ...(repo ? [{ label: `Gỡ ${name(repo)} khỏi danh sách (không xóa file)`, run: remove }] : []),
  ])

  return (
    <div className="h-full flex flex-col">
      <fieldset disabled={!!busy} className="contents">
        <header className="flex items-center gap-2 px-3 py-2 border-b border-line bg-panel">
          {repos.length > 0 && (
            <select className="font-semibold max-w-64" aria-label="Repo" title={repo ?? ''} value={repo ?? ''} onChange={e => openRepo(e.target.value)}>
              {repos.map(r => <option key={r} value={r} title={r}>{name(r)}</option>)}
            </select>
          )}
          <button className="btn" onClick={repoMenu}>Repo ▾</button>
          {loaded && <>
            <span className="w-px self-stretch bg-line mx-1" />
            <button className="btn" onClick={() => online('Đang fetch…', api.fetch)}>Fetch</button>
            <button className="btn" onClick={() => online('Đang pull…', api.pull)}>Pull{behind > 0 && ` ↓${behind}`}</button>
            <button className="btn" onClick={() => online('Đang push…', api.push)}>Push{ahead > 0 && ` ↑${ahead}`}</button>
            <button className="btn" disabled={!loaded.status.oid} onClick={() => setDialog({ kind: 'branch', start: loaded.status.oid!, from: current ?? 'HEAD' })}>Nhánh mới</button>
            <button className="btn" disabled={!loaded.status.oid || !loaded.status.files.length} onClick={() => setDialog({ kind: 'stash' })}>Stash</button>
            {loaded.account.needed && (
              <button className={`btn ml-auto ${loaded.account.username ? '' : 'border-warn text-warn'}`} onClick={() => setDialog({ kind: 'account' })}>
                {loaded.account.username ? `Tài khoản: ${loaded.account.username}` : 'Chưa chọn tài khoản'}
              </button>
            )}
          </>}
        </header>
      </fieldset>

      {error && (
        <div role="alert" className="flex items-start gap-3 px-3 py-2 bg-del-soft text-del border-b border-line">
          <pre className="flex-1 font-mono text-[12px] whitespace-pre-wrap max-h-40 overflow-y-auto select-text">{error.text}</pre>
          {error.account && loaded?.account.needed && <button className="btn" onClick={() => setDialog({ kind: 'account' })}>Đổi tài khoản</button>}
          <button className="btn" onClick={() => setError(null)}>Đóng</button>
        </div>
      )}

      <fieldset disabled={!!busy} className="contents">
        <div className="flex flex-1 min-h-0">
          {loaded && repo ? <>
            <Sidebar view={view} changes={loaded.status.files.length} branches={loaded.branches} stashes={loaded.stashes}
              onView={setView} onCheckout={checkout} onStashMenu={stashMenu}
              onBranchMenu={(e, b) => openMenu(e, branchItems(b))} />
            {view === 'changes'
              ? <Changes key={repo} repo={repo} status={loaded.status} draft={draft} onDraft={setDraft} onAmend={setAmend}
                  onStage={p => run('Đang stage…', () => api.stage(repo, p))}
                  onUnstage={p => run('Đang bỏ stage…', () => api.unstage(repo, p))}
                  onDiscard={discard} onAbort={abort} onCommit={commit}
                  onEdit={p => api.editConflict(repo, p).catch(fail)} />
              : <History key={repo} repo={repo} commits={loaded.commits} onMenu={commitMenu} onMore={() => { pages.current++; refresh() }} />}
          </> : (
            <main className="flex-1 grid place-content-center gap-4 text-center">
              {repo ? <p className="text-mute">{error ? `Không mở được ${repo}` : 'Đang mở repo…'}</p> : <>
                <p>Chưa có repo nào.</p>
                <p className="flex gap-2">
                  <button className="btn btn-main" onClick={add}>Thêm repo có sẵn…</button>
                  <button className="btn" onClick={() => setDialog({ kind: 'clone' })}>Clone repo…</button>
                </p>
              </>}
            </main>
          )}
        </div>
      </fieldset>

      {busy && (
        <footer role="status" className="flex items-center gap-3 px-3 py-1.5 border-t border-line bg-panel text-mute">
          <span className="flex-1">{busy}</span>
          {network && <button className="btn" onClick={() => api.cancel()}>Hủy</button>}
        </footer>
      )}

      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
      {dialog?.kind === 'account' && repo && (
        <AccountDialog repo={repo} current={loaded?.account.username ?? null} onClose={close}
          onDone={() => { close(); setError(null); if (dialog.then) dialog.then(); else refresh() }} />
      )}
      {dialog?.kind === 'clone' && <CloneDialog onClose={close} onDone={path => { close(); openRepo(path) }} />}
      {dialog?.kind === 'branch' && (
        <BranchDialog from={dialog.from} onClose={close} onRun={n => run('Đang tạo nhánh…', () => api.createBranch(repo!, n, dialog.start))} />
      )}
      {dialog?.kind === 'reset' && (
        <ResetDialog branch={dialog.branch} commit={dialog.commit} onClose={close} onRun={m => run('Đang reset…', () => api.reset(repo!, dialog.commit.id, m))} />
      )}
      {dialog?.kind === 'stash' && <StashDialog onClose={close} onRun={(m, u) => run('Đang stash…', () => api.stashPush(repo!, m, u))} />}
      {dialog?.kind === 'confirm' && <ConfirmDialog confirm={dialog.confirm} onClose={close} />}
    </div>
  )
}
