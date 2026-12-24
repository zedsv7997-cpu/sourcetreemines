import { toast } from 'sonner'
import { api, type Branch, type Commit, type FileChange, type HunkOp, type Stash, type StashOp, type Step, type Tag } from './api'
import type { Ask, Data, Run } from './App'
import type { Confirm } from './Dialogs'
import type { Hunk } from './diff'
import { lineName, reach } from './graph'
import { t } from './text'
import { stashName, type MenuItem } from './ui'

/** Các thao tác Git và menu của chúng. `online` là `run` cho thao tác cần mạng, `fail` báo lỗi. */
export function actions(data: Data, run: Run, online: Run, ask: (a: Ask) => void, fail: (e: unknown, title?: string) => void) {
  const { repo, status, commits } = data
  const { state } = status
  const here = status.branch
  const confirm = (c: Omit<Confirm, 'run'>, go: () => void) => ask({ kind: 'confirm', confirm: { ...c, run: go } })
  const title = (c: Commit) => `${c.id.slice(0, 7)} ${c.subject}`

  const checkout = (b: Branch) => {
    if (!b.current) run(t.jobs.checkout(lineName(b.name, b.remote)), () => api.checkout(repo, b.name, b.remote))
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

  const branchMenu = (b: Branch): MenuItem[] => b.current ? createAt(b.id, b.name) : [
    { label: t.checkout, run: () => checkout(b) },
    ...(here ? [
      { label: t.mergeInto(here), run: () => { run(t.jobs.merge(b.name, here), () => api.merge(repo, b.name)) } },
      { label: t.rebaseOnto(here), run: () => rebase(b) },
    ] : []),
    '-', ...createAt(b.id, b.name), '-',
    { label: b.remote ? t.deleteRemoteBranch : t.deleteBranch, danger: true, run: () => { deleteBranch(b) } },
  ]

  const tagMenu = (tag: Tag): MenuItem[] => [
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
      ...refs, ...(refs.length ? ['-' as const] : []), ...createAt(c.id, title(c)),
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

  const discard = (files: FileChange[]) => confirm({
    title: t.discardTitle(files.length),
    items: files.map(f => f.untracked ? t.discardUntracked(f.path) : f.path),
    note: t.discardHelp(files.filter(f => f.untracked).length),
    action: t.discardRun,
  }, () => run(t.jobs.discard, () => api.discard(repo, files.map(f => f.path))))

  /** `lines` rỗng là cả đoạn. */
  const hunk = (path: string, id: string, h: Hunk, lines: number[], op: HunkOp) => {
    const n = lines.length
    const go = () => run(t.jobs.part(op, n), () => api.hunk(repo, path, id, n ? lines : null, op), { quiet: op !== 'discard' })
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

  /** Tách nhánh ở terminal bằng `git checkout -b feat origin/main` thì nhánh mới gắn với origin/main: Push là vào thẳng đó. */
  const push = async () => {
    const go = () => { online(t.jobs.push(here), () => api.push(repo, false)) }
    if (!here || !status.upstream || lineName(status.upstream, true) === here) return go()
    try {
      const [name] = await api.replaced(repo)
      if (lineName(name, true) === here) return go()
      confirm({ title: t.pushTitle(here, name), note: t.pushHelp(here, name), action: t.push, safe: true }, go)
    } catch (e) {
      fail(e)
    }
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

  return { checkout, branchMenu, tagMenu, commitMenu, stashOp, stashMenu, discard, hunk, resume, push, forcePush }
}
