import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { App } from './App'

type Handler = (args: Record<string, any>) => unknown
let handlers: Record<string, Handler>
let calls: { cmd: string; args: Record<string, any> }[]

const file = (path: string, over = {}) => ({ path, orig: null, index: ' ', worktree: 'M', untracked: false, conflict: false, ...over })
const status = (over = {}) => ({
  branch: 'main', oid: 'aaaa', upstream: null, ahead: 0, behind: 0, files: [], state: null, mergeMsg: null, rebasing: null, step: null, ...over,
})
const branch = (name: string, id: string, over = {}) => ({ name, id, remote: false, current: false, ...over })
const commit = (id: string, parents: string[] = [], over = {}) => ({ id, parents, author: 'Tôi', date: '2026-12-23T08:00:00+07:00', refs: [], subject: `tiêu đề ${id}`, body: '', ...over })
const called = (cmd: string) => calls.filter(c => c.cmd === cmd)
const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>('button', { name })
/** Menu chuột phải của một dòng. */
const menu = async (row: string, ...path: string[]) => {
  fireEvent.contextMenu(await screen.findByText(row, { selector: 'span' }))
  for (const item of path) fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

beforeEach(() => {
  calls = []
  localStorage.clear()
  handlers = {
    repos: () => ({ repos: ['C:/a', 'C:/b'], last: 'C:/a' }),
    open_repo: ({ path }) => path,
    status: () => status(),
    log: () => [], branches: () => [], tags: () => [], stashes: () => [], commit_files: () => [],
    account: () => ({ needed: true, username: 'toi' }),
    account_hint: () => false,
    diff_file: () => ({ text: '', cut: false, hunks: [] }),
    diff_commit: () => ({ text: '', cut: false, hunks: [] }),
    list_accounts: () => ['toi', 'khac'],
  }
  mockWindows('main')
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: args as Record<string, any> })
    return handlers[cmd]?.(args as Record<string, any>) ?? null
  }, { shouldMockEvents: true })
})
afterEach(async () => {
  cleanup()
  // App bỏ theo dõi cửa sổ sau khi gỡ, lúc đó IPC giả vẫn phải còn.
  await new Promise(r => setTimeout(r))
  clearMocks()
})

test('đổi repo nhanh không hiện dữ liệu cũ', async () => {
  let release = () => {}
  handlers.status = ({ repo }) => repo === 'C:/a'
    ? new Promise(r => { release = () => r(status({ files: [file('của-a.txt')] })) })
    : status({ files: [file('của-b.txt')] })
  render(<App />)
  fireEvent.click(await button('a'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'b' }))
  await screen.findAllByText('của-b.txt')
  release()
  await new Promise(r => setTimeout(r, 50))
  expect(screen.queryByText('của-a.txt')).toBeNull()
})

