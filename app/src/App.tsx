import { open } from '@tauri-apps/plugin-dialog'
import { AlertCircle, ShieldAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { actions } from './actions'
import { api, PAGE, type Account, type Branch, type Commit, type Stash, type Status, type Tag } from './api'
import { Changes, type Draft } from './Changes'
import { AccountDialog, BranchDialog, CloneDialog, ConfirmDialog, ResetDialog, SignInDialog, StashDialog, TagDialog, type Confirm } from './Dialogs'
import { branchColors, line, lineName } from './graph'
import { History, StashView } from './History'
import { RearrangeDialog } from './Rearrange'
import { Sidebar } from './Sidebar'
import { known, lang, LANGS, speak, t, type Job, type Lang } from './text'
import { TitleBar, type Theme, type View } from './TitleBar'
import { AppLogo, ErrorBody, menuAt, PointerMenu, rawError, Split, TextMenu, type MenuItem, type MenuState } from './ui'

export interface Data {
  repo: string; status: Status; branches: Branch[]; tags: Tag[]; stashes: Stash[]; commits: Commit[]; account: Account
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
  | { kind: 'confirm'; confirm: Confirm }

export type Run = (job: Job, action: () => Promise<void>, options?: { quiet?: boolean; done?: (d: Data) => string }) => Promise<boolean>

const folder = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

const readTheme = (): Theme => {
  const v = localStorage.getItem('theme')
  return v === 'light' || v === 'dark' ? v : 'system'
}

const Center = ({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) => (
  <main className="grid h-full place-content-center place-items-center gap-2.5 bg-background p-6 text-center">
    {icon && <span className="grid size-12 place-items-center rounded-2xl border bg-surface-2 text-primary shadow-2xs" aria-hidden>{icon}</span>}
    <h1 className="text-base font-semibold">{title}</h1>{children}
  </main>
)

export function App() {
  const [repos, setRepos] = useState<string[]>([])
  const [repo, setRepo] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ title: string; text: string } | null>(null)
  const [noGit, setNoGit] = useState(false)
  const [risks, setRisks] = useState<string[]>([])
  const [view, setView] = useState<View>('changes')
  const [commitId, setCommitId] = useState<string | null>(null)
  const [jump, setJump] = useState(0)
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
  /** Repo đang mở không có cài đặt chạy chương trình, hoặc người dùng đã tin. */
  const safeRef = useRef(false)
  const pages = useRef(1)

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
      if (!safeRef.current) {
        const risks = await api.risks(repo)
        if (id !== loadId.current) return null
        setRisks(risks)
        if (risks.length) return null
        safeRef.current = true
      }
      const [status, branches, tags, stashes, account, commits] = await Promise.all([
        api.status(repo), api.branches(repo), api.tags(repo), api.stashes(repo), api.account(repo), api.log(repo, count),
      ])
      if (id !== loadId.current) return null
      const data = { repo, status, branches, tags, stashes, account, commits, more: commits.length === count }
      speak(lang, account.github)
      setData(data)
      return data
    } catch (e) {
      if (id === loadId.current) fail(e)
      return null
    }
  }, [fail])

  const show = useCallback(async (path: string | null) => {
    repoRef.current = path
    safeRef.current = false
    pages.current = 1
    loadId.current++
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
      const first = r.last ?? r.repos[0]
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
    }
    return false
  }

  const act = loaded && actions(loaded, run, online, setDialog, fail)
  const openMenu = (e: MouseEvent, items: MenuItem[]) => { const m = menuAt(e, items); if (!busyRef.current) setMenu(m) }

  /** Nhánh cũ có thể nằm ngoài các trang đã tải: tải thêm tới khi thấy. */
  const goto = async (id: string) => {
    setView('history')
    setCommitId(id)
    let d = loaded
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

  const commit = async (message: string, amend: boolean) => {
    if (repo && await run(amend ? t.jobs.amend : t.jobs.commit(branch ?? null), () => api.commit(repo, message, amend))) setDrafts(all => ({ ...all, [repo]: undefined }))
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
    if (path) await openRepo(path)
  })

  const remove = async () => {
    try {
      const r = await api.removeRepo(repo!)
      setRepos(r.repos)
      await show(r.repos[0] ?? null)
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
  const branchMenu: MenuItem[] = loaded && act && status ? [
    ...localBranches.map(b => ({ label: b.name, checked: b.current, run: () => act.checkout(b) })),
    ...(status.oid ? [...(localBranches.length ? ['-' as const] : []), { label: `${t.newBranch}…`, run: newBranch }] : []),
  ] : []
  const otherLocal = localBranches.filter(b => !b.current)
  const mergeMenu: MenuItem[] = loaded && status?.branch ? [
    ...otherLocal.map(b => ({ label: b.name, run: () => { run(t.jobs.merge(b.name, status.branch!), () => api.merge(repo!, b.name)) } })),
    ...(otherLocal.length && remoteBranches.length ? ['-' as const] : []),
    ...remoteBranches.map(b => ({ label: b.name, run: () => { run(t.jobs.merge(b.name, status.branch!), () => api.merge(repo!, b.name)) } })),
  ] : []
  const pushMenu: MenuItem[] = act?.forcePush ? [{ label: t.forcePush, danger: true, run: act.forcePush }] : []
  const addMenu: MenuItem[] = [{ label: t.addRepo, run: add }, { label: t.cloneRepo, run: clone }]

  const page = loaded && act && status && repo && (
    <Split id="main" fixed={0} size={236} min={180}>
      <Sidebar status={status} view={activeView} onView={setView} colors={colors} account={loaded.account}
        branches={loaded.branches} tags={loaded.tags} stashes={loaded.stashes} stash={stash?.id ?? null}
        onGoto={goto} onCheckout={act.checkout} onAccount={chooseAccount}
        onStash={s => { setView('stash'); setStashId(s.id) }}
        onBranchMenu={(e, b) => openMenu(e, act.branchMenu(b))} onTagMenu={(e, t) => openMenu(e, act.tagMenu(t))}
        onStashMenu={(e, s) => openMenu(e, act.stashMenu(s))} />
      <div className="h-full bg-background">
        {view === 'history'
          ? <History key={repo} repo={repo} commits={loaded.commits} more={loaded.more} names={colors} selected={commitId} jump={jump} onSelect={setCommitId}
              onMenu={(e, c) => openMenu(e, act.commitMenu(c))} onMore={() => { pages.current++; refresh() }} />
          : stash ? <StashView key={stash.id} repo={repo} stash={stash} onOp={act.stashOp} />
          : <Changes key={repo} repo={repo} status={status} draft={draft} focusCommit={focusCommit} onDraft={setDraft} onAmend={setAmend}
              onStage={p => run(t.jobs.stage, () => api.stage(repo, p), { quiet: true })}
              onUnstage={p => run(t.jobs.unstage, () => api.unstage(repo, p), { quiet: true })}
              onDiscard={act.discard} onHunk={act.hunk} onStep={act.resume} onCommit={commit}
              onEdit={p => api.editConflict(repo, p).catch(fail)} />}
      </div>
    </Split>
  )

  // Đổi `key` để phần đã ghi nhớ cũng được vẽ lại bằng thứ tiếng mới.
  return (
    <TextMenu key={lang} className="flex h-full flex-col bg-sidebar">
      <TitleBar repos={repos} repo={repo} addMenu={addMenu} branchMenu={branchMenu} mergeMenu={mergeMenu} pushMenu={pushMenu}
        theme={theme} themeMenu={themeMenu} langMenu={langMenu} busy={busy} status={status ?? null} view={activeView}
        onView={v => { setView(v); if (v === 'changes') setFocusCommit(n => n + 1) }}
        onSelectRepo={r => openRepo(r, true)}
        onFetch={() => online(t.jobs.fetch, () => api.fetch(repo!), { done: d => t.fetched(d.status.behind) })}
        onPull={() => online(t.jobs.pull, () => api.pull(repo!))}
        onPush={() => online(t.jobs.push(branch ?? null), () => api.push(repo!, false))}
        onStash={() => setDialog({ kind: 'stash' })}
        onNewBranch={newBranch} onNewTag={newTag}
        onOpenFolder={() => repo && api.openFolder(repo).catch(fail)}
        onOpenTerminal={() => repo && api.openTerminal(repo).catch(fail)}
        repoMenu={[
          ...repos.filter(r => r !== repo).map(r => ({ label: folder(r), run: () => { openRepo(r, true) } })),
          ...(repos.length > 1 ? ['-' as const] : []),
          { label: t.addRepo, run: add },
          { label: t.cloneRepo, run: clone },
          ...(repo ? ['-' as const, { label: t.removeRepo(folder(repo)), run: remove }] : []),
          '-', { label: t.language, items: langMenu },
        ]} />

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
        <fieldset disabled={busy} className="contents">
          {noGit ? <Center icon={<AlertCircle className="size-5 text-del" />} title={t.noGit}><p className="max-w-80 text-muted-foreground">{t.noGitHelp}</p></Center>
          : page || (repo && risks.length ? (
            <Center icon={<ShieldAlert className="size-5 text-warn" />} title={t.askTrust(folder(repo))}>
              <p className="max-w-120 text-balance text-muted-foreground">{t.askTrustHelp}</p>
              <ul className="max-h-60 max-w-xl overflow-y-auto rounded-md border bg-surface-2 px-3 py-2 text-left font-mono text-[12px] break-all select-text">
                {risks.map(r => <li key={r}>{r}</li>)}
              </ul>
              <div className="mt-2 flex gap-2">
                <Button size="lg" onClick={remove}>{t.dropRepo}</Button>
                <Button size="lg" variant="outline" onClick={trust}>{t.trustRepo}</Button>
              </div>
            </Center>
          ) : repo ? <Center title={error ? t.notOpened(folder(repo)) : t.opening} /> : (
            <Center title={t.firstRepo}>
              <AppLogo className="mb-1 size-14 shadow-md" />
              <p className="max-w-80 text-balance text-muted-foreground">{t.firstRepoHelp}</p>
              <div className="mt-2 flex gap-2">
                <Button size="lg" onClick={add}>{t.addRepo}</Button>
                <Button size="lg" variant="outline" onClick={clone}>{t.cloneRepo}</Button>
              </div>
            </Center>
          ))}
        </fieldset>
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
      {dialog?.kind === 'clone' && <CloneDialog onClose={close} onDone={path => { close(); openRepo(path) }} />}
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
