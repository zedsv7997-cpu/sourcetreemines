import { open } from '@tauri-apps/plugin-dialog'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { actions } from './actions'
import { api, PAGE, type Account, type Branch, type Commit, type Stash, type Status, type Tag } from './api'
import { Changes, type Draft } from './Changes'
import { AccountDialog, BranchDialog, CloneDialog, ConfirmDialog, ResetDialog, StashDialog, TagDialog, type Confirm } from './Dialogs'
import { branchColors, line, lineName } from './graph'
import { History, StashView } from './History'
import { RearrangeDialog } from './Rearrange'
import { Sidebar } from './Sidebar'
import { known, lang, LANGS, speak, t, type Job, type Lang } from './text'
import { TitleBar, type View } from './TitleBar'
import { ErrorBody, menuAt, PointerMenu, rawError, Split, TextMenu, type MenuItem, type MenuState } from './ui'

export interface Data {
  repo: string; status: Status; branches: Branch[]; tags: Tag[]; stashes: Stash[]; commits: Commit[]; account: Account
  /** Có thể còn commit cũ chưa tải. */
  more: boolean
}

export type Ask =
  | { kind: 'account'; then?: () => void }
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

const Center = ({ title, children }: { title: string; children?: ReactNode }) => (
  <main className="grid h-full place-content-center place-items-center gap-2 p-6 text-center">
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
  const [view, setView] = useState<View>('changes')
  const [commitId, setCommitId] = useState<string | null>(null)
  const [jump, setJump] = useState(0)
  const [stashId, setStashId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Ask | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})
  const [, setLang] = useState(lang)

  const repoRef = useRef<string | null>(null)
  const busyRef = useRef(false)
  const loadId = useRef(0)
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
    const id = ++loadId.current
    try {
      const [status, branches, tags, stashes, account, ...log] = await Promise.all([
        api.status(repo), api.branches(repo), api.tags(repo), api.stashes(repo), api.account(repo),
        ...Array.from({ length: pages.current }, (_, i) => api.log(repo, i * PAGE)),
      ])
      if (id !== loadId.current) return null
      const data = { repo, status, branches, tags, stashes, account, commits: log.flat(), more: log.at(-1)!.length === PAGE }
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
    pages.current = 1
    loadId.current++
    setRepo(path)
    setData(null)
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
    if (!loaded?.account.needed || loaded.account.username) return go()
    setDialog({ kind: 'account', then: go })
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

  const add = async () => {
    const path = await open({ directory: true, title: t.pickRepo })
    if (path) await openRepo(path)
  }

  const remove = async () => {
    try {
      const r = await api.removeRepo(repo!)
      setRepos(r.repos)
      await show(r.repos[0] ?? null)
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
  const clone = () => setDialog({ kind: 'clone' })
  const status = loaded?.status
  const stash = view === 'stash' ? loaded?.stashes.find(s => s.id === stashId) : undefined

  const page = loaded && act && status && repo && (
    <Split id="main" fixed={0} size={232} min={160}>
      <Sidebar colors={colors} canBranch={!!status.oid} account={loaded.account}
        branches={loaded.branches} tags={loaded.tags} stashes={loaded.stashes} stash={stash?.id ?? null}
        onGoto={goto} onCheckout={act.checkout} onAccount={() => setDialog({ kind: 'account' })}
        onNewBranch={() => setDialog({ kind: 'branch', start: status.oid!, from: branch ?? status.oid!.slice(0, 7) })}
        onStash={s => { setView('stash'); setStashId(s.id) }}
        onBranchMenu={(e, b) => openMenu(e, act.branchMenu(b))} onTagMenu={(e, t) => openMenu(e, act.tagMenu(t))}
        onStashMenu={(e, s) => openMenu(e, act.stashMenu(s))} />
      {view === 'history'
        ? <History key={repo} repo={repo} commits={loaded.commits} more={loaded.more} names={colors} selected={commitId} jump={jump} onSelect={setCommitId}
            onMenu={(e, c) => openMenu(e, act.commitMenu(c))} onMore={() => { pages.current++; refresh() }} />
        : stash ? <StashView key={stash.id} repo={repo} stash={stash} onOp={act.stashOp} />
        : <Changes key={repo} repo={repo} status={status} draft={draft} onDraft={setDraft} onAmend={setAmend}
            onStage={p => run(t.jobs.stage, () => api.stage(repo, p), { quiet: true })}
            onUnstage={p => run(t.jobs.unstage, () => api.unstage(repo, p), { quiet: true })}
            onDiscard={act.discard} onHunk={act.hunk} onStep={act.resume} onCommit={commit}
            onEdit={p => api.editConflict(repo, p).catch(fail)} />}
    </Split>
  )

  // Đổi `key` để phần đã ghi nhớ cũng được vẽ lại bằng thứ tiếng mới.
  return (
    <TextMenu key={lang} className="flex h-full flex-col">
      <TitleBar repo={repo} busy={busy} status={status ?? null} view={view === 'stash' && !stash ? 'changes' : view} onView={setView}
        repoMenu={[
          ...repos.filter(r => r !== repo).map(r => ({ label: folder(r), run: () => { openRepo(r, true) } })),
          ...(repos.length > 1 ? ['-' as const] : []),
          { label: t.addRepo, run: add },
          { label: t.cloneRepo, run: clone },
          ...(repo ? ['-' as const, { label: t.removeRepo(folder(repo)), run: remove }] : []),
          '-', { label: t.language, items: LANGS.map(([l, label]) => ({ label, checked: l === lang, run: () => changeLang(l) })) },
        ]}
        onFetch={() => online(t.jobs.fetch, () => api.fetch(repo!), { done: d => t.fetched(d.status.behind) })}
        onPull={() => online(t.jobs.pull, () => api.pull(repo!))}
        onPush={() => online(t.jobs.push(branch ?? null), () => api.push(repo!, false))}
        pushMenu={act?.forcePush ? [{ label: t.forcePush, danger: true, run: act.forcePush }] : []}
        onStash={() => setDialog({ kind: 'stash' })} />

      {error && (
        <div role="alert" className="flex shrink-0 items-start gap-3 border-b bg-del/10 py-2.5 pr-2.5 pl-4">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-del">{error.title}</p>
            <ErrorBody error={error.text} />
          </div>
          {known(error.text) === 'account' && loaded?.account.needed && <Button variant="outline" onClick={() => setDialog({ kind: 'account' })}>{t.switchAccount}</Button>}
          <Button variant="ghost" onClick={() => setError(null)}>{t.dismiss}</Button>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <fieldset disabled={busy} className="contents">
          {noGit ? <Center title={t.noGit}><p className="text-muted-foreground">{t.noGitHelp}</p></Center>
          : page || (repo ? <Center title={error ? t.notOpened(folder(repo)) : t.opening} /> : (
            <Center title={t.firstRepo}>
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
        <AccountDialog repo={repo} current={loaded?.account.username ?? null} onClose={close}
          onDone={() => { close(); setError(null); if (dialog.then) dialog.then(); else refresh() }} />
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
