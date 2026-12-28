import { getCurrentWindow } from '@tauri-apps/api/window'
import { open } from '@tauri-apps/plugin-dialog'
import { AlertCircle, ShieldAlert } from 'lucide-react'
import { Component, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { actions } from './actions'
import { api, type LogView, PAGE, type Account, type Branch, type Commit, type Exposed, type Flow, type FlowKind, type Remote, type Repos, type Stash, type Status, type Submodule, type Tag } from './api'
import { BlameDialog } from './Blame'
import { Changes, type Draft } from './Changes'
import {
  AccountDialog, BranchDialog, ConfirmDialog, EmailsDialog, FetchDialog, GuideDialog, IgnoreDialog, NicknameDialog, PullDialog, PushDialog, RemoteDialog, ResetDialog, SignInDialog, StashDialog, TagDialog,
  type Confirm,
} from './Dialogs'
import { branchColors, line, lineName } from './graph'
import { FlowFinishDialog, FlowInitDialog, FlowNextDialog, flowOf, FlowStartDialog } from './Flow'
import { History, StashView } from './History'
import { LfsDialog } from './Lfs'
import { ApplyPatchDialog, CreatePatchDialog } from './Patch'
import { RearrangeDialog } from './Rearrange'
import { Sidebar } from './Sidebar'
import { AddSubmoduleDialog, SourceUrlDialog } from './Submodules'
import { known, t, type Job } from './text'
import { ClonePage, FolderPage, RemotePage, Start } from './Start'
import { TitleBar, type Page, type Theme, type View } from './TitleBar'
import { editMenu, ErrorBody, folder, menuAt, plain, PointerMenu, rawError, Split, TextMenu, useKeys, useSteady, type MenuItem, type MenuState } from './ui'

export interface Data {
  repo: string; status: Status; branches: Branch[]; remotes: Remote[]; tags: Tag[]; stashes: Stash[]; submodules: Submodule[]; commits: Commit[]; account: Account; identity: string
  /** Kho đã bật Git LFS. */
  lfs: boolean
  /** Chưa bật Git-flow thì `null`. */
  flow: Flow | null
  /** Có thể còn commit cũ chưa tải. */
  more: boolean
}

export type Ask =
  | { kind: 'account'; then?: () => void; gone?: string | null }
  /** Tài khoản `name` chưa có nickname nên việc vừa bấm chưa chạy. */
  | { kind: 'nickname'; name: string; then: () => void }
  /** Commit sắp gửi còn mang email thật nên chưa gửi gì. */
  | { kind: 'emails'; found: Exposed; then: () => void }
  /** Bắt buộc đăng nhập. `gitlab`: repo đang mở cần đúng tài khoản GitLab. */
  | { kind: 'signIn'; gitlab?: boolean; then?: () => void }
  /** `old`: sửa remote này. `then`: việc đang chờ có remote. */
  | { kind: 'remote'; old?: Remote; then?: () => void }
  /** `from`: gửi nhánh này thay cho nhánh đang đứng. */
  | { kind: 'push'; from?: string; remote?: string }
  /** `rebase`: người dùng đã cài sẵn như vậy. */
  | { kind: 'pull'; remote?: string; rebase: boolean }
  | { kind: 'fetch' }
  | { kind: 'branch'; start: string; from: string }
  | { kind: 'rename'; branch: Branch }
  | { kind: 'tag'; id: string; from: string }
  | { kind: 'reset'; commit: Commit; branch: string }
  /** `unpushed`: số commit trên cùng chưa có trên remote. */
  | { kind: 'rearrange'; branch: string; commits: Commit[]; unpushed: number }
  | { kind: 'stash' }
  | { kind: 'ignore'; paths: string[] }
  /** `id` rỗng: tệp trên đĩa. */
  | { kind: 'blame'; path: string; id: string | null }
  /** `commit`: chọn sẵn bản ghi này. */
  | { kind: 'createPatch'; commit?: Commit }
  | { kind: 'applyPatch' }
  | { kind: 'addSubmodule' }
  | { kind: 'lfs' }
  | { kind: 'flowInit' | 'flowNext' }
  | { kind: 'flowStart' | 'flowFinish'; type: FlowKind }
  | { kind: 'sourceUrl'; submodule: Submodule }
  | { kind: 'guide' }
  | { kind: 'confirm'; confirm: Confirm }

export type Run = (job: Job, action: () => Promise<void>, options?: { quiet?: boolean; done?: (d: Data) => string; stoppable?: boolean; to?: Branch; files?: boolean }) => Promise<boolean>

/** Phần của kho không đổi theo tệp và index. */
const loadRest = async (repo: string, count: number, view: LogView) => {
  const [settings, remotes, tags, stashes, lfs, commits] = await Promise.all([
    api.settings(repo), api.remotes(repo), api.tags(repo), api.stashes(repo), api.lfsReady(repo), api.log(repo, count, view),
  ])
  return { ...settings, remotes, tags, stashes, lfs, commits, more: commits.length === count }
}

/** Mặc định như Sourcetree. */
const ALL: LogView = { all: true, remotes: true, date: true }

const readTheme = (): Theme => {
  const v = localStorage.getItem('theme')
  return v === 'light' || v === 'dark' ? v : 'system'
}

/** Nội dung commit gõ dở của từng repo, tắt app rồi mở lại vẫn còn. */
const readDrafts = (): Record<string, Draft | undefined> => JSON.parse(localStorage.getItem('drafts') ?? '{}')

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
  const [startPage, setStartPage] = useState<Page>('local')
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  /** Nhánh đang chuyển tới. */
  const [going, setGoing] = useState<Branch>()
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
  const [drafts, setDrafts] = useState(readDrafts)
  /** Đang hỏi có tắt app không. Để riêng, vì hộp khác đang mở mà không tắt nữa thì hộp đó phải còn nguyên. */
  const [leaving, setLeaving] = useState(false)
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [version, setVersion] = useState('')
  const [newer, setNewer] = useState<string | null>(null)

  useEffect(() => {
    // Ô trống, hay nội dung cũ do Amend điền mà chưa sửa, thì không phải gõ dở.
    const typed = Object.entries(drafts).filter(([, d]) => d?.text.trim() && d.text !== d.message)
    localStorage.setItem('drafts', JSON.stringify(Object.fromEntries(typed)))
  }, [drafts])

  useEffect(() => {
    const w = getCurrentWindow()
    const off = w.onCloseRequested(e => {
      e.preventDefault()
      setLeaving(true)
      // Đóng từ thanh taskbar thì cửa sổ có khi đang thu nhỏ hoặc nằm sau, không thấy được câu hỏi.
      w.unminimize()
      w.setFocus()
    })
    return () => { off.then(f => f()) }
  }, [])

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
  /** Lúc kho đổi gần nhất, lúc bắt đầu lần tải gần nhất, và lần tải đó đã xong chưa. */
  const changedAt = useRef(0)
  const loadedAt = useRef(0)
  const loading = useRef(false)
  /** Riêng cho phần không theo tệp: lúc đổi, lúc bắt đầu tải, và kết quả nếu đã tải xong. */
  const gitAt = useRef(0)
  const restAt = useRef(0)
  const rest = useRef<Awaited<ReturnType<typeof loadRest>> | null>(null)
  /** Danh sách submodule lần trước. Không đổi thì dùng lại đúng nó, để cột trái khỏi vẽ lại mỗi lần lưu tệp. */
  const subs = useRef<Submodule[]>([])
  /** Đã có lần phần Rust báo tệp của kho này đổi, tức là theo dõi được. */
  const heard = useRef(false)

  const fail = useCallback((e: unknown, title = t.gitError) => {
    const text = rawError(e)
    if (text === 'CANCELLED') return
    if (text === 'GIT_NOT_FOUND') return setNoGit(true)
    // Có khi phần chính đã xong rồi mới dừng.
    setError({ title: text === 'UNTRUSTED' ? t.halted : title, text })
  }, [])

  /** Tệp đổi sau lần tải gần nhất thì tải lại. Đang tải hay đang làm việc khác thì xong việc đó mới xét, nên tệp đổi liên tục vẫn có lần tải xong. */
  const catchUp = () => {
    const late = changedAt.current > loadedAt.current || gitAt.current > restAt.current
    if (late && !loading.current && !busyRef.current && !document.hidden) refresh(true)
  }

  /** Lần tải sau luôn thắng lần trước, và chỉ nhận dữ liệu của repo đang mở. `files`: phần không theo tệp mà chắc chắn chưa đổi thì dùng lại. */
  const refresh = useCallback(async (files = false): Promise<Data | null> => {
    const repo = repoRef.current
    if (!repo) return null
    const id = ++loadId.current
    const known = files && heard.current && gitAt.current <= restAt.current ? rest.current : null
    loadedAt.current = Date.now()
    loading.current = true
    if (!known) {
      restAt.current = loadedAt.current
      rest.current = null
    }
    try {
      const [status, submodules, others] = await Promise.all([api.status(repo), api.submodules(repo), known ?? loadRest(repo, pages.current * PAGE, viewRef.current)])
      if (id !== loadId.current) return null
      rest.current = others
      if (JSON.stringify(submodules) !== JSON.stringify(subs.current)) subs.current = submodules
      const data = { repo, status, submodules: subs.current, ...others }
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
    } finally {
      if (id === loadId.current) {
        loading.current = false
        catchUp()
      }
    }
  }, [fail])

  const show = useCallback(async (path: string | null) => {
    repoRef.current = path
    pages.current = 1
    loadId.current++
    setClosed(list => list.filter(r => r !== path))
    setRepo(path)
    if (path) setStartPage('local')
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

  useEffect(() => { api.version().then(setVersion) }, [])
  // Mất mạng thì thôi, lần mở app sau hỏi lại.
  useEffect(() => { api.newVersion().then(setNewer, () => {}) }, [])

  useEffect(() => {
    // Không phải gì cũng được báo: cài đặt chung của máy nằm ngoài kho, và có khi không còn theo dõi được nữa.
    // Đang làm việc khác thì xong việc đó mới đọc lại hết.
    const again = () => { if (busyRef.current) gitAt.current = Date.now(); else refresh() }
    addEventListener('focus', again)
    document.addEventListener('visibilitychange', catchUp)
    return () => { removeEventListener('focus', again); document.removeEventListener('visibilitychange', catchUp) }
  }, [refresh])

  const loaded = data?.repo === repo ? data : null
  const watched = loaded?.repo
  useEffect(() => {
    if (!watched) return
    // Có ổ mạng không báo được, khi đó vẫn còn F5 và lúc quay lại cửa sổ.
    let current = true
    api.watch(watched, (at, git) => {
      if (!current) return
      changedAt.current = at
      // Thứ đổi trước khi kịp theo dõi thì không được báo, nên lần báo đầu tiên coi như gì cũng đổi.
      if (git || !heard.current) gitAt.current = at
      heard.current = true
      catchUp()
    }).catch(() => {})
    return () => { current = false; heard.current = false; api.unwatch(watched).catch(() => {}) }
  }, [watched])
  const branch = loaded?.status.branch ?? loaded?.status.rebasing
  const colors = useMemo(() => branchColors((loaded?.branches ?? []).map(b => lineName(b.name, b.remote))), [loaded?.branches])
  const here = line(colors.get(branch ?? '') ?? 0)
  useEffect(() => document.documentElement.style.setProperty('--here', here), [here])

  const work = async (network: boolean, job: Job, action: () => Promise<void>, {
    // Submodule đang mở đi theo kho này, commit mới của nó có khi phải tải về.
    quiet, done, stoppable = network || loaded?.submodules.some(s => s.open), to, files,
  }: Parameters<Run>[2] = {}) => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    setGoing(to)
    setError(null)
    setDialog(null)
    let note: string | number | undefined
    // Việc nhanh thì không báo "Đang…", để khỏi nhấp nháy.
    const timer = setTimeout(() => {
      note = toast.loading(job.doing, stoppable ? { action: { label: t.stop, onClick: () => api.cancel() } } : undefined)
    }, network ? 0 : 800)
    let error: unknown
    try { await action() } catch (e) { error = rawError(e) }
    const data = await refresh(files)
    clearTimeout(timer)
    toast.dismiss(note)
    busyRef.current = false
    setBusy(false)
    setGoing(undefined)
    catchUp()
    if (error === undefined) {
      if (!quiet) toast.success(data && done ? done(data) : job.done)
      return true
    }
    // Phần Rust không tạo commit khi chưa có nickname, không gửi commit còn mang email thật: hỏi xong thì làm lại đúng việc này,
    // ai đang chờ nó thì chờ tiếp.
    const [code, detail] = String(error).split('\t')
    if (['NO_ACCOUNT', 'NO_NICKNAME', 'EXPOSED'].includes(code)) return new Promise<boolean>(resolve => {
      const then = () => resolve(work(network, job, action, { quiet, done, stoppable, to, files }))
      setDialog(code === 'NO_ACCOUNT' ? { kind: 'account', then } : code === 'NO_NICKNAME' ? { kind: 'nickname', name: detail, then } : { kind: 'emails', found: JSON.parse(detail), then })
    })
    // Dừng giữa chừng thì phần Thay đổi có thanh chỉ cách đi tiếp. Dừng vì xung đột hoặc vì không còn gì
    // để thêm thì thanh đó nói rõ hơn câu của Git.
    const stopped = data?.status.state
    if (stopped) setView('changes')
    if (!stopped || !/CONFLICT|is now empty/.test(String(error))) fail(error, String(error).startsWith('SUB_LEFT') ? job.done : job.failed)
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

  const act = loaded && actions(loaded, run, online, setDialog, fail, path => { enter(path) })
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
  const create = (path: string) => signedIn(async () => {
    try {
      await api.createRepo(path)
      await enter(path)
    } catch (e) {
      fail(e)
    }
  })

  const update = (version: string) => work(true, t.jobs.update(version), api.updateApp, { quiet: true, stoppable: false })

  const checkUpdate = async () => {
    // Bấm nhiều lần vẫn chỉ một thông báo.
    const id = 'update', job = t.jobs.checkUpdate(version)
    setError(null)
    toast.loading(job.doing, { id })
    try {
      const found = await api.newVersion()
      setNewer(found)
      toast.success(found ? t.updateFound(found) : job.done, { id })
    } catch (e) {
      toast.dismiss(id)
      fail(e, job.failed)
    }
  }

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
  const toPage = (page: Page) => {
    if (busyRef.current) return
    newTab()
    setStartPage(page)
  }
  const closeNewTab = () => {
    setBlank(false)
    if (!repo) toTab(tabs.at(-1))
  }
  /** Các tab đang hiện, `null` là New tab. */
  const shownTabs: (string | null)[] = [...tabs, ...(blank || !repo ? [null] : [])]
  const step = (by: number) => {
    const to = shownTabs.at((shownTabs.indexOf(repo) + by) % shownTabs.length)
    if (to) toTab(to)
    else newTab()
  }

  /** Bỏ kho bằng `how`, rồi sang kho khác nếu nó đang mở. */
  const drop = async (path: string, how: (path: string) => Promise<Repos>) => {
    const r = await how(path)
    setRepos(r.repos)
    setClosed(list => list.filter(p => p !== path))
    if (path === repo) await show(r.repos.find(p => !closed.includes(p)) ?? null)
  }
  const remove = (path: string) => drop(path, api.removeRepo).catch(fail)
  const erase = (path: string) => work(false, t.jobs.deleteRepo(folder(path)), async () => {
    try { await drop(path, api.deleteRepo) } catch (e) {
      // Phần Rust đã thôi theo dõi kho: mở lại để theo dõi tiếp.
      if (path === repo) await show(path)
      throw e
    }
  }, { stoppable: false })
  const askDelete = async (path: string) => {
    // Kho chưa tin hoặc đã mất thư mục thì không đếm được.
    const files = path === loaded?.repo ? loaded.status.files.length : await api.status(path).then(s => s.files.length, () => 0)
    if (busyRef.current) return
    setDialog({ kind: 'confirm', confirm: {
      title: t.deleteTitle(folder(path)), items: [path.replaceAll('/', '\\')], note: t.deleteHelp(files),
      action: t.deleteOnDisk, run: () => { erase(path) }, also: { action: t.dropRepo, run: () => { close(); remove(path) } },
    } })
  }

  const trust = async () => {
    try {
      await api.trustRepo(repo!, risks)
      await refresh()
    } catch (e) {
      fail(e)
    }
  }

  const close = () => setDialog(null)
  const clone = (url: string, dest: string, account: string | null, inside: boolean) => signedIn(async () => {
    if (!await work(true, t.jobs.clone, () => api.clone(url, dest, account))) return
    await enter(dest)
    const repo = repoRef.current
    if (inside && repo && (await api.submodules(repo).catch(() => [])).length) await work(true, t.jobs.updateSubmodule(null), () => api.updateSubmodule(repo, null))
  })
  /** Việc với tài khoản ở New tab: khóa cả cửa sổ như thao tác mạng, vì đang đăng nhập thì không chạy được việc khác. */
  const accountWork = (label: string, action: () => Promise<void>) => { work(true, { doing: label, done: '', failed: t.gitError }, action, { quiet: true }) }
  const chooseAccount = () => setDialog(loaded?.account.gitlab ? { kind: 'signIn', gitlab: true } : { kind: 'account' })
  const status = loaded?.status
  const stash = view === 'stash' ? loaded?.stashes.find(s => s.id === stashId) : undefined
  const activeView: View = view === 'stash' && !stash ? 'changes' : view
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
  const deleteItem = (path: string): MenuItem => ({ label: t.deleteRepo(folder(path)), danger: true, run: () => { askDelete(path) } })
  /** Menu chuột phải của một kho, như Sourcetree. */
  const repoMenu = (path: string): MenuItem[] => [
    { label: t.showFile, run: () => openFolder(path) }, { label: t.viewRemote, run: () => openRemote(path) }, { label: t.terminalHere, run: () => openTerminal(path) },
    '-', deleteItem(path),
  ]
  const listMenu = (path: string): MenuItem[] => [{ label: t.openFile, run: () => { enter(path, true) } }, ...repoMenu(path)]
  const addItems: MenuItem[] = [{ label: t.addRepo, keys: 'Ctrl+O', run: add }, { label: t.cloneRepo, keys: 'Ctrl+N', run: () => toPage('clone') }, { label: t.createRepo, run: () => toPage('create') }]
  const addMenu: MenuItem[] = [
    ...repos.filter(r => closed.includes(r)).map(r => ({ label: folder(r), run: () => { enter(r, true) }, onMenu: (e: MouseEvent) => openMenu(e, listMenu(r)) })),
    ...(closed.length ? ['-' as const] : []),
    ...addItems,
  ]

  const pull = () => { act?.pull() }
  const push = () => act?.push()
  const fetch = () => act?.fetch()
  const pushStash = () => setDialog({ kind: 'stash' })
  const unstaged = status?.files.filter(f => !f.conflict && f.worktree !== ' ') ?? []
  const loose = unstaged.filter(f => !f.nested)
  const discard = () => act && act.discard(loose)
  const openFolder = (path = repo!) => { api.openFolder(path).catch(fail) }
  const openTerminal = (path = repo!) => { api.openTerminal(path).catch(fail) }
  const openRemote = (path = repo!) => { api.openRemote(path).catch(fail) }
  const toCommit = () => { setView('changes'); setFocusCommit(n => n + 1) }
  const guide = () => setDialog({ kind: 'guide' })
  const closeItem = (path: string): MenuItem => ({ label: t.closeTab(folder(path)), keys: path === repo ? 'Ctrl+W' : undefined, run: () => closeTab(path) })
  const off = !status, empty = !status?.oid
  const settingsMenu: MenuItem[] = [{ label: t.theme, items: themeMenu }]
  const staged = status?.files.filter(f => !f.conflict && f.index !== ' ') ?? []
  const menus: [string, MenuItem[]][] = [
    [t.menuFile, [
      { label: t.newTab, keys: 'Ctrl+T', run: newTab }, '-', ...addItems, '-',
      ...(repo ? [closeItem(repo), deleteItem(repo)] : [{ label: t.closeTab(t.newTab), keys: 'Ctrl+W', disabled: !tabs.length, run: closeNewTab }]),
      '-', { label: t.exit, keys: 'Alt+F4', run: () => { getCurrentWindow().close() } },
    ]],
    [t.menuEdit, editMenu()],
    [t.menuView, [
      { label: t.changes, keys: 'Ctrl+1', disabled: off, run: () => setView('changes') }, { label: t.history, keys: 'Ctrl+2', disabled: off, run: () => setView('history') },
      { label: t.search, keys: 'Ctrl+3', disabled: off, run: () => setView('search') },
      '-', { label: t.nextTab, keys: 'Ctrl+Tab', disabled: shownTabs.length < 2, run: () => step(1) }, { label: t.prevTab, keys: 'Shift+Ctrl+Tab', disabled: shownTabs.length < 2, run: () => step(-1) },
      '-', { label: t.refresh, keys: 'F5', disabled: !repo, run: () => { refresh() } },
    ]],
    [t.menuRepo, [
      { label: `${t.pull}…`, keys: 'Shift+Ctrl+L', disabled: off, run: pull }, { label: `${t.push}…`, keys: 'Shift+Ctrl+P', disabled: empty, run: push },
      ...(act?.forcePush ? [{ label: t.forcePush, danger: true, run: act.forcePush }] : []), { label: `${t.fetch}…`, keys: 'Shift+Ctrl+F', disabled: off, run: fetch },
      '-', { label: `${t.branchRun}…`, keys: 'Shift+Ctrl+B', disabled: empty, run: newBranch }, { label: `${t.tagRun}…`, keys: 'Shift+Ctrl+T', disabled: empty, run: newTag },
      ...(mergeMenu.length ? [{ label: t.mergeBtn, keys: 'Shift+Ctrl+M', items: mergeMenu }] : []),
      '-', { label: `${t.stash}…`, keys: 'Shift+Ctrl+S', disabled: empty || !status?.files.length, run: pushStash },
      '-', { label: t.addRemote, disabled: off, run: () => setDialog({ kind: 'remote' }) }, { label: t.addSubmodule, disabled: off, run: () => setDialog({ kind: 'addSubmodule' }) },
      ...(act ? ['-' as const, { label: t.lfs, items: act.lfsMenu }, { label: t.flow, items: act.flowMenu }] : []),
    ]],
    [t.menuActions, [
      { label: t.commitNav, keys: 'Shift+Ctrl+C', disabled: off, run: toCommit }, '-',
      { label: t.stageAll, disabled: !unstaged.length, run: () => { act?.stage(unstaged.map(f => f.path)) } }, { label: t.unstageAll, disabled: !staged.length, run: () => { act?.unstage(staged.map(f => f.path)) } },
      { label: t.discard, keys: 'Shift+Ctrl+R', disabled: !loose.length, run: discard },
      '-', { label: t.createPatch, disabled: off || (empty && !status?.files.length), run: () => setDialog({ kind: 'createPatch' }) }, { label: t.applyPatch, disabled: off, run: () => setDialog({ kind: 'applyPatch' }) },
      '-', { label: t.openRemote, disabled: off, run: () => openRemote() }, { label: t.openTerminal, keys: 'Shift+Alt+T', disabled: off, run: () => openTerminal() }, { label: t.openFolder, disabled: off, run: () => openFolder() },
    ]],
    [t.menuTools, [...settingsMenu, ...(loaded?.account.needed || loaded?.account.username ? ['-' as const, { label: t.account, run: chooseAccount }] : [])]],
    [t.menuHelp, [{ label: t.guideBtn, run: guide }, { label: t.checkUpdate, run: checkUpdate }]],
  ]
  // Mục Merge chỉ mở ra danh sách nhánh, phím của nó do nút Merge trên thanh công cụ lo.
  useKeys([...menus.flatMap(([, items]) => items.filter(i => i !== '-' && !i.items)), ...(act?.flowMenu ?? [])])

  const side = useSteady({
    onGoto: goto, onCheckout: (b: Branch) => act!.checkout(b), onAccount: chooseAccount,
    onStash: (s: Stash) => { setView('stash'); setStashId(s.id) }, onSubmodule: (s: Submodule) => act!.openSubmodule(s),
    onRemotesMenu: (e: MouseEvent) => openMenu(e, [{ label: t.newRemote, run: () => setDialog({ kind: 'remote' }) }]), onRemoteMenu: (e: MouseEvent, r: Remote) => openMenu(e, act!.remoteMenu(r)),
    onBranchMenu: (e: MouseEvent, b: Branch) => openMenu(e, act!.branchMenu(b)), onTagMenu: (e: MouseEvent, t: Tag) => openMenu(e, act!.tagMenu(t)),
    onStashMenu: (e: MouseEvent, s: Stash) => openMenu(e, act!.stashMenu(s)),
    onSubmodulesMenu: (e: MouseEvent) => openMenu(e, [{ label: t.newSubmodule, run: () => setDialog({ kind: 'addSubmodule' }) }]), onSubmoduleMenu: (e: MouseEvent, s: Submodule) => openMenu(e, act!.submoduleMenu(s)),
  })

  const changes = (bare: boolean) => loaded && act && status && repo && (
    <Changes key={repo} repo={repo} status={status} draft={draft} focusCommit={focusCommit} identity={loaded.identity} target={loaded.branches.find(b => b.current)?.target?.join('/') ?? status.upstream} recent={loaded.commits.slice(0, 10).filter(c => !c.cut)} bare={bare}
      onDraft={setDraft} onAmend={setAmend} onStage={act.stage} onUnstage={act.unstage} onMenu={openMenu} menuOf={act.fileMenu}
      onHunk={act.hunk} onStep={act.resume} onCommit={commit} onEdit={p => api.openFile(repo, p).catch(fail)} />
  )
  const page = loaded && act && status && repo && (
    <Split id="main" fixed={0} size={212} min={170}>
      <Sidebar branch={status.branch} rebasing={status.rebasing} view={activeView} onView={setView} account={loaded.account}
        branches={loaded.branches} remotes={loaded.remotes} tags={loaded.tags} stashes={loaded.stashes} submodules={loaded.submodules} stash={stash?.id ?? null}
        going={going} {...side} />
      <div className="h-full bg-background">
        <Guard key={`${repo} ${view}`}>
          {view === 'history' || view === 'search'
            ? <History repo={repo} commits={loaded.commits} more={loaded.more} names={colors} selected={commitId} jump={jump} view={logView} searching={view === 'search'}
                work={status.files.length ? { oid: status.oid, pane: changes(true) } : null} onView={changeLog} onSelect={setCommitId} onGoto={goto}
                onMenu={(e, c) => openMenu(e, act.commitMenu(c))} fileMenu={act.commitFileMenu} onFileMenu={openMenu} onMore={() => { pages.current++; refresh() }} />
            : stash ? <StashView key={stash.id} repo={repo} stash={stash} onOp={act.stashOp} />
            : changes(false)}
        </Guard>
      </div>
    </Split>
  )

  return (
    <TextMenu className="flex h-full flex-col bg-sidebar">
      <TitleBar repos={tabs} repo={repo} blank={blank} menus={menus} addMenu={addMenu} mergeMenu={mergeMenu} settingsMenu={settingsMenu} version={version} newer={newer} onUpdate={() => update(newer!)} busy={busy} status={status ?? null}
        onSelectRepo={r => openRepo(r, true)} onCloseTab={closeTab} onTabMenu={(e, r) => openMenu(e, [closeItem(r), '-', ...repoMenu(r)])} onNewTab={newTab} onCloseNewTab={closeNewTab}
        page={startPage} onPage={setStartPage} onCommit={toCommit}
        onPull={pull} onPush={push} onFetch={fetch} onStash={pushStash} onDiscard={discard} onNewBranch={newBranch} onNewTag={newTag} onFlow={() => setDialog({ kind: loaded?.flow ? 'flowNext' : 'flowInit' })}
        onOpenFolder={() => openFolder()} onOpenTerminal={() => openTerminal()} onOpenRemote={() => openRemote()} />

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
          ) : repo ? <Center title={error ? t.notOpened(folder(repo)) : t.opening} />
          : startPage === 'remote' ? <RemotePage busy={busy} start={accountWork} />
          : startPage === 'clone' ? <ClonePage busy={busy} start={accountWork} onRemote={() => setStartPage('remote')} onRun={clone} />
          : startPage === 'add' ? <FolderPage key="add" title={t.addTitle} note={t.addHint} label={t.workingPath} picker={t.pickRepo} run={t.add} onRun={path => signedIn(() => enter(path))} />
          : startPage === 'create' ? <FolderPage key="create" title={t.createTitle} label={t.destPath} picker={t.pickNew} run={t.create} onRun={create} /> : (
            <Start repos={repos} onOpen={r => { enter(r, true) }} onMenu={(e, r) => openMenu(e, listMenu(r))} onRemote={openRemote} onTerminal={openTerminal} />
          ))}
        </Guard></fieldset>
      </div>

      {menu && <PointerMenu menu={menu} onClose={() => setMenu(null)} />}
      {dialog?.kind === 'account' && repo && (
        <AccountDialog repo={repo} current={loaded?.account.username ?? null} gone={dialog.gone} onClose={() => { close(); refresh() }}
          onDone={() => { close(); setError(null); if (dialog.then) dialog.then(); else refresh() }} />
      )}
      {dialog?.kind === 'nickname' && (
        <NicknameDialog account={dialog.name} onClose={() => { close(); refresh() }} onDone={() => { close(); dialog.then() }} />
      )}
      {dialog?.kind === 'emails' && loaded && (
        <EmailsDialog repo={loaded.repo} found={dialog.found} onClose={() => { close(); refresh() }} onDone={() => { close(); dialog.then() }} />
      )}
      {dialog?.kind === 'signIn' && (
        <SignInDialog gitlab={dialog.gitlab} onClose={() => { close(); refresh() }}
          onDone={() => { close(); setError(null); refresh(); dialog.then?.() }} />
      )}
      {dialog?.kind === 'guide' && <GuideDialog onClose={close} />}
      {dialog?.kind === 'remote' && loaded && (
        <RemoteDialog repo={loaded.repo} old={dialog.old} none={!loaded.remotes.length} onClose={close}
          onDone={async () => { close(); await refresh(); dialog.then?.() }} />
      )}
      {dialog?.kind === 'addSubmodule' && loaded && (
        <AddSubmoduleDialog repo={loaded.repo} onClose={close} onDone={path => { close(); toast.success(t.jobs.addSubmodule(path).done); refresh() }} />
      )}
      {dialog?.kind === 'lfs' && loaded && <LfsDialog repo={loaded.repo} ready={loaded.lfs} onClose={() => { close(); refresh() }} />}
      {dialog?.kind === 'flowInit' && loaded && (
        <FlowInitDialog old={loaded.flow} branches={localBranches.map(b => b.name)} onClose={close} onRun={flow => run(t.jobs.initFlow, () => api.initFlow(loaded.repo, flow))} />
      )}
      {dialog?.kind === 'flowNext' && loaded?.flow && <FlowNextDialog flow={loaded.flow} here={loaded.status.branch} menu={act!.flowMenu} onStart={act!.startFlow} onFinish={act!.askFinish} onClose={close} />}
      {dialog?.kind === 'flowStart' && loaded?.flow && <FlowStartDialog type={dialog.type} flow={loaded.flow} branches={localBranches} onClose={close} onRun={act!.createBranch} />}
      {dialog?.kind === 'flowFinish' && loaded?.flow && (
        <FlowFinishDialog type={dialog.type} flow={loaded.flow} remote={!!loaded.remotes.length} onClose={close} onRun={act!.finishFlow}
          list={localBranches.map(b => flowOf(loaded.flow!, b.name)).filter(b => b?.type === dialog.type).map(b => b!.name)}
          here={[flowOf(loaded.flow, loaded.status.branch ?? '')].find(b => b?.type === dialog.type)?.name} />
      )}
      {dialog?.kind === 'sourceUrl' && loaded && (
        <SourceUrlDialog repo={loaded.repo} submodule={dialog.submodule} onClose={close} onDone={() => { close(); toast.success(t.sourceChanged(dialog.submodule.path)); refresh() }} />
      )}
      {dialog?.kind === 'push' && loaded && (
        <PushDialog {...dialog} branches={loaded.branches} remotes={loaded.remotes} onClose={close}
          onRun={(remote, list, tags) => online(t.jobs.push(list.length === 1 ? list[0].local : null), () => api.pushTo(loaded.repo, remote, list, tags))} />
      )}
      {dialog?.kind === 'pull' && loaded?.status.branch && (
        <PullDialog {...dialog} here={loaded.status.branch} branches={loaded.branches} remotes={loaded.remotes} onClose={close}
          onRun={how => online(t.jobs.pull, () => api.pull(loaded.repo, how))}
          onRefresh={async remote => { if (await act!.fetchNow({ remote, prune: false, tags: false, force: false })) setDialog({ ...dialog, remote }) }} />
      )}
      {dialog?.kind === 'fetch' && loaded && <FetchDialog remotes={loaded.remotes} onClose={close} onRun={act!.fetchNow} />}
      {dialog?.kind === 'branch' && (
        <BranchDialog from={dialog.from} onClose={close} onRun={n => act?.createBranch(n, dialog.start)} />
      )}
      {dialog?.kind === 'rename' && (
        <BranchDialog old={dialog.branch} onClose={close} onRun={n => run(t.jobs.renameBranch(dialog.branch.name, n), () => api.renameBranch(repo!, dialog.branch.name, n))} />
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
      {dialog?.kind === 'ignore' && <IgnoreDialog paths={dialog.paths} onClose={close} onRun={what => run(t.jobs.ignore, () => api.ignore(repo!, what))} />}
      {dialog?.kind === 'blame' && loaded && <BlameDialog repo={loaded.repo} path={dialog.path} id={dialog.id} onClose={close} onGoto={id => { close(); goto(id) }} />}
      {dialog?.kind === 'createPatch' && loaded && (
        <CreatePatchDialog repo={loaded.repo} files={loaded.status.files} commits={loaded.commits} commit={dialog.commit} onClose={close} onDone={() => { close(); toast.success(t.patchMade) }} />
      )}
      {dialog?.kind === 'applyPatch' && loaded && <ApplyPatchDialog repo={loaded.repo} onClose={close} onDone={() => { close(); toast.success(t.patchApplied); refresh() }} />}
      {dialog?.kind === 'rearrange' && (
        <RearrangeDialog {...dialog} onClose={close} onRun={todo => run(t.jobs.rearrange(dialog.branch), () => api.rearrange(repo!, todo))} />
      )}
      {dialog?.kind === 'confirm' && <ConfirmDialog confirm={dialog.confirm} onClose={close} />}
      {leaving && (
        <ConfirmDialog onClose={() => setLeaving(false)}
          confirm={{ title: t.exitTitle, note: busy ? t.exitBusy : t.exitHelp, action: t.exit, safe: !busy, run: () => { getCurrentWindow().destroy() } }} />
      )}
      <Toaster position="bottom-right" containerAriaLabel={t.notices} />
    </TextMenu>
  )
}