test('commit lỗi giữ nội dung, commit được thì xóa', async () => {
  handlers.status = () => status({ files: [file('x.txt', { index: 'M', worktree: ' ' })] })
  handlers.commit = () => { throw 'lint hỏng' }
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung commit')
  fireEvent.change(box, { target: { value: 'sửa x' } })
  fireEvent.click(await button('Commit vào main'))
  await screen.findByText('lint hỏng')
  screen.getByText('Không commit vào main được')
  expect(box.value).toBe('sửa x')
  handlers.commit = () => null
  await waitFor(async () => expect((await button('Commit vào main')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Commit vào main'))
  await waitFor(() => expect(box.value).toBe(''))
  expect(called('commit')[1].args).toEqual({ repo: 'C:/a', message: 'sửa x', amend: false })
  expect(screen.queryByText('lint hỏng')).toBeNull()
})

test('push khi chưa có tài khoản mở hộp chọn, chọn xong mới push', async () => {
  handlers.account = () => ({ needed: true, username: null })
  render(<App />)
  fireEvent.click(await button('Push'))
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Dùng tài khoản này'))
  await waitFor(() => expect(called('push').length).toBe(1))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'khac' })
  expect(called('push')[0].args).toEqual({ repo: 'C:/a', force: false })
  expect(calls.findIndex(c => c.cmd === 'set_account')).toBeLessThan(calls.findIndex(c => c.cmd === 'push'))
})

test('chọn nhầm tài khoản: báo lỗi trong hộp, không push', async () => {
  handlers.account = () => ({ needed: true, username: null })
  handlers.set_account = () => { throw 'remote: Repository not found.' }
  handlers.account_hint = () => true
  render(<App />)
  fireEvent.click(await button('Push'))
  expect((await button('Dùng tài khoản này')).disabled).toBe(true)
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Dùng tài khoản này'))
  const alert = await within(screen.getByRole('dialog')).findByRole('alert')
  expect(alert.textContent).toContain('khac không có quyền vào repo này')
  expect(alert.textContent).toContain('remote: Repository not found.')
  expect(called('push')).toEqual([])
})

test('lỗi do sai tài khoản có nút đổi tài khoản', async () => {
  handlers.push = () => { throw 'error: 403' }
  handlers.account_hint = () => true
  render(<App />)
  fireEvent.click(await button('Push'))
  fireEvent.click(await button('Đổi tài khoản'))
  await screen.findByText('khac')
})

test('bỏ thay đổi phải xác nhận, nút an toàn được chọn sẵn', async () => {
  handlers.status = () => status({ files: [file('sửa.txt'), file('mới.txt', { worktree: '?', untracked: true })] })
  render(<App />)
  fireEvent.click((await screen.findAllByText('Bỏ thay đổi…'))[0])
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('mới.txt (xóa hẳn file)')
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Đóng'))
  fireEvent.click(box.getByText('Đóng'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(called('discard')).toEqual([])
  fireEvent.click(screen.getAllByText('Bỏ thay đổi…')[0])
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Bỏ thay đổi'))
  await waitFor(() => expect(called('discard')[0].args.paths).toEqual(['sửa.txt', 'mới.txt']))
})

const TWO = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-một\n+MỘT\n@@ -9 +9 @@\n-chín\n+CHÍN\n'

test('stage và bỏ đúng đoạn được bấm', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: TWO, cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  fireEvent.click((await screen.findAllByText('Stage đoạn'))[1])
  await waitFor(() => expect(called('hunk')[0].args).toEqual({ repo: 'C:/a', path: 'x', id: 'h2', op: 'stage' }))
  await waitFor(() => expect(screen.getAllByText('Bỏ đoạn…')[0].matches(':disabled')).toBe(false))
  fireEvent.click(screen.getAllByText('Bỏ đoạn…')[0])
  const box = within(await screen.findByRole('alertdialog'))
  expect(called('hunk').length).toBe(1)
  box.getByText('x, dòng 1')
  fireEvent.click(box.getByText('Bỏ đoạn'))
  await waitFor(() => expect(called('hunk')[1].args).toMatchObject({ id: 'h1', op: 'discard' }))
})

test('đoạn không có mã thì không có nút', async () => {
  handlers.status = () => status({ files: [file('x', { worktree: '?', untracked: true })] })
  handlers.diff_file = () => ({ text: TWO, cut: false, hunks: [] })
  render(<App />)
  await screen.findByText('MỘT')
  expect(screen.queryByText('Stage đoạn')).toBeNull()
})

test('amend commit đã push có cảnh báo', async () => {
  handlers.last_commit = () => ({ message: 'cũ', pushed: true })
  render(<App />)
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Amend' }))
  await screen.findByText(/đã được push/)
  expect(screen.getByLabelText<HTMLTextAreaElement>('Nội dung commit').value).toBe('cũ')
})

test('đang merge dở: điền sẵn nội dung, còn xung đột thì chưa commit được', async () => {
  handlers.status = () => status({ state: 'merge', mergeMsg: "Merge branch 'b'", files: [file('x.txt', { conflict: true })] })
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung commit')
  expect(box.value).toBe("Merge branch 'b'")
  expect((await button('Commit vào main')).disabled).toBe(true)
  fireEvent.click(await button('Hủy merge…'))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Hủy merge'))
  await waitFor(() => expect(called('resume')[0].args).toEqual({ repo: 'C:/a', step: 'abort' }))
})

test('đang rebase dở: không có ô commit, hết xung đột mới tiếp tục được', async () => {
  let conflict = true
  handlers.status = () => status({ branch: null, state: 'rebase', rebasing: 'feat', step: [1, 3], files: [file('x.txt', conflict ? { conflict } : { index: 'M', worktree: ' ' })] })
  render(<App />)
  await screen.findByText(/Đang rebase dở nhánh feat \(bước 1\/3\)/)
  expect(screen.queryByLabelText('Nội dung commit')).toBeNull()
  expect((await button('Tiếp tục')).disabled).toBe(true)
  conflict = false
  fireEvent.click((await screen.findAllByText('Đã xử lý'))[0])
  await waitFor(async () => expect((await button('Tiếp tục')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Tiếp tục'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('continue'))
})

test('merge gặp xung đột thì về phần Thay đổi, không hiện lỗi đỏ', async () => {
  let state: string | null = null
  handlers.status = () => status(state ? { state, files: [file('x.txt', { conflict: true })] } : {})
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  handlers.merge = () => { state = 'merge'; throw 'CONFLICT (content): Merge conflict in x.txt' }
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('feat', 'Merge vào main')
  await screen.findByText(/Còn 1 file xung đột/)
  expect(screen.queryByRole('alert')).toBeNull()
})

test('cherry-pick commit đã có sẵn thì chỉ cách bỏ qua, không hiện lỗi của Git', async () => {
  let state: string | null = null
  handlers.status = () => status({ state })
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  handlers.cherry_pick = () => { state = 'cherry-pick'; throw 'The previous cherry-pick is now empty' }
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('tiêu đề bbbb', 'Cherry-pick vào main')
  await screen.findByText(/không còn thay đổi nào để thêm/)
  expect(screen.queryByRole('alert')).toBeNull()
  await waitFor(async () => expect((await button('Bỏ qua commit này')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Bỏ qua commit này'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('skip'))
})

test('merge dừng vì hook thì vẫn phải thấy câu báo của hook', async () => {
  let state: string | null = null
  handlers.status = () => status(state ? { state, files: [file('x.txt', { index: 'M', worktree: ' ' })] } : {})
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.merge = () => { state = 'merge'; throw 'lint hỏng' }
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('feat', 'Merge vào main')
  await screen.findByText('lint hỏng')
  await screen.findByText(/Đang merge dở/)
})

test('xóa nhánh báo số commit sẽ mất', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb'), branch('origin/feat', 'bbbb', { remote: true })]
  handlers.only_on = () => 2
  render(<App />)
  await menu('feat', 'Xóa nhánh…')
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('2 commit chỉ có trên nhánh này và sẽ mất.')
  fireEvent.click(box.getByText('Xóa nhánh'))
  await waitFor(() => expect(called('delete_branch')[0].args).toEqual({ repo: 'C:/a', name: 'feat' }))
  await menu('origin/feat', 'Xóa nhánh trên remote…')
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Xóa nhánh'))
  await waitFor(() => expect(called('delete_remote_branch')[0].args.name).toBe('origin/feat'))
})

test('force push liệt kê đúng commit bị thay', async () => {
  handlers.status = () => status({ oid: 'n2', upstream: 'origin/main', ahead: 1, behind: 2 })
  handlers.branches = () => [branch('main', 'n2', { current: true }), branch('origin/main', 'o2', { remote: true })]
  handlers.log = () => [commit('n2', ['r']), commit('o2', ['o1']), commit('o1', ['r']), commit('r')]
  render(<App />)
  fireEvent.click(await button('Kiểu push khác'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Force push…' }))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['o2 tiêu đề o2', 'o1 tiêu đề o1'])
  fireEvent.click(box.getByText('Force push'))
  await waitFor(() => expect(called('push')[0].args).toEqual({ repo: 'C:/a', force: true }))
})

test('nhánh chưa gắn upstream nhưng đã có trên remote vẫn force push được', async () => {
  handlers.status = () => status({ branch: 'feat', oid: 'n1' })
  handlers.branches = () => [branch('feat', 'n1', { current: true }), branch('origin/feat', 'o1', { remote: true }), branch('origin/main', 'r', { remote: true })]
  handlers.log = () => [commit('n1', ['r']), commit('o1', ['r']), commit('r')]
  render(<App />)
  fireEvent.click(await button('Kiểu push khác'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Force push…' }))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['o1 tiêu đề o1'])
  box.getByText(/origin\/feat/)
})

test('bấm nhánh cũ thì tải thêm lịch sử tới khi thấy commit của nó', async () => {
  handlers.branches = () => [branch('cũ', 'id1200')]
  handlers.log = ({ skip }) => Array.from({ length: Math.min(500, 1300 - skip) }, (_, i) => commit(`id${skip + i}`, [`id${skip + i + 1}`]))
  render(<App />)
  fireEvent.click(await screen.findByText('cũ'))
  await screen.findByText('tiêu đề id1200', { selector: 'p' })
  expect(called('commit_files').at(-1)!.args.id).toBe('id1200')
}, 20000)

test('bấm stash thì xem được file bên trong, kể cả file chưa theo dõi', async () => {
  handlers.stashes = () => [{ index: 0, id: 's0', date: '2026-12-23T08:00:00+07:00', message: 'cất tạm' }]
  handlers.stash_files = () => [{ status: 'M', path: 'a.txt', orig: null, id: 's0' }, { status: '?', path: 'mới.txt', orig: null, id: 'u0' }]
  render(<App />)
  fireEvent.click(await screen.findByText('cất tạm'))
  fireEvent.click(await screen.findByText('mới.txt'))
  await waitFor(() => expect(called('diff_commit').at(-1)!.args).toEqual({ repo: 'C:/a', id: 'u0', path: 'mới.txt' }))
  fireEvent.click(await button('Pop'))
  await waitFor(() => expect(called('stash_op')[0].args).toEqual({ repo: 'C:/a', index: 0, id: 's0', op: 'pop' }))
})

test('commit trên nhánh khác thì cherry-pick, trên nhánh này thì revert', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('tiêu đề bbbb', 'Cherry-pick vào main')
  await waitFor(() => expect(called('cherry_pick')[0].args.id).toBe('bbbb'))
  fireEvent.contextMenu(await screen.findByText('tiêu đề aaaa', { selector: 'span' }))
  await screen.findByRole('menuitem', { name: 'Revert commit này' })
  expect(screen.queryByText('Cherry-pick vào main')).toBeNull()
})

test('tạo tag rồi push luôn nếu được chọn', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await menu('origin/main', 'Tạo tag tại đây…')
  fireEvent.change(await screen.findByLabelText('Tên tag'), { target: { value: 'v1' } })
  fireEvent.click(screen.getByText('Push tag này lên remote luôn'))
  fireEvent.click(await button('Tạo tag'))
  await waitFor(() => expect(called('push_tag')[0].args).toEqual({ repo: 'C:/a', name: 'v1' }))
  expect(called('create_tag')[0].args).toEqual({ repo: 'C:/a', name: 'v1', id: 'aaaa', message: '' })
})

test('làm mới khi cửa sổ được chọn lại', async () => {
  render(<App />)
  await button('Push')
  const before = called('status').length
  fireEvent.focus(window)
  await waitFor(() => expect(called('status').length).toBe(before + 1))
})

test('không có Git thì hiện hướng dẫn, vẫn đóng được cửa sổ', async () => {
  handlers.status = () => { throw 'GIT_NOT_FOUND' }
  render(<App />)
  await screen.findByText('Không tìm thấy Git trên máy')
  await button('Đóng')
})
