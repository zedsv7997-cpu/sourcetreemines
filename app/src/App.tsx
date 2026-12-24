import { getCurrentWindow } from '@tauri-apps/api/window'
import { open } from '@tauri-apps/plugin-dialog'
import { AlertCircle, ShieldAlert } from 'lucide-react'
import { Component, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { actions } from './actions'
import { api, type LogView, PAGE, type Account, type Branch, type Commit, type Stash, type Status, type Tag } from './api'
import { Changes, type Draft } from './Changes'
import { AccountDialog, BranchDialog, CloneDialog, ConfirmDialog, GuideDialog, ResetDialog, SignInDialog, StashDialog, TagDialog, type Confirm } from './Dialogs'
import { branchColors, line, lineName } from './graph'
import { History, StashView } from './History'
import { RearrangeDialog } from './Rearrange'
import { Sidebar } from './Sidebar'
import { known, lang, LANGS, speak, t, type Job, type Lang } from './text'
import { Start } from './Start'
import { TitleBar, type Theme, type View } from './TitleBar'
import { editMenu, ErrorBody, folder, menuAt, plain, PointerMenu, rawError, Split, TextMenu, type MenuItem, type MenuState } from './ui'

export interface Data {
  repo: string; status: Status; branches: Branch[]; tags: Tag[]; stashes: Stash[]; commits: Commit[]; account: Account; identity: string
  /** Có thể còn commit cũ chưa tải. */
  more: boolean
}

export type Ask =
  | { kind: 'account'; then?: () => void; gone?: string | null }
  /** Bắt buộc đăng nhập. `gitlab`: repo đang mở cần đúng tài khoản GitLab. */
  | { kind: 'signIn'; gitlab?: boolean; then?: () => void }
  | { kind: 'clone' }
  | { kind: 'branch'; start: string; from: string }
  | { kind: 'tag'; id: string; from: string }
  | { kind: 'reset'; commit: Commit; branch: string }
  /** `unpushed`: số commit trên cùng chưa có trên remote. */
  | { kind: 'rearrange'; branch: string; commits: Commit[]; unpushed: number }
  | { kind: 'stash' }
  | { kind: 'guide' }
  | { kind: 'confirm'; confirm: Confirm }

export type Run = (job: Job, action: () => Promise<void>, options?: { quiet?: boolean; done?: (d: Data) => string }) => Promise<boolean>

/** Mặc định như Sourcetree. */
const ALL: LogView = { all: true, remotes: true, date: true }

const readTheme = (): Theme => {
  const v = localStorage.getItem('theme')
  return v === 'light' || v === 'dark' ? v : 'system'
}

const Center = ({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) => (
  <main className="grid h-full place-content-center place-items-center gap-2.5 bg-background p-6 text-center">
    {icon && <span className="grid size-12 place-items-center text-primary" aria-hidden>{icon}</span>}
    <h1 className="text-lg">{title}</h1>{children}
  </main>
)

/** Kho lạ làm hỏng một phần giao diện thì chỉ phần đó báo lỗi, không trắng cả cửa sổ. Đổi `key` là vẽ lại. */
class Guard extends Component<{ children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {}
  static getDerivedStateFromError(error: unknown) { return { error } }
  render() {
    const { error } = this.state
    return error === undefined ? this.props.children
      : <Center icon={<AlertCircle className="size-5 text-del" />} title={t.partBroken}><ErrorBody error={rawError(error)} /></Center>
  }
}

export function App() {
  const [repos, setRepos] = useState<string[]>([])
  const [closed, setClosed] = useState<string[]>([])
  const [repo, setRepo] = useState<string | null>(null)
  const [blank, setBlank] = useState(false)
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ title: string; text: string } | null>(null)
  const [noGit, setNoGit] = useState(false)
  const [risks, setRisks] = useState<string[]>([])
  const [view, setView] = useState<View>('changes')
  const [commitId, setCommitId] = useState<string | null>(null)
  const [jump, setJump] = useState(0)
  const [logView, setLogView] = useState<LogView>(ALL)
  const [focusCommit, setFocusCommit] = useState(0)
  const [stashId, setStashId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Ask | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})
  const [, setLang] = useState(lang)
  const [theme, setTheme] = useState<Theme>(readTheme)

  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply = () => {
      const resolved = theme === 'system' ? (media?.matches ? 'dark' : 'light') : theme
      root.dataset.theme = resolved
    }
    apply()
    if (theme === 'system') localStorage.removeItem('theme')
    else localStorage.setItem('theme', theme)
    if (theme !== 'system' || !media) return
    media.addEventListener?.('change', apply)
    return () => media.removeEventListener?.('change', apply)
  }, [theme])

  const repoRef = useRef<string | null>(null)
  const busyRef = useRef(false)
  const loadId = useRef(0)
  const pages = useRef(1)
  const viewRef = useRef(ALL)

  const fail = useCallback((e: unknown, title = t.gitError) => {
    const text = rawError(e)
    if (text === 'CANCELLED') return
    if (text === 'GIT_NOT_FOUND') return setNoGit(true)
    setError({ title, text })
  }, [])

  /** Lần tải sau luôn thắng lần trước, và chỉ nhận dữ liệu của repo đang mở. */
  const refresh = useCallback(async (): Promise<Data | null> => {
    const repo = repoRef.current
    if (!repo) return null
    const id = ++loadId.current, count = pages.current * PAGE
    try {
      const [status, branches, tags, stashes, account, identity, commits] = await Promise.all([
        api.status(repo), api.branches(repo), api.tags(repo), api.stashes(repo), api.account(repo), api.identity(repo), api.log(repo, count, viewRef.current),
      ])
      if (id !== loadId.current) return null
      const data = { repo, status, branches, tags, stashes, account, identity, commits, more: commits.length === count }
      speak(lang, account.github)
      setData(data)
      setRisks([])
      return data
    } catch (e) {
      // Repo có cài đặt đáng ngờ, từ đầu hoặc vừa đổi: phần Rust không chạy lệnh nào cho tới khi người dùng tin.
      const risks = rawError(e) === 'UNTRUSTED' ? await api.risks(repo).catch(() => []) : []
      if (id !== loadId.current) return null
      if (!risks.length) fail(e)
      else {
        setData(null)
        setRisks(risks)
      }
      return null
    }
  }, [fail])

  const show = useCallback(async (path: string | null) => {
    repoRef.current = path
    pages.current = 1
    loadId.current++
    setClosed(list => list.filter(r => r !== path))
    setRepo(path)
    setData(null)
    setRisks([])
    setError(null)
    setCommitId(null)
    await refresh()
  }, [refresh])

  const openRepo = useCallback(async (path: string, listed = false) => {
    try {
      const root = await api.openRepo(path)
      setRepos(list => list.includes(root) ? list : [...list, root])
      await show(root)
    } catch (e) {
      // Thư mục đã mất thì vẫn chuyển sang repo đó, có vậy mới gỡ được nó khỏi danh sách.
      if (listed) await show(path)
      fail(e, t.repoNotOpened)
    }
  }, [show, fail])

  useEffect(() => {
    api.repos().then(r => {
      setRepos(r.repos)
      setClosed(r.closed)
      const first = r.last ?? r.repos.find(p => !r.closed.includes(p))
      if (first) return show(first)
    }).catch(fail)
  }, [show, fail])

  useEffect(() => {
    const again = () => { if (!busyRef.current) refresh() }
    const key = (e: KeyboardEvent) => { if (e.key === 'F5') again() }
    addEventListener('focus', again)
    addEventListener('keydown', key)
    return () => { removeEventListener('focus', again); removeEventListener('keydown', key) }
  }, [refresh])

  const loaded = data?.repo === repo ? data : null
  const branch = loaded?.status.branch ?? loaded?.status.rebasing
  const colors = useMemo(() => branchColors((loaded?.branches ?? []).map(b => lineName(b.name, b.remote))), [loaded?.branches])
  const here = line(colors.get(branch ?? '') ?? 0)
  useEffect(() => document.documentElement.style.setProperty('--here', here), [here])

  const work = async (network: boolean, job: Job, action: () => Promise<void>, { quiet, done }: Parameters<Run>[2] = {}) => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    setError(null)
    setDialog(null)
    let note: string | number | undefined
    // Việc nhanh thì không báo "Đang…", để khỏi nhấp nháy.
    const timer = setTimeout(() => {
      note = toast.loading(job.doing, network ? { action: { label: t.stop, onClick: () => api.cancel() } } : undefined)
    }, network ? 0 : 400)
    let error: unknown
    try { await action() } catch (e) { error = rawError(e) }
    const data = await refresh()
    clearTimeout(timer)
    toast.dismiss(note)
    busyRef.current = false
    setBusy(false)
    if (error === undefined) {
      if (!quiet) toast.success(data && done ? done(data) : job.done)
      return true
    }
    // Dừng giữa chừng thì phần Thay đổi có thanh chỉ cách đi tiếp. Dừng vì xung đột hoặc vì không còn gì
    // để thêm thì thanh đó nói rõ hơn câu của Git.
    const stopped = data?.status.state
    if (stopped) setView('changes')
    if (!stopped || !/CONFLICT|is now empty/.test(String(error))) fail(error, job.failed)
    return false
  }
  const run: Run = (...args) => work(false, ...args)
  const online: Run = async (...args) => {
    const go = () => work(true, ...args)
    if (!loaded?.account.needed) return go()
    // Repo có thể cần cả GitHub lẫn GitLab nên đăng nhập xong thì xem lại từ đầu.
    const then = () => { online(...args) }
    try {
      const missing = await api.missingAccount(loaded.repo)
      if (!missing) return go()
      setDialog(missing === 'gitlab' ? { kind: 'signIn', gitlab: true, then } : { kind: 'account', then, gone: loaded.account.username })
    } catch (e) {
      fail(e)
      await refresh()
    }
    return false
  }

  const act = loaded && actions(loaded, run, online, setDialog, fail)
  const openMenu = (e: MouseEvent, items: MenuItem[]) => { const m = menuAt(e, items); if (!busyRef.current) setMenu(m) }

  const changeLog = (v: LogView) => {
    viewRef.current = v
    setLogView(v)
    return refresh()
  }

  /** Nhánh cũ có thể nằm ngoài các trang đã tải: tải thêm tới khi thấy. Đang lọc nhánh thì thôi lọc. */
  const goto = async (id: string) => {
    setView('history')
    setCommitId(id)
    let d = loaded
    if (d && !d.commits.some(c => c.id === id) && !(logView.all && logView.remotes)) d = await changeLog({ ...logView, all: true, remotes: true })
    while (d && !d.commits.some(c => c.id === id) && d.more) {
      pages.current *= 2
      d = await refresh()
    }
    setJump(n => n + 1)
  }

  /** Commit cuối đã khác (chuyển nhánh, pull…) hoặc có thao tác đang dở thì thôi amend, chỉ giữ nội dung người dùng tự gõ. */
  const live = (d: Draft | undefined) => !d?.amend || (d.oid === loaded?.status.oid && !loaded?.status.state) ? d
    : d.text === d.message ? undefined : { ...d, amend: false }
  const draft = live(repo ? drafts[repo] : undefined)
  const setDraft = (d: Draft | undefined) => { if (repo) setDrafts(all => ({ ...all, [repo]: d })) }

  const setAmend = async (on: boolean) => {
    if (!repo) return
    if (!on) return setDraft(draft?.text ? { ...draft, amend: false } : undefined)
    try {
      const last = await api.lastCommit(repo)
      setDrafts(all => {
        const text = live(all[repo])?.text
        return { ...all, [repo]: { amend: true, oid: loaded?.status.oid, ...last, text: text?.trim() ? text : last.message } }
      })
    } catch (e) {
      fail(e)
    }
  }

  const commit = async (message: string, amend: boolean, andPush: boolean) => {
    if (!repo || !await run(amend ? t.jobs.amend : t.jobs.commit(branch ?? null), () => api.commit(repo, message, amend))) return
    setDrafts(all => ({ ...all, [repo]: undefined }))
    if (andPush) online(t.jobs.push(branch ?? null), () => api.push(repo, false))
  }

  /** Mở kho từ New tab thì tab của kho thay chỗ nó. */
  const enter = (path: string, listed?: boolean) => {
    setBlank(false)
    return openRepo(path, listed)
  }

  /** Thêm repo bằng cách nào cũng phải có ít nhất một tài khoản. */
  const signedIn = async (then: () => void) => {
    try {
      if (await api.anySignedIn()) return then()
      setDialog({ kind: 'signIn', then })
    } catch (e) {
      fail(e)
    }
  }
  const add = () => signedIn(async () => {
    const path = await open({ directory: true, title: t.pickRepo })
    if (path) await enter(path)
  })
  const create = () => signedIn(async () => {
    const path = await open({ directory: true, title: t.pickNew })
    if (!path) return
    try {
      await api.createRepo(path)
      await enter(path)
    } catch (e) {
      fail(e)
    }
  })

  const tabs = repos.filter(r => !closed.includes(r))
  /** Đi qua `openRepo` để lần sau mở app vẫn ở tab này. */
  const toTab = (path: string | undefined) => path ? openRepo(path, true) : show(null)
  const closeTab = (path: string) => {
    if (busyRef.current) return
    setClosed(list => [...list, path])
    const at = tabs.indexOf(path)
    if (path === repo) toTab(tabs[at + 1] ?? tabs[at - 1])
    api.closeRepo(path).catch(fail)
  }
  const newTab = () => {
    if (busyRef.current) return
    setBlank(true)
    if (repo) show(null)
  }
  const closeNewTab = () => {
    setBlank(false)
    if (!repo) toTab(tabs.at(-1))
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'w') return
      e.preventDefault()
      if (dialog || e.repeat) return
      if (repo) closeTab(repo)
      else closeNewTab()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const remove = async (path: string) => {
    try {
      const r = await api.removeRepo(path)
      setRepos(r.repos)
      setClosed(list => list.filter(p => p !== path))
      if (path === repo) await show(r.repos.find(p => !closed.includes(p)) ?? null)
    } catch (e) {
      fail(e)
    }
  }

  const trust = async () => {
    try {
      await api.trustRepo(repo!, risks)
      await refresh()
    } catch (e) {
      fail(e)
    }
  }

  const changeLang = (to: Lang) => {
    toast.dismiss()
    speak(to, loaded?.account.github)
    setLang(to)
    setError(null)
    refresh()
  }

  const close = () => setDialog(null)
  const clone = () => signedIn(() => setDialog({ kind: 'clone' }))
  const chooseAccount = () => setDialog(loaded?.account.gitlab ? { kind: 'signIn', gitlab: true } : { kind: 'account' })
  const status = loaded?.status
  const stash = view === 'stash' ? loaded?.stashes.find(s => s.id === stashId) : undefined
  const activeView: View = view === 'stash' && !stash ? 'changes' : view
  const langMenu: MenuItem[] = LANGS.map(([l, label]) => ({ label, checked: l === lang, run: () => changeLang(l) }))
  const themeMenu: MenuItem[] = ([
    ['system', t.themeSystem],
    ['light', t.themeLight],
    ['dark', t.themeDark],
  ] as [Theme, string][]).map(([mode, label]) => ({ label, checked: mode === theme, run: () => setTheme(mode) }))
  const newBranch = () => status?.oid && setDialog({ kind: 'branch', start: status.oid, from: branch ?? status.oid.slice(0, 7) })
  const newTag = () => status?.oid && setDialog({ kind: 'tag', id: status.oid, from: branch ?? status.oid.slice(0, 7) })
  const localBranches = loaded?.branches.filter(b => !b.remote) ?? []
  const remoteBranches = loaded?.branches.filter(b => b.remote) ?? []
  const otherLocal = localBranches.filter(b => !b.current)
  const mergeMenu: MenuItem[] = loaded && status?.branch ? [
    ...otherLocal.map(b => ({ label: b.name, run: () => { run(t.jobs.merge(b.name, status.branch!), () => api.merge(repo!, b.name)) } })),
    ...(otherLocal.length && remoteBranches.length ? ['-' as const] : []),
    ...remoteBranches.map(b => ({ label: b.name, run: () => { run(t.jobs.merge(b.name, status.branch!), () => api.merge(repo!, b.name)) } })),
  ] : []
  const removeItem = (path: string): MenuItem => ({ label: t.removeRepo(folder(path)), run: () => { remove(path) } })
  const addItems: MenuItem[] = [{ label: t.addRepo, run: add }, { label: t.cloneRepo, run: clone }, { label: t.createRepo, run: create }]
  const addMenu: MenuItem[] = [
    ...repos.filter(r => closed.includes(r)).map(r => ({ label: folder(r), run: () => { enter(r, true) }, onMenu: (e: MouseEvent) => openMenu(e, [removeItem(r)]) })),
    ...(closed.length ? ['-' as const] : []),
    ...addItems,
  ]

  const pull = () => { online(t.jobs.pull, () => api.pull(repo!)) }
  const push = () => { act?.push() }
  const fetch = () => { online(t.jobs.fetch, () => api.fetch(repo!), { done: d => t.fetched(d.status.behind) }) }
  const pushStash = () => setDialog({ kind: 'stash' })
  const unstaged = status?.files.filter(f => !f.conflict && f.worktree !== ' ') ?? []
  const loose = unstaged.filter(f => !f.nested)
  const discard = () => act && act.discard(loose)
  const openFolder = () => { api.openFolder(repo!).catch(fail) }
  const openTerminal = (path = repo!) => { api.openTerminal(path).catch(fail) }
  const openRemote = (path = repo!) => { api.openRemote(path).catch(fail) }
  const toCommit = () => { setView('changes'); setFocusCommit(n => n + 1) }
  const stage = (p: string[]) => run(t.jobs.stage, () => api.stage(repo!, p), { quiet: true })
  const unstage = (p: string[]) => run(t.jobs.unstage, () => api.unstage(repo!, p), { quiet: true })
  const guide = () => setDialog({ kind: 'guide' })
  const closeItem = (path: string): MenuItem => ({ label: t.closeTab(folder(path)), run: () => closeTab(path) })
  const off = !status, empty = !status?.oid
  const settingsMenu: MenuItem[] = [{ label: t.theme, items: themeMenu }, { label: t.language, items: langMenu }]
  const staged = status?.files.filter(f => !f.conflict && f.index !== ' ') ?? []
  const menus: [string, MenuItem[]][] = [
    [t.menuFile, [
      { label: t.newTab, run: newTab }, '-', ...addItems,
      ...(repo ? ['-' as const, closeItem(repo), removeItem(repo)] : []),
      '-', { label: t.exit, run: () => { getCurrentWindow().close() } },
    ]],
    [t.menuEdit, editMenu()],
    [t.menuView, [
      { label: t.changes, disabled: off, run: () => setView('changes') }, { label: t.history, disabled: off, run: () => setView('history') }, { label: t.search, disabled: off, run: () => setView('search') },
      '-', { label: t.refresh, disabled: !repo, run: () => { refresh() } },
    ]],
    [t.menuRepo, [
      { label: t.pull, disabled: off, run: pull }, { label: t.push, disabled: off, run: push }, ...(act?.forcePush ? [{ label: t.forcePush, danger: true, run: act.forcePush }] : []), { label: t.fetch, disabled: off, run: fetch },
      '-', { label: `${t.branchRun}…`, disabled: empty, run: newBranch }, { label: `${t.tagRun}…`, disabled: empty, run: newTag },
      ...(mergeMenu.length ? [{ label: t.mergeBtn, items: mergeMenu }] : []),
      '-', { label: `${t.stash}…`, disabled: empty || !status?.files.length, run: pushStash },
    ]],
    [t.menuActions, [
      { label: t.commitNav, disabled: off, run: toCommit }, '-',
      { label: t.stageAll, disabled: !unstaged.length, run: () => stage(unstaged.map(f => f.path)) }, { label: t.unstageAll, disabled: !staged.length, run: () => unstage(staged.map(f => f.path)) },
      { label: t.discard, disabled: !loose.length, run: discard },
      '-', { label: t.openRemote, disabled: off, run: () => openRemote() }, { label: t.openTerminal, disabled: off, run: () => openTerminal() }, { label: t.openFolder, disabled: off, run: openFolder },
    ]],
    [t.menuTools, [...settingsMenu, ...(loaded?.account.needed ? ['-' as const, { label: t.account, run: chooseAccount }] : [])]],
    [t.menuHelp, [{ label: t.guideBtn, run: guide }]],
  ]

  const changes = (bare: boolean) => loaded && act && status && repo && (
    <Changes key={repo} repo={repo} status={status} draft={draft} focusCommit={focusCommit} identity={loaded.identity} recent={loaded.commits.slice(0, 10)} bare={bare}
      onDraft={setDraft} onAmend={setAmend} onStage={stage} onUnstage={unstage} onMenu={openMenu}
      onDiscard={act.discard} onHunk={act.hunk} onStep={act.resume} onCommit={commit} onEdit={p => api.editConflict(repo, p).catch(fail)} />
  )
  const page = loaded && act && status && repo && (
    <Split id="main" fixed={0} size={212} min={170}>
      <Sidebar status={status} view={activeView} onView={setView} account={loaded.account}
        branches={loaded.branches} tags={loaded.tags} stashes={loaded.stashes} stash={stash?.id ?? null}
        onGoto={goto} onCheckout={act.checkout} onAccount={chooseAccount}
        onStash={s => { setView('stash'); setStashId(s.id) }}
        onBranchMenu={(e, b) => openMenu(e, act.branchMenu(b))} onTagMenu={(e, t) => openMenu(e, act.tagMenu(t))}
        onStashMenu={(e, s) => openMenu(e, act.stashMenu(s))} />
      <div className="h-full bg-background">
        <Guard key={`${repo} ${view}`}>
          {view === 'history' || view === 'search'
            ? <History repo={repo} commits={loaded.commits} more={loaded.more} names={colors} selected={commitId} jump={jump} view={logView} searching={view === 'search'}
                work={status.files.length ? { oid: status.oid, pane: changes(true) } : null} onView={changeLog} onSelect={setCommitId} onGoto={goto}
                onMenu={(e, c) => openMenu(e, act.commitMenu(c))} onMore={() => { pages.current++; refresh() }} />
            : stash ? <StashView key={stash.id} repo={repo} stash={stash} onOp={act.stashOp} />
            : changes(false)}
        </Guard>
      </div>
    </Split>
  )

  // Đổi `key` để phần đã ghi nhớ cũng được vẽ lại bằng thứ tiếng mới.
  return (
    <TextMenu key={lang} className="flex h-full flex-col bg-sidebar">
      <TitleBar repos={tabs} repo={repo} blank={blank} menus={menus} addMenu={addMenu} mergeMenu={mergeMenu} settingsMenu={settingsMenu} busy={busy} status={status ?? null}
        onSelectRepo={r => openRepo(r, true)} onCloseTab={closeTab} onTabMenu={(e, r) => openMenu(e, [closeItem(r), removeItem(r)])} onNewTab={newTab} onCloseNewTab={closeNewTab}
        onAdd={add} onClone={clone} onCreate={create} onCommit={toCommit}
        onPull={pull} onPush={push} onFetch={fetch} onStash={pushStash} onDiscard={discard} onNewBranch={newBranch} onNewTag={newTag}
        onOpenFolder={openFolder} onOpenTerminal={() => openTerminal()} onOpenRemote={() => openRemote()} />

      {error && (
        <div role="alert" className="flex shrink-0 items-start gap-2.5 border-b bg-del/10 py-2.5 pr-2.5 pl-4">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-del" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-del">{error.title}</p>
            <ErrorBody error={error.text} />
          </div>
          {known(error.text) === 'account' && loaded?.account.needed && <Button variant="outline" size="sm" onClick={chooseAccount}>{t.switchAccount}</Button>}
          <Button variant="ghost" size="sm" onClick={() => setError(null)}>{t.dismiss}</Button>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <fieldset disabled={busy} className="contents"><Guard key={repo}>
          {noGit ? <Center icon={<AlertCircle className="size-5 text-del" />} title={t.noGit}><p className="max-w-80 text-muted-foreground">{t.noGitHelp}</p></Center>
          : page || (repo && risks.length ? (
            <Center icon={<ShieldAlert className="size-5 text-warn" />} title={t.askTrust(folder(repo))}>
              <p className="max-w-120 text-balance text-muted-foreground">{t.askTrustHelp}</p>
              <ul className="max-h-60 max-w-xl overflow-y-auto rounded-md border bg-surface-2 px-3 py-2 text-left font-mono text-[12px] break-all select-text">
                {risks.map(r => <li key={r}>{plain(r)}</li>)}
              </ul>
              <div className="mt-2 flex gap-2">
                <Button size="lg" onClick={() => remove(repo)}>{t.dropRepo}</Button>
                <Button size="lg" variant="outline" onClick={trust}>{t.trustRepo}</Button>
              </div>
            </Center>
          ) : repo ? <Center title={error ? t.notOpened(folder(repo)) : t.opening} /> : (
            <Start repos={repos} onOpen={r => { enter(r, true) }} onMenu={(e, r) => openMenu(e, [removeItem(r)])} onRemote={openRemote} onTerminal={openTerminal} />
          ))}
        </Guard></fieldset>
      </div>

      {menu && <PointerMenu menu={menu} onClose={() => setMenu(null)} />}
      {dialog?.kind === 'account' && repo && (
        <AccountDialog repo={repo} current={loaded?.account.username ?? null} gone={dialog.gone} onClose={() => { close(); refresh() }}
          onDone={() => { close(); setError(null); if (dialog.then) dialog.then(); else refresh() }} />
      )}
      {dialog?.kind === 'signIn' && (
        <SignInDialog gitlab={dialog.gitlab} onClose={() => { close(); refresh() }}
          onDone={() => { close(); setError(null); refresh(); dialog.then?.() }} />
      )}
      {dialog?.kind === 'guide' && <GuideDialog onClose={close} />}
      {dialog?.kind === 'clone' && <CloneDialog onClose={close} onDone={path => { close(); enter(path) }} />}
      {dialog?.kind === 'branch' && (
        <BranchDialog from={dialog.from} onClose={close} onRun={n => run(t.jobs.createBranch(n), () => api.createBranch(repo!, n, dialog.start))} />
      )}
      {dialog?.kind === 'tag' && (
        <TagDialog from={dialog.from} remote={!!loaded?.branches.some(b => b.remote)} onClose={close} onRun={async (n, message, push) => {
          if (await run(t.jobs.createTag(n), () => api.createTag(repo!, n, dialog.id, message)) && push) online(t.jobs.pushTag(n), () => api.pushTag(repo!, n))
        }} />
      )}
      {dialog?.kind === 'reset' && (
        <ResetDialog branch={dialog.branch} commit={dialog.commit} onClose={close}
          onRun={m => run(t.jobs.reset(dialog.branch, dialog.commit.id.slice(0, 7)), () => api.reset(repo!, dialog.commit.id, m))} />
      )}
      {dialog?.kind === 'stash' && <StashDialog onClose={close} onRun={(m, u) => run(t.jobs.stash, () => api.stashPush(repo!, m, u))} />}
      {dialog?.kind === 'rearrange' && (
        <RearrangeDialog {...dialog} onClose={close} onRun={todo => run(t.jobs.rearrange(dialog.branch), () => api.rearrange(repo!, todo))} />
      )}
      {dialog?.kind === 'confirm' && <ConfirmDialog confirm={dialog.confirm} onClose={close} />}
      <Toaster position="bottom-right" containerAriaLabel={t.notices} />
    </TextMenu>
  )
}
