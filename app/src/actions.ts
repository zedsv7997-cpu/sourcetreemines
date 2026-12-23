import { api, type Branch, type Commit, type FileChange, type HunkOp, type Stash, type StashOp, type Step, type Tag } from './api'
import type { Ask, Data, Run } from './App'
import type { Confirm } from './Dialogs'
import { lineName, reach } from './graph'
import { stashName, type MenuItem } from './ui'

/** Các thao tác Git và menu của chúng. `online` là `run` cho thao tác cần mạng, `fail` báo lỗi. */
export function actions(data: Data, run: Run, online: Run, ask: (a: Ask) => void, fail: (e: unknown) => void) {
  const { repo, status, commits } = data
  const { state } = status
  const here = status.branch
  const confirm = (c: Omit<Confirm, 'run'>, go: () => void) => ask({ kind: 'confirm', confirm: { ...c, run: go } })
  const title = (c: Commit) => `${c.id.slice(0, 7)} ${c.subject}`

  const checkout = (b: Branch) => {
    if (!b.current) run(`chuyển sang ${lineName(b.name, b.remote)}`, () => api.checkout(repo, b.name, b.remote))
  }

  const rebase = (b: Branch) => confirm({
    title: `Rebase ${here} lên ${b.name}?`,
    note: `Các commit riêng của ${here} được viết lại, đặt sau ${b.name}.${status.upstream ? ` Phần đã push thì sau đó phải force push.` : ''}`,
    action: 'Rebase', safe: true,
  }, () => run(`rebase ${here} lên ${b.name}`, () => api.rebase(repo, b.name)))

  const deleteBranch = async (b: Branch) => {
    try {
      const lost = await api.onlyOn(repo, b.name, b.remote)
      confirm({
        title: `Xóa nhánh ${b.name}${b.remote ? ' trên remote' : ''}?`,
        note: (lost ? `${lost} commit chỉ có trên nhánh này và sẽ mất.` : 'Không mất commit nào: chúng đều còn ở nhánh khác.')
          + (b.remote ? ' Mọi người dùng chung repo sẽ không còn thấy nhánh này.' : ''),
        action: 'Xóa nhánh', safe: !lost && !b.remote,
      }, () => b.remote
        ? online(`xóa nhánh ${b.name} trên remote`, () => api.deleteRemoteBranch(repo, b.name))
        : run(`xóa nhánh ${b.name}`, () => api.deleteBranch(repo, b.name)))
    } catch (e) {
      fail(e)
    }
  }

  const createAt = (id: string, from: string): MenuItem[] => [
    { label: 'Tạo nhánh từ đây…', run: () => ask({ kind: 'branch', start: id, from }) },
    { label: 'Tạo tag tại đây…', run: () => ask({ kind: 'tag', id, from }) },
  ]

  const branchMenu = (b: Branch): MenuItem[] => b.current ? createAt(b.id, b.name) : [
    { label: 'Checkout', run: () => checkout(b) },
    ...(here ? [
      { label: `Merge vào ${here}`, run: () => { run(`merge ${b.name} vào ${here}`, () => api.merge(repo, b.name)) } },
      { label: `Rebase ${here} lên nhánh này…`, run: () => rebase(b) },
    ] : []),
    '-', ...createAt(b.id, b.name), '-',
    { label: b.remote ? 'Xóa nhánh trên remote…' : 'Xóa nhánh…', danger: true, run: () => { deleteBranch(b) } },
  ]

  const tagMenu = (t: Tag): MenuItem[] => [
    { label: 'Push tag', run: () => { online(`push tag ${t.name}`, () => api.pushTag(repo, t.name)) } },
    { label: 'Tạo nhánh từ đây…', run: () => ask({ kind: 'branch', start: t.id, from: t.name }) },
    '-',
    {
      label: 'Xóa tag…', danger: true, run: () => confirm(
        { title: `Xóa tag ${t.name}?`, note: 'Chỉ xóa trên máy. Nếu đã push thì tag trên remote vẫn còn.', action: 'Xóa tag', safe: true },
        () => run(`xóa tag ${t.name}`, () => api.deleteTag(repo, t.name))),
    },
  ]

  const commitMenu = (c: Commit): MenuItem[] => {
    const refs = [
      ...data.branches.filter(b => b.id === c.id && !b.current).map(b => ({ label: b.name, items: branchMenu(b) })),
      ...data.tags.filter(t => t.id === c.id).map(t => ({ label: t.name, items: tagMenu(t) })),
    ]
    const id = c.id.slice(0, 7)
    return [
      ...refs, ...(refs.length ? ['-' as const] : []), ...createAt(c.id, title(c)),
      ...(here ? [
        '-' as const,
        reach(commits, status.oid).has(c.id)
          ? { label: 'Revert commit này', run: () => { run(`revert ${id}`, () => api.revert(repo, c.id)) } }
          : { label: `Cherry-pick vào ${here}`, run: () => { run(`cherry-pick ${id} vào ${here}`, () => api.cherryPick(repo, c.id)) } },
        '-' as const,
        { label: `Reset ${here} về đây…`, danger: true, run: () => ask({ kind: 'reset', commit: c, branch: here }) },
      ] : []),
    ]
  }

  const stashOp = (s: Stash, op: StashOp) => {
    const go = () => run(op === 'drop' ? 'xóa stash' : `${op} stash`, () => api.stashOp(repo, s, op))
    if (op !== 'drop') go()
    else confirm({ title: 'Xóa stash này?', items: [stashName(s.message)], note: 'Các thay đổi trong stash sẽ mất.', action: 'Xóa stash' }, go)
  }
  const stashMenu = (s: Stash): MenuItem[] => [
    { label: 'Apply (giữ lại stash)', run: () => stashOp(s, 'apply') },
    { label: 'Pop (lấy ra rồi xóa stash)', run: () => stashOp(s, 'pop') },
    '-',
    { label: 'Xóa stash…', danger: true, run: () => stashOp(s, 'drop') },
  ]

  const discard = (files: FileChange[]) => {
    const gone = files.filter(f => f.untracked).length
    confirm({
      title: files.length > 1 ? `Bỏ thay đổi ở ${files.length} file?` : 'Bỏ thay đổi ở file này?',
      items: files.map(f => f.untracked ? `${f.path} (xóa hẳn file)` : f.path),
      note: gone ? `Không lấy lại được. ${gone} file chưa được Git theo dõi sẽ bị xóa khỏi ổ đĩa.` : 'Không lấy lại được các thay đổi này.',
      action: 'Bỏ thay đổi',
    }, () => run('bỏ thay đổi', () => api.discard(repo, files.map(f => f.path))))
  }

  const hunk = (path: string, id: string, op: HunkOp, title: string) => {
    const name = { stage: 'stage đoạn này', unstage: 'bỏ stage đoạn này', discard: 'bỏ đoạn này' }[op]
    const go = () => run(name, () => api.hunk(repo, path, id, op), { quiet: op !== 'discard' })
    if (op !== 'discard') go()
    else confirm({ title: 'Bỏ đoạn thay đổi này?', items: [`${path}, ${title.toLowerCase()}`], note: 'Không lấy lại được đoạn này.', action: 'Bỏ đoạn' }, go)
  }

  const resume = (step: Step) => {
    const name = { continue: `tiếp tục ${state}`, skip: 'bỏ qua commit này', abort: `hủy ${state}` }[step]
    const go = () => run(name, () => api.resume(repo, step))
    if (step === 'continue' || (step === 'skip' && !status.files.length)) return go()
    confirm({
      title: step === 'abort' ? `Hủy ${state} đang dở?` : 'Bỏ qua commit này?',
      items: status.files.map(f => f.path),
      note: step === 'abort' ? `Mọi thứ trở về như trước khi ${state}. Phần xung đột đã sửa sẽ mất.`
        : state === 'rebase' ? 'Commit này sẽ không còn trên nhánh sau khi rebase xong.' : 'Phần đã sửa cho commit này sẽ mất.',
      action: step === 'abort' ? `Hủy ${state}` : 'Bỏ qua',
    }, go)
  }

  /** Nhánh trên remote sẽ bị ghi đè. Chưa gắn upstream thì push vào nhánh cùng tên. */
  const target = data.branches.find(b => b.remote && (status.upstream ? b.name === status.upstream : lineName(b.name, true) === here))
  const forcePush = target && (() => {
    const mine = reach(commits, status.oid)
    const theirs = reach(commits, target.id)
    const lost = commits.filter(c => theirs.has(c.id) && !mine.has(c.id))
    confirm({
      title: `Force push ${here}?`,
      items: lost.map(title),
      note: lost.length
        ? `${lost.length} commit dưới đây trên ${target.name} sẽ bị thay bằng nhánh trên máy. Git sẽ từ chối nếu ở đó có commit bạn chưa từng lấy về.`
        : `Không có commit nào trên ${target.name} bị mất.`,
      action: 'Force push', safe: !lost.length,
    }, () => online(`force push ${here}`, () => api.push(repo, true)))
  })

  return { checkout, branchMenu, tagMenu, commitMenu, stashOp, stashMenu, discard, hunk, resume, forcePush }
}
