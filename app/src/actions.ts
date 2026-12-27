import { toast } from 'sonner'
import { api, FLOW_KINDS, type Branch, type Commit, type CommitFile, type Fetch, type FileChange, type Finish, type FlowKind, type HunkOp, type LfsContent, type Remote, type Side, type Stash, type StashOp, type Step, type Submodule, type Tag } from './api'
import type { Ask, Data, Run } from './App'
import { usual, type Confirm } from './Dialogs'
import type { Hunk } from './diff'
import { flowOf } from './Flow'
import { lineName, reach } from './graph'
import { t } from './text'
import { extensionsOf, stashName, type MenuItem } from './ui'

/** Các thao tác Git và menu của chúng. `online` là `run` cho thao tác cần mạng, `fail` báo lỗi, `open` mở một kho trong tab của nó. */
export function actions(data: Data, run: Run, online: Run, ask: (a: Ask) => void, fail: (e: unknown, title?: string) => void, open: (path: string) => void) {
  const { repo, status, commits } = data
  const { state } = status
  const here = status.branch
  const confirm = (c: Omit<Confirm, 'run'>, go: () => void) => ask({ kind: 'confirm', confirm: { ...c, run: go } })
  const title = (c: Commit) => `${c.id.slice(0, 7)} ${c.subject}`

  /** Không ở nhánh nào thì chuyển đi có thể bỏ lại bản ghi chưa nhánh nào giữ. Đang có việc dở thì Git tự từ chối. */
  const stranded = async () => here || state ? 0 : api.orphans(repo)
  const leave = async (action: string, go: () => void) => {
    try {
      const lost = await stranded()
      if (lost) confirm({ title: t.leaveTitle, note: t.leaveHelp(lost), action }, go)
      else go()
    } catch (e) {
      fail(e)
    }
  }

  const checkout = (b: Branch) => {
    if (!b.current) leave(t.checkout, () => run(t.jobs.checkout(lineName(b.name, b.remote)), () => api.checkout(repo, b.name, b.remote), { to: b }))
  }

  /** `what` nói rõ bản ghi hay thẻ, `name` là tên ngắn của nó. */
  const detach = async (id: string, name: string, what = name) => {
    try {
      const lost = await stranded()
      confirm({ title: t.detachTitle(what), note: lost ? `${t.detachHelp} ${t.leaveHelp(lost)}` : t.detachHelp, action: t.checkout, safe: !lost },
        () => run(t.jobs.checkout(name), () => api.checkoutCommit(repo, id)))
    } catch (e) {
      fail(e)
    }
  }

  const createBranch = (name: string, start: string) => {
    const go = () => run(t.jobs.createBranch(name), () => api.createBranch(repo, name, start))
    if (start === status.oid) go()
    else leave(t.branchRun, go)
  }

  const rebase = (b: Branch) => confirm({
    title: t.rebaseTitle(here!, b.name), note: t.rebaseHelp(here!, b.name, !!status.upstream), action: t.rebase, safe: true,
  }, () => run(t.jobs.rebase(here!, b.name), () => api.rebase(repo, b.name)))

  const deleteBranch = async (b: Branch) => {
    try {
      const lost = await api.onlyOn(repo, b.name, b.remote)
      const job = t.jobs.deleteBranch(b.name, b.remote)
      confirm({
        title: t.deleteBranchTitle(b.name, b.remote), note: t.deleteBranchHelp(lost, b.remote), action: t.deleteBranchRun, safe: !lost && !b.remote,
      }, () => b.remote ? online(job, () => api.deleteRemoteBranch(repo, b.name)) : run(job, () => api.deleteBranch(repo, b.name)))
    } catch (e) {
      fail(e)
    }
  }

  const createAt = (id: string, from: string): MenuItem[] => [
    { label: t.branchHere, run: () => ask({ kind: 'branch', start: id, from }) },
    { label: t.tagHere, run: () => ask({ kind: 'tag', id, from }) },
  ]

  const pushBranch = (b: Branch): MenuItem[] => b.remote ? [] : [{ label: t.pushBranch, run: () => push(b.name) }]
  const rename = (b: Branch): MenuItem[] => b.remote ? [] : [{ label: t.renameBranch, run: () => ask({ kind: 'rename', branch: b }) }]
  const branchMenu = (b: Branch): MenuItem[] => b.current ? [...pushBranch(b), '-', ...createAt(b.id, b.name), '-', ...rename(b)] : [
    { label: t.checkout, run: () => checkout(b) },
    ...(here ? [
      { label: t.mergeInto(here), run: () => { run(t.jobs.merge(b.name, here), () => api.merge(repo, b.name)) } },
      { label: t.rebaseOnto(here), run: () => rebase(b) },
    ] : []),
    ...pushBranch(b), '-', ...createAt(b.id, b.name), '-', ...rename(b),
    { label: b.remote ? t.deleteRemoteBranch : t.deleteBranch, danger: true, run: () => { deleteBranch(b) } },
  ]

  /** Chưa nối đi đâu thì hỏi địa chỉ trước. */
  const connected = (a: Ask) => ask(data.remotes.length ? a : { kind: 'remote', then: () => ask(a) })
  const push = (from?: string, remote?: string) => connected({ kind: 'push', from, remote })
  const pull = async (remote?: string) => {
    if (!here) return fail('DETACHED', t.jobs.pull.failed)
    try { connected({ kind: 'pull', remote, rebase: await api.rebases(repo, here) }) } catch (e) { fail(e) }
  }
  const fetch = () => connected({ kind: 'fetch' })
  const fetchNow = (how: Fetch) => online(t.jobs.fetch, () => api.fetch(repo, how), { done: d => t.fetched(d.status.behind) })

  const remoteMenu = ({ name, ...rest }: Remote): MenuItem[] => [
    { label: t.fetchFrom(name), run: () => { fetchNow({ remote: name, prune: false, tags: false, force: false }) } },
    { label: t.pullFrom(name), disabled: !here, run: () => { pull(name) } },
    { label: t.pushTo(name), run: () => push(undefined, name) },
    '-',
    { label: t.editRemote(name), run: () => ask({ kind: 'remote', old: { name, ...rest } }) },
    {
      label: t.deleteRemote(name), danger: true, run: () => confirm(
        { title: t.deleteRemoteTitle(name), note: t.deleteRemoteHelp, action: t.deleteRemoteRun, safe: true },
        () => run(t.jobs.deleteRemote(name), () => api.deleteRemote(repo, name))),
    },
  ]

  const tagMenu = (tag: Tag): MenuItem[] => [
    { label: t.checkoutHere, run: () => { detach(tag.id, tag.name) } },
    { label: t.pushTag, run: () => { online(t.jobs.pushTag(tag.name), () => api.pushTag(repo, tag.name)) } },
    { label: t.branchHere, run: () => ask({ kind: 'branch', start: tag.id, from: tag.name }) },
    '-',
    {
      label: t.deleteTag, danger: true, run: () => confirm(
        { title: t.deleteTagTitle(tag.name), note: t.deleteTagHelp, action: t.deleteTagRun, safe: true },
        () => run(t.jobs.deleteTag(tag.name), () => api.deleteTag(repo, tag.name))),
    },
  ]

  /** Rebase interactive từ `c` tới đầu nhánh. Có commit merge ở giữa thì không làm, vì viết lại sẽ mất merge đó. */
  const rearrange = (c: Commit): MenuItem => {
    const byId = new Map(commits.map(c => [c.id, c]))
    const list: Commit[] = []
    let at = byId.get(status.oid!)
    while (at && at.parents.length < 2 && list.at(-1) !== c) {
      list.push(at)
      at = byId.get(at.parents[0])
    }
    if (list.at(-1) !== c) return { label: t.rearrangeBlocked, disabled: true }
    return {
      label: t.rearrange, run: () => status.files.some(f => !f.untracked) ? fail('DIRTY', t.jobs.rearrange(here!).failed)
        : list.some(c => c.cut) ? fail('LONG_MESSAGE', t.jobs.rearrange(here!).failed)
        : ask({ kind: 'rearrange', branch: here!, commits: list, unpushed: status.upstream ? status.ahead : list.length }),
    }
  }

  const commitMenu = (c: Commit): MenuItem[] => {
    const refs = [
      ...data.branches.filter(b => b.id === c.id && !b.current).map(b => ({ label: b.name, items: branchMenu(b) })),
      ...data.tags.filter(tag => tag.id === c.id).map(tag => ({ label: tag.name, items: tagMenu(tag) })),
    ]
    const id = c.id.slice(0, 7)
    const undo = { label: t.revert, run: () => { run(t.jobs.revert(id), () => api.revert(repo, c.id)) } }
    const copy = { label: t.cherryPick(here!), run: () => { run(t.jobs.cherryPick(id, here!), () => api.cherryPick(repo, c.id)) } }
    // Tìm ra một bản ghi chưa tải thì chưa biết nó có trên nhánh này không: để cả hai như Sourcetree.
    const own = commits.includes(c) ? reach(commits, status.oid).has(c.id) ? [undo, rearrange(c)] : [copy] : [undo, copy]
    return [
      ...refs, ...(refs.length ? ['-' as const] : []), { label: t.checkoutHere, run: () => { detach(c.id, id, title(c)) } }, ...createAt(c.id, title(c)),
      { label: t.createPatch, disabled: c.parents.length > 1, run: () => ask({ kind: 'createPatch', commit: c }) },
      { label: t.copyId, run: () => { navigator.clipboard.writeText(c.id).then(() => toast.success(t.copiedId), fail) } },
      ...(here ? [
        '-' as const, ...own, '-' as const,
        { label: t.resetHere(here), danger: true, run: () => ask({ kind: 'reset', commit: c, branch: here }) },
      ] : []),
    ]
  }

  const stashOp = (s: Stash, op: StashOp) => {
    const go = () => run(t.jobs.stashOp(op), () => api.stashOp(repo, s, op))
    if (op !== 'drop') go()
    else confirm({ title: t.dropStashTitle, items: [stashName(s.message)], note: t.dropStashHelp, action: t.dropStashRun }, go)
  }
  const stashMenu = (s: Stash): MenuItem[] => [
    { label: t.applyKeep, run: () => stashOp(s, 'apply') },
    { label: t.popDelete, run: () => stashOp(s, 'pop') },
    '-',
    { label: t.dropStash, danger: true, run: () => stashOp(s, 'drop') },
  ]

  const updateSubmodule = (s: Submodule, quiet?: boolean) => online(t.jobs.updateSubmodule(s.path), () => api.updateSubmodule(repo, s.path), { quiet })
  const openSubmodule = async (s: Submodule) => { if (s.open || await updateSubmodule(s, true)) open(`${repo}/${s.path}`) }
  const submoduleMenu = (s: Submodule): MenuItem[] => [
    { label: t.openSubmodule, run: () => { openSubmodule(s) } },
    { label: t.updateSubmodule, run: () => { updateSubmodule(s) } },
    { label: t.changeSource, run: () => ask({ kind: 'sourceUrl', submodule: s }) },
    '-',
    {
      label: t.deleteSubmodule, danger: true, run: () => confirm(
        { title: t.deleteSubTitle(s.path), note: t.deleteSubHelp, action: t.deleteRemoteRun },
        () => run(t.jobs.deleteSubmodule(s.path), () => api.removeSubmodule(repo, s.path))),
    },
  ]

  const lfsJob = (what: LfsContent, remote: string | null) => { (what === 'checkout' ? run : online)(t.jobs.lfs(what), () => api.lfsContent(repo, what, remote)) }
  /** Nối với nhiều nơi thì phải chọn lấy ở đâu. */
  const lfsFrom = (label: string, what: LfsContent): MenuItem => data.lfs && data.remotes.length > 1
    ? { label, items: data.remotes.map(r => ({ label: r.name, run: () => lfsJob(what, r.name) })) } : { label, disabled: !data.lfs, run: () => lfsJob(what, null) }
  const lfsMenu: MenuItem[] = [
    { label: t.lfsInit, disabled: data.lfs, run: () => ask({ kind: 'lfs' }) }, '-',
    { label: t.lfsTrack, disabled: !data.lfs, run: () => ask({ kind: 'lfs' }) },
    lfsFrom(t.lfsPull, 'pull'), lfsFrom(t.lfsFetch, 'fetch'),
    { label: t.lfsCheckout, disabled: !data.lfs, run: () => lfsJob('checkout', null) }, { label: t.lfsPrune, disabled: !data.lfs, run: () => lfsJob('prune', null) },
  ]
  const startFlow = (type: FlowKind) => ask({ kind: 'flowStart', type })
  // Kho con đang để khác đi thì không cản, trừ khi nó đã được stage.
  const askFinish = (type: FlowKind) => status.files.some(f => !f.untracked && !(f.nested && f.index === ' ')) ? fail('DIRTY', t.jobs.finishFlow(t.flowTypes[type]).failed) : ask({ kind: 'flowFinish', type })
  const openFlow = (type: FlowKind) => !!data.flow && data.branches.some(b => !b.remote && flowOf(data.flow!, b.name)?.type === type)
  const flowMenu: MenuItem[] = [
    { label: t.flowInit, disabled: !status.oid, run: () => ask({ kind: 'flowInit' }) },
    { label: t.flowNext, keys: 'Shift+Alt+F', disabled: !status.oid, run: () => ask({ kind: data.flow ? 'flowNext' : 'flowInit' }) },
    ...FLOW_KINDS.flatMap(type => ['-' as const,
      { label: t.flowStart(type), disabled: !data.flow, run: () => startFlow(type) }, { label: t.flowFinish(type), disabled: !openFlow(type), run: () => askFinish(type) }]),
  ]
  /** Gửi lên là việc riêng: hỏng thì phần đã gộp vẫn còn, chỉ cần bấm Push. */
  const finishFlow = async (how: Finish, sent: boolean) => {
    if (!await run(t.jobs.finishFlow(how.branch), () => api.finishFlow(repo, how)) || !sent) return
    const list = [how.production!, how.develop].map(name => ({ local: name, to: name, track: !data.branches.find(b => !b.remote && b.name === name)?.upstream }))
    online(t.jobs.push(null), async () => {
      await api.pushTo(repo, usual(data.remotes.map(r => r.name)), list, false)
      if (how.tag) await api.pushTag(repo, how.tag.name)
    })
  }

  const trackType = (paths: string[]): MenuItem => {
    const types = extensionsOf(paths), patterns = types.map(type => `*.${type}`)
    return { label: t.trackType, disabled: !data.lfs || !types.every(Boolean), run: () => { run(t.jobs.trackType(patterns.join(', ')), () => api.lfsTrack(repo, patterns)) } }
  }

  /** Git chưa có bản nào của tệp này, nên bỏ thay đổi là xóa nó. Sau `git add -N` thì Git mới chỉ biết tên. */
  const fresh = (f: FileChange) => f.untracked || 'ARC'.includes(f.worktree)
  const discard = (files: FileChange[]) => confirm({
    title: t.discardTitle(files.length),
    items: files.map(f => fresh(f) ? t.discardUntracked(f.path) : f.path),
    note: t.discardHelp(files.filter(fresh).length),
    action: t.discardRun,
  }, () => run(t.jobs.discard, () => api.discard(repo, files.map(f => f.path)), { files: true }))

  const stage = (paths: string[]) => run(t.jobs.stage, () => api.stage(repo, paths), { quiet: true, files: true })
  const unstage = (paths: string[]) => run(t.jobs.unstage, () => api.unstage(repo, paths), { quiet: true, files: true })

  const take = (files: FileChange[], side: Side): MenuItem => {
    // D: bên này đã xóa. Bên kia là A mà bên này không phải A: chỉ bên kia mới có tệp.
    const gone = ({ index, worktree }: FileChange) => ['DD', 'DU', 'UA'].includes(side === 'mine' ? index + worktree : worktree + index)
    return {
      label: t.takeSide[side], run: () => confirm({
        title: t.takeTitle(side, files.length), items: files.map(f => gone(f) ? t.discardUntracked(f.path) : f.path), note: t.takeHelp(state, here), action: t.takeSide[side],
      }, () => run(t.jobs.take(side), () => api.resolve(repo, files.map(f => f.path), side))),
    }
  }

  /** `files` là những tệp đang chọn, đều ở cùng một danh sách. */
  const fileMenu = (files: FileChange[], staged: boolean): MenuItem[] => {
    const [f] = files, many = files.length > 1, paths = files.map(f => f.path)
    const gone = !f.conflict && (f.worktree === 'D' || f.index + f.worktree === 'D ')
    // Thư mục có dấu / ở cuối.
    const bare = (path: string) => path.replace(/\/$/, '')
    const copy = () => navigator.clipboard.writeText(paths.map(p => `${repo}/${bare(p)}`.replaceAll('/', '\\')).join('\r\n'))
    return [
      { label: t.openFile, keys: 'Shift+Ctrl+O', disabled: many || gone || f.nested, run: () => { api.openFile(repo, f.path).catch(fail) } },
      { label: t.showFile, disabled: many || gone, run: () => { api.showFile(repo, bare(f.path)).catch(fail) } },
      { label: t.copyPath, run: () => { copy().then(() => toast.success(t.copiedPath), fail) } },
      '-',
      ...(f.conflict ? [{ label: t.resolveConflicts, items: [take(files, 'mine'), take(files, 'theirs'), { label: t.resolved, run: () => { stage(paths) } }] }]
        : staged ? [{ label: many ? t.unstageSelected : t.unstageFile, keys: 'Shift+Ctrl+Minus', run: () => { unstage(paths) } }]
        : [
          { label: many ? t.stageSelected : t.stageFile, keys: 'Shift+Ctrl+Plus', run: () => { stage(paths) } }, trackType(paths), '-' as const,
          { label: t.ignore, disabled: files.some(f => !f.untracked), run: () => ask({ kind: 'ignore', paths }) },
          {
            label: t.stopTracking, disabled: files.some(f => f.untracked || f.nested), run: () => confirm(
              { title: t.stopTitle(files.length), items: paths, note: t.stopHelp, action: t.stopRun, safe: true },
              () => run(t.jobs.stopTracking, () => api.stopTracking(repo, paths))),
          },
          { label: t.discard, danger: true, run: () => discard(files) },
        ]),
      '-', blame(f.path, null, many || gone || f.untracked || f.nested),
    ]
  }

  const blame = (path: string, id: string | null, disabled: boolean): MenuItem => ({ label: t.blame, keys: 'Shift+Alt+B', disabled, run: () => ask({ kind: 'blame', path, id }) })
  /** Menu của một tệp trong bản ghi. */
  const commitFileMenu = (f: CommitFile): MenuItem[] => [blame(f.path, f.id, f.status === 'D')]

  /** `lines` rỗng là cả đoạn. */
  const hunk = (path: string, id: string, h: Hunk, lines: number[], op: HunkOp) => {
    const n = lines.length
    const go = () => run(t.jobs.part(op, n), () => api.hunk(repo, path, id, n ? lines : null, op), { quiet: op !== 'discard', files: true })
    if (op !== 'discard') go()
    else confirm({
      title: t.discardPartTitle(n), note: t.discardPartHelp, action: t.discardRun,
      items: n ? lines.map(i => `${h.lines[i].mark} ${h.lines[i].text}`) : [`${path}, ${h.title}`],
    }, go)
  }

  const resume = (step: Step) => {
    const go = () => run(t.jobs.resume(step, state!), () => api.resume(repo, step))
    // Bỏ qua hay hủy đều không đụng tới file chưa theo dõi.
    const files = status.files.filter(f => !f.untracked)
    if (step === 'continue' || (step === 'skip' && !files.length)) return go()
    const abort = step === 'abort'
    confirm({
      title: abort ? t.abortTitle(state!) : t.skipTitle, items: files.map(f => f.path),
      note: abort ? t.abortHelp(state!) : t.skipHelp(state!), action: abort ? t.abortRun(state!) : t.skipRun,
    }, go)
  }

  /** Nhánh trên remote sẽ bị ghi đè. Chưa gắn upstream thì push vào nhánh cùng tên. */
  const target = data.branches.some(b => b.remote && (status.upstream ? b.name === status.upstream : lineName(b.name, true) === here))
  const forcePush = target && here ? async () => {
    try {
      // Hỏi Git chứ không dò trong phần lịch sử đang hiện: phần đó có thể đang lọc hoặc chưa tải hết.
      const [name, lost] = await api.replaced(repo)
      confirm({
        title: t.forceTitle(here), items: lost.map(title), note: t.forceHelp(lost.length, name), action: t.forceRun, safe: !lost.length,
      }, () => online(t.jobs.forcePush(here), () => api.push(repo, true)))
    } catch (e) {
      fail(e)
    }
  } : undefined

  return { checkout, createBranch, branchMenu, remoteMenu, tagMenu, commitMenu, stashOp, stashMenu, openSubmodule, submoduleMenu, lfsMenu, flowMenu, startFlow, askFinish, finishFlow, fileMenu, commitFileMenu, stage, unstage, discard, hunk, resume, push, pull, fetch, fetchNow, forcePush }
}
