import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { App } from './App'
import { speak } from './text'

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
  speak('vi')
  handlers = {
    repos: () => ({ repos: ['C:/a', 'C:/b'], last: 'C:/a' }),
    open_repo: ({ path }) => path,
    status: () => status(),
    log: () => [], branches: () => [], tags: () => [], stashes: () => [], commit_files: () => [],
    account: () => ({ needed: true, username: 'toi', github: true }),
    diff_file: () => ({ text: '', cut: false, hunks: [] }),
    diff_commit: () => ({ text: '', cut: false, hunks: [] }),
    list_accounts: () => [{ name: 'toi', signedIn: true }, { name: 'khac', signedIn: true }],
    missing_account: () => null,
    any_signed_in: () => true,
    risks: () => [],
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
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung bản ghi')
  fireEvent.change(box, { target: { value: 'sửa x' } })
  fireEvent.click(await button('Ghi vào main'))
  await screen.findByText('lint hỏng')
  screen.getByText('Không ghi vào main được')
  expect(box.value).toBe('sửa x')
  handlers.commit = () => null
  await waitFor(async () => expect((await button('Ghi vào main')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Ghi vào main'))
  await waitFor(() => expect(box.value).toBe(''))
  expect(called('commit')[1].args).toEqual({ repo: 'C:/a', message: 'sửa x', amend: false })
  expect(screen.queryByText('lint hỏng')).toBeNull()
})

test('push khi chưa có tài khoản mở hộp chọn, chọn xong mới push', async () => {
  handlers.account = () => ({ needed: true, username: null, github: true })
  handlers.missing_account = () => called('set_account').length ? null : 'github'
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Dùng tài khoản này'))
  await waitFor(() => expect(called('push').length).toBe(1))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'khac' })
  expect(called('push')[0].args).toEqual({ repo: 'C:/a', force: false })
  expect(calls.findIndex(c => c.cmd === 'set_account')).toBeLessThan(calls.findIndex(c => c.cmd === 'push'))
})

test('chọn nhầm tài khoản: báo lỗi trong hộp, không push', async () => {
  handlers.account = () => ({ needed: true, username: null, github: true })
  handlers.missing_account = () => 'github'
  handlers.set_account = () => { throw 'remote: Repository not found.' }
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  expect((await button('Dùng tài khoản này')).disabled).toBe(true)
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Dùng tài khoản này'))
  const alert = await within(screen.getByRole('dialog')).findByRole('alert')
  expect(alert.textContent).toContain('khac không có quyền vào kho này')
  expect(alert.textContent).toContain('remote: Repository not found.')
  expect(called('push')).toEqual([])
})

/** App chưa có tài khoản nào, còn Windows đang giữ sẵn `windows`. Thêm và gỡ có tác dụng thật như phần Rust. */
const noneYet = (...windows: string[]) => {
  let added: string[] = []
  const add = (name: string) => { added = [...added, name]; return null }
  handlers.account = () => ({ needed: true, username: null, github: true })
  let used = false
  handlers.missing_account = () => used ? null : 'github'
  handlers.any_signed_in = () => added.length > 0
  handlers.set_account = () => { used = true; return null }
  handlers.list_accounts = () => added.map(name => ({ name, signedIn: true }))
  handlers.windows_accounts = () => windows
  handlers.add_account = ({ name }) => add(name)
  handlers.remove_account = ({ name }) => { added = added.filter(n => n !== name); return null }
  return add
}

test('mới cài thì chưa có tài khoản nào, không tự lấy tài khoản của Windows', async () => {
  noneYet('cua-windows')
  render(<App />)
  fireEvent.click(await button('Chọn tài khoản'))
  await screen.findByText(/Chưa có tài khoản nào/)
  expect(screen.queryByText('cua-windows')).toBeNull()
  expect(called('windows_accounts')).toEqual([])
  expect(called('add_account')).toEqual([])
})

test('đăng nhập tài khoản mới xong thì chọn sẵn nó, rồi gửi lên tiếp', async () => {
  const add = noneYet()
  handlers.login = () => { add('moi'); return ['moi'] }
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  fireEvent.click(await button('Đăng nhập GitHub…'))
  await waitFor(async () => expect((await button('Dùng tài khoản này')).disabled).toBe(false))
  fireEvent.click(await button('Dùng tài khoản này'))
  await waitFor(() => expect(called('push').length).toBe(1))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'moi' })
})

test('đăng nhập trúng tài khoản Windows đã có thì mời chọn nó, không tự thêm', async () => {
  noneYet('co-san')
  handlers.login = () => []
  render(<App />)
  fireEvent.click(await button('Chọn tài khoản'))
  fireEvent.click(await button('Đăng nhập GitHub…'))
  await button('Thêm co-san')
  expect(called('add_account')).toEqual([])
})

test('chỉ thêm tài khoản của Windows khi bấm thêm', async () => {
  noneYet('mot', 'hai')
  render(<App />)
  fireEvent.click(await button('Chọn tài khoản'))
  fireEvent.click(await button('Lấy từ Windows…'))
  fireEvent.click(await button('Thêm hai'))
  await screen.findByRole('radio', { name: 'hai' })
  expect(called('add_account').map(c => c.args)).toEqual([{ name: 'hai' }])
  await button('Thêm mot')
  expect(screen.queryByRole('button', { name: 'Thêm hai' })).toBeNull()
})

test('gỡ tài khoản khỏi danh sách', async () => {
  noneYet()('mot')
  render(<App />)
  fireEvent.click(await button('Chọn tài khoản'))
  fireEvent.click(await button('Gỡ mot khỏi danh sách'))
  await screen.findByText(/Chưa có tài khoản nào/)
  expect(called('remove_account')[0].args).toEqual({ name: 'mot' })
})

test('gửi lên khi tài khoản hết đăng nhập: không gọi Git, đăng nhập lại xong thì gửi tiếp', async () => {
  let signedIn = false
  handlers.missing_account = () => signedIn ? null : 'github'
  handlers.list_accounts = () => [{ name: 'toi', signedIn }]
  handlers.login = () => { signedIn = true; return ['toi'] }
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  await screen.findByText('Tài khoản toi không còn đăng nhập trên máy này. Hãy đăng nhập lại hoặc chọn tài khoản khác.')
  expect(called('push')).toEqual([])
  expect((await button('Dùng tài khoản này')).disabled).toBe(true)
  fireEvent.click(await button('Đăng nhập GitHub…'))
  await waitFor(async () => expect((await button('Dùng tài khoản này')).disabled).toBe(false))
  fireEvent.click(await button('Dùng tài khoản này'))
  await waitFor(() => expect(called('push').length).toBe(1))
})

test('tài khoản còn đăng nhập thì gửi lên luôn, bao nhiêu lần cũng không hỏi', async () => {
  render(<App />)
  for (const times of [1, 2, 3]) {
    await waitFor(async () => expect((await button('Gửi lên GitHub')).matches(':disabled')).toBe(false))
    fireEvent.click(await button('Gửi lên GitHub'))
    await waitFor(() => expect(called('push').length).toBe(times))
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(called('missing_account').length).toBe(3)
})

test('lỗi do sai tài khoản có nút đổi tài khoản', async () => {
  handlers.push = () => { throw 'error: 403' }
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  fireEvent.click(await button('Đổi tài khoản'))
  await screen.findByText('khac')
})

test('bỏ thay đổi phải xác nhận, nút an toàn được chọn sẵn', async () => {
  handlers.status = () => status({ files: [file('sửa.txt'), file('mới.txt', { worktree: '?', untracked: true })] })
  render(<App />)
  fireEvent.click((await screen.findAllByText('Bỏ thay đổi…'))[0])
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('mới.txt (xóa hẳn tệp)')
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
  fireEvent.click((await screen.findAllByText('Chọn đoạn'))[1])
  await waitFor(() => expect(called('hunk')[0].args).toEqual({ repo: 'C:/a', path: 'x', id: 'h2', lines: null, op: 'stage' }))
  await waitFor(() => expect(screen.getAllByText('Bỏ đoạn…')[0].matches(':disabled')).toBe(false))
  fireEvent.click(screen.getAllByText('Bỏ đoạn…')[0])
  const box = within(await screen.findByRole('alertdialog'))
  expect(called('hunk').length).toBe(1)
  box.getByText('x, dòng 1')
  fireEvent.click(box.getByText('Bỏ thay đổi'))
  await waitFor(() => expect(called('hunk')[1].args).toMatchObject({ id: 'h1', op: 'discard' }))
})

test('đoạn không có mã thì không có nút', async () => {
  handlers.status = () => status({ files: [file('x', { worktree: '?', untracked: true })] })
  handlers.diff_file = () => ({ text: TWO, cut: false, hunks: [] })
  render(<App />)
  await screen.findByText('MỘT')
  expect(screen.queryByText('Chọn đoạn')).toBeNull()
})

test('amend commit đã push có cảnh báo', async () => {
  handlers.last_commit = () => ({ message: 'cũ', pushed: true })
  render(<App />)
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Sửa bản ghi cuối' }))
  await screen.findByText('Bản ghi này đã có trên GitHub. Sửa xong thì phải gửi đè.')
  expect(screen.getByLabelText<HTMLTextAreaElement>('Nội dung bản ghi').value).toBe('cũ')
})

test('commit cuối đã khác, hoặc đang merge dở, thì thôi amend; chỉ giữ nội dung tự gõ', async () => {
  const files = [file('x.txt', { index: 'M', worktree: ' ' })]
  const amend = () => screen.findByRole('checkbox', { name: 'Sửa bản ghi cuối' })
  const box = () => screen.findByLabelText<HTMLTextAreaElement>('Nội dung bản ghi')
  const other = { branch: 'b', oid: 'bbbb' }
  for (const [now, typed, left] of [[other, '', ''], [other, 'đang gõ', 'đang gõ'], [{ state: 'merge', mergeMsg: "Merge branch 'b'" }, '', "Merge branch 'b'"]] as const) {
    handlers.status = () => status({ files })
    handlers.last_commit = () => ({ message: 'cuối ở main', pushed: true })
    render(<App />)
    fireEvent.click(await amend())
    await waitFor(async () => expect((await box()).value).toBe('cuối ở main'))
    if (typed) fireEvent.change(await box(), { target: { value: typed } })
    handlers.status = () => status({ files, ...now })
    fireEvent.focus(window)
    await waitFor(async () => expect((await amend()).getAttribute('aria-checked')).toBe('false'))
    expect((await box()).value).toBe(left)
    if (!left) {
      handlers.last_commit = () => ({ message: 'cuối ở b', pushed: false })
      fireEvent.click(await amend())
      await waitFor(async () => expect((await box()).value).toBe('cuối ở b'))
      fireEvent.click(await amend())
    }
    fireEvent.click(await button(/^Ghi vào/))
    await waitFor(() => expect(called('commit').at(-1)?.args).toEqual({ repo: 'C:/a', message: left || 'cuối ở b', amend: false }))
    cleanup()
    calls = []
  }
})

test('đang merge dở: điền sẵn nội dung, còn xung đột thì chưa commit được', async () => {
  handlers.status = () => status({ state: 'merge', mergeMsg: "Merge branch 'b'", files: [file('x.txt', { conflict: true })] })
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung bản ghi')
  expect(box.value).toBe("Merge branch 'b'")
  expect((await button('Ghi vào main')).disabled).toBe(true)
  fireEvent.click(await button('Hủy gộp…'))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Hủy gộp'))
  await waitFor(() => expect(called('resume')[0].args).toEqual({ repo: 'C:/a', step: 'abort' }))
})

test('đang rebase dở: không có ô commit, hết xung đột mới tiếp tục được', async () => {
  let conflict = true
  handlers.status = () => status({ branch: null, state: 'rebase', rebasing: 'feat', step: [1, 3], files: [file('x.txt', conflict ? { conflict } : { index: 'M', worktree: ' ' })] })
  render(<App />)
  await screen.findByText(/Đang viết lại nhánh feat dở \(bước 1\/3\)/)
  expect(screen.queryByLabelText('Nội dung bản ghi')).toBeNull()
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
  await menu('feat', 'Gộp vào main')
  await screen.findByText(/Còn 1 tệp xung đột/)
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
  await menu('tiêu đề bbbb', 'Chép vào main')
  await screen.findByText(/không còn thay đổi nào để thêm/)
  expect(screen.queryByRole('alert')).toBeNull()
  await waitFor(async () => expect((await button('Bỏ qua bản ghi này')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Bỏ qua bản ghi này'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('skip'))
})

test('cherry-pick commit đã có sẵn khi còn file chưa theo dõi: vẫn chỉ cách bỏ qua, không dọa mất file đó', async () => {
  let state: string | null = null
  handlers.status = () => status({ state, files: [file('ghi chú.txt', { worktree: '?', untracked: true })] })
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  handlers.cherry_pick = () => { state = 'cherry-pick'; throw 'The previous cherry-pick is now empty' }
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('tiêu đề bbbb', 'Chép vào main')
  await screen.findByText(/không còn thay đổi nào để thêm/)
  expect(screen.queryByRole('alert')).toBeNull()
  expect((await button('Tiếp tục')).disabled).toBe(true)
  await waitFor(async () => expect((await button('Hủy chép…')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Hủy chép…'))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.queryByText('ghi chú.txt')).toBeNull()
  fireEvent.click(box.getByText('Đóng'))
  fireEvent.click(await button('Bỏ qua bản ghi này'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('skip'))
})

test('đang dở mà không có file nào: việc khác hỏng vẫn phải báo lỗi', async () => {
  handlers.status = () => status({ branch: null, state: 'rebase', rebasing: 'feat', step: [1, 2] })
  handlers.push = () => { throw 'DETACHED' }
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  expect((await screen.findByRole('alert')).textContent).toContain('Bạn không ở nhánh nào.')
})

test('merge dừng vì hook thì vẫn phải thấy câu báo của hook', async () => {
  let state: string | null = null
  handlers.status = () => status(state ? { state, files: [file('x.txt', { index: 'M', worktree: ' ' })] } : {})
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.merge = () => { state = 'merge'; throw 'lint hỏng' }
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('feat', 'Gộp vào main')
  await screen.findByText('lint hỏng')
  await screen.findByText(/Đang gộp dở/)
})

test('xóa nhánh báo số commit sẽ mất', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb'), branch('origin/feat', 'bbbb', { remote: true })]
  handlers.only_on = () => 2
  render(<App />)
  await menu('feat', 'Xóa nhánh…')
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('2 bản ghi chỉ có trên nhánh này và sẽ mất.')
  fireEvent.click(box.getByText('Xóa nhánh'))
  await waitFor(() => expect(called('delete_branch')[0].args).toEqual({ repo: 'C:/a', name: 'feat' }))
  await menu('origin/feat', 'Xóa nhánh trên GitHub…')
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Xóa nhánh'))
  await waitFor(() => expect(called('delete_remote_branch')[0].args.name).toBe('origin/feat'))
})

test('force push liệt kê đúng commit bị thay', async () => {
  handlers.status = () => status({ oid: 'n2', upstream: 'origin/main', ahead: 1, behind: 2 })
  handlers.branches = () => [branch('main', 'n2', { current: true }), branch('origin/main', 'o2', { remote: true })]
  handlers.log = () => [commit('n2', ['r']), commit('o2', ['o1']), commit('o1', ['r']), commit('r')]
  render(<App />)
  fireEvent.click(await button('Cách gửi khác'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Gửi đè…' }))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['o2 tiêu đề o2', 'o1 tiêu đề o1'])
  fireEvent.click(box.getByText('Gửi đè'))
  await waitFor(() => expect(called('push')[0].args).toEqual({ repo: 'C:/a', force: true }))
})

test('nhánh chưa gắn upstream nhưng đã có trên remote vẫn force push được', async () => {
  handlers.status = () => status({ branch: 'feat', oid: 'n1' })
  handlers.branches = () => [branch('feat', 'n1', { current: true }), branch('origin/feat', 'o1', { remote: true }), branch('origin/main', 'r', { remote: true })]
  handlers.log = () => [commit('n1', ['r']), commit('o1', ['r']), commit('r')]
  render(<App />)
  fireEvent.click(await button('Cách gửi khác'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Gửi đè…' }))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['o1 tiêu đề o1'])
  box.getByText(/origin\/feat/)
})

test('bấm nhánh cũ thì tải thêm lịch sử tới khi thấy commit của nó', async () => {
  handlers.branches = () => [branch('cũ', 'id1200')]
  handlers.log = ({ count }) => Array.from({ length: Math.min(count, 1300) }, (_, i) => commit(`id${i}`, [`id${i + 1}`]))
  render(<App />)
  fireEvent.click(await screen.findByText('cũ'))
  await screen.findByText('tiêu đề id1200', { selector: 'p' })
  await waitFor(() => expect(called('commit_files').at(-1)!.args.id).toBe('id1200'))
}, 20000)

test('bấm stash thì xem được file bên trong, kể cả file chưa theo dõi', async () => {
  handlers.stashes = () => [{ index: 0, id: 's0', date: '2026-12-23T08:00:00+07:00', message: 'cất tạm' }]
  handlers.stash_files = () => [{ status: 'M', path: 'a.txt', orig: null, id: 's0' }, { status: '?', path: 'mới.txt', orig: null, id: 'u0' }]
  render(<App />)
  fireEvent.click(await screen.findByText('cất tạm'))
  fireEvent.click(await screen.findByText('mới.txt'))
  await waitFor(() => expect(called('diff_commit').at(-1)!.args).toEqual({ repo: 'C:/a', file: { status: '?', path: 'mới.txt', orig: null, id: 'u0' } }))
  fireEvent.click(await button('Lấy ra và xóa'))
  await waitFor(() => expect(called('stash_op')[0].args).toEqual({ repo: 'C:/a', index: 0, id: 's0', op: 'pop' }))
})

test('commit trên nhánh khác thì cherry-pick, trên nhánh này thì revert', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('tiêu đề bbbb', 'Chép vào main')
  await waitFor(() => expect(called('cherry_pick')[0].args.id).toBe('bbbb'))
  fireEvent.contextMenu(await screen.findByText('tiêu đề aaaa', { selector: 'span' }))
  await screen.findByRole('menuitem', { name: 'Hoàn tác bản ghi này' })
  expect(screen.queryByText('Chép vào main')).toBeNull()
})

test('tạo tag rồi push luôn nếu được chọn', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await menu('origin/main', 'Tạo thẻ tại đây…')
  fireEvent.change(await screen.findByLabelText('Tên thẻ'), { target: { value: 'v1' } })
  fireEvent.click(screen.getByText('Gửi thẻ này lên GitHub luôn'))
  fireEvent.click(await button('Tạo thẻ'))
  await waitFor(() => expect(called('push_tag')[0].args).toEqual({ repo: 'C:/a', name: 'v1' }))
  expect(called('create_tag')[0].args).toEqual({ repo: 'C:/a', name: 'v1', id: 'aaaa', message: '' })
  await screen.findByText('Đã gửi thẻ v1 lên GitHub')
})

test('nút lấy và gửi nói rõ là GitHub, repo ở nơi khác thì ghi máy chủ', async () => {
  handlers.account = ({ repo }) => ({ needed: false, username: null, github: repo === 'C:/a' })
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  fireEvent.click(await button('Lấy từ GitHub'))
  await screen.findByText('Đã lấy từ GitHub về')
  fireEvent.click(await button('Gửi lên GitHub'))
  await screen.findByText('Đã gửi main lên GitHub')
  screen.getByText('Trên GitHub')
  fireEvent.click(await button('a'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'b' }))
  await button('Lấy từ máy chủ')
  await button('Gửi lên máy chủ')
  screen.getByText('Trên máy chủ')
})

test('làm mới khi cửa sổ được chọn lại', async () => {
  render(<App />)
  await button('Gửi lên GitHub')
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

test('đổi sang tiếng Anh: cả app đổi theo, nội dung đang gõ vẫn còn', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt', { index: 'M', worktree: ' ' })] })
  handlers.diff_file = () => ({ text: TWO.replace(/[^\x20-\x7e\n]/g, '?'), cut: true, hunks: ['h1', 'h2'] })
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Nội dung bản ghi'), { target: { value: 'typing' } })
  fireEvent.click(await button('a'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Ngôn ngữ' }))
  expect((await screen.findByRole('menuitemcheckbox', { name: 'Tiếng Việt' })).getAttribute('aria-checked')).toBe('true')
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'English' }))
  await button('Commit to main')
  await screen.findAllByText('Unstage hunk')
  expect(screen.getByLabelText<HTMLTextAreaElement>('Commit message').value).toBe('typing')
  expect(document.documentElement.lang).toBe('en')
  expect(localStorage.getItem('lang')).toBe('en')
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  expect(document.body.innerHTML).not.toMatch(/[À-ỹ]/)
})

test('không ở nhánh nào: giao diện tiếng Việt không lộ chữ HEAD, (no branch) của Git', async () => {
  handlers.status = () => status({ branch: null, oid: 'aaaa1111bbbb' })
  handlers.log = () => [commit('aaaa1111bbbb', [], { refs: [{ name: 'HEAD', kind: 'head' }] })]
  handlers.stashes = () => [{ index: 0, id: 's0', date: '2026-12-23T08:00:00+07:00', message: 'WIP on (no branch): aaaa111 tiêu đề' }]
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await screen.findByText('Đang đứng ở đây')
  screen.getByText('Chưa đặt tên')
  fireEvent.click(await button('Nhánh mới'))
  await screen.findByText(/^Bắt đầu từ aaaa111\./)
  expect(document.body.innerHTML).not.toMatch(/HEAD|no branch/)
})

test('hộp chọn thư mục của Windows có tiêu đề tiếng Việt', async () => {
  render(<App />)
  for (const [item, then] of [['Thêm kho có sẵn…'], ['Sao chép kho về máy…', 'Chọn…']]) {
    fireEvent.click(await button('a'))
    fireEvent.click(await screen.findByRole('menuitem', { name: item }))
    if (then) fireEvent.click(await button(then))
  }
  await waitFor(() => expect(called('plugin:dialog|open').map(c => c.args.options.title)).toEqual(['Chọn thư mục kho', 'Đặt trong thư mục']))
})

test('kho đã mất thư mục vẫn mở tới được để gỡ khỏi danh sách', async () => {
  const gone = ({ path, repo }: Record<string, string>) => {
    if ((path ?? repo) === 'C:/b') throw "fatal: cannot change to 'C:/b': No such file or directory"
    return path ?? status()
  }
  Object.assign(handlers, { open_repo: gone, status: gone, remove_repo: () => ({ repos: ['C:/a'], last: null }) })
  render(<App />)
  fireEvent.click(await button('a'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'b' }))
  await screen.findByText('Không mở được b')
  expect((await screen.findByRole('alert')).textContent).toContain('Thư mục này không còn nữa')
  fireEvent.click(await button('b'))
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Gỡ b khỏi danh sách/ }))
  await button('a')
  expect(called('remove_repo')[0].args).toEqual({ path: 'C:/b' })
})

test('hết commit cũ thì không còn nút tải thêm', async () => {
  handlers.log = () => Array.from({ length: 500 }, (_, i) => commit(`id${i}`, i < 499 ? [`id${i + 1}`] : []))
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  fireEvent.click(await button('Tải thêm bản ghi cũ hơn'))
  await waitFor(() => expect(screen.queryByText('Tải thêm bản ghi cũ hơn')).toBeNull())
}, 20000)

test('phần Thay đổi và Lịch sử, tài khoản, nhánh đang đứng ở đúng chỗ của chúng', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt')] })
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  render(<App />)
  const bar = within(await screen.findByRole('banner')), side = within(await screen.findByRole('navigation'))
  expect(side.getAllByRole('tab').map(e => [e.textContent, e.getAttribute('aria-selected')])).toEqual([['Thay đổi2', 'true'], ['Lịch sử', 'false']])
  expect(bar.getByTitle('Nhánh đang đứng').textContent).toBe('main')
  expect(bar.queryByRole('tab')).toBeNull()
  fireEvent.click(side.getByRole('button', { name: 'toi' }))
  await screen.findByText('Kho này dùng tài khoản GitHub nào?')
})

test('chỉ vạch trên cùng theo màu của nhánh đang đứng, nút chính thì không', async () => {
  const root = document.documentElement.style
  handlers.branches = () => [branch('main', 'aaaa'), branch('feat', 'bbbb', { current: true })]
  handlers.status = () => status({ branch: 'feat' })
  render(<App />)
  await waitFor(() => expect(root.getPropertyValue('--here')).toMatch(/^var\(--line-[1-6]\)$/))
  handlers.status = () => status()
  fireEvent.focus(window)
  await waitFor(() => expect(root.getPropertyValue('--here')).toBe('var(--line-0)'))
  expect(root.getPropertyValue('--primary')).toBe('')
})

test('mỗi tệp ghi rõ bằng chữ là mới, sửa hay xóa', async () => {
  handlers.status = () => status({ files: [
    file('a', { index: 'A', worktree: ' ' }), file('r', { index: 'R', worktree: ' ', orig: 'cũ' }), file('m'), file('d', { worktree: 'D' }), file('u', { worktree: '?', untracked: true }),
    file('c', { index: 'U', worktree: 'U', conflict: true }),
  ] })
  render(<App />)
  const rows = await screen.findAllByRole('option')
  expect(rows.map(r => r.lastElementChild!.textContent)).toEqual(['Xung đột', 'Mới', 'Đổi tên', 'Sửa', 'Xóa', 'Mới'])
  expect(rows.at(-1)!.lastElementChild!.getAttribute('title')).toBe('Chưa được theo dõi')
})

test('nhánh trên máy chủ ở cùng chỗ với nhánh trên máy thì chung một nhãn', async () => {
  const ref = (name: string, kind: string) => ({ name, kind })
  handlers.log = () => [
    commit('bbbb', ['aaaa'], { refs: [ref('main', 'head'), ref('v1', 'tag'), ref('origin/main', 'remote'), ref('feat', 'branch')] }),
    commit('aaaa', [], { refs: [ref('origin/feat', 'remote')] }),
  ]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Lịch sử' }))
  const labels = async (row: string) => [...(await screen.findByText(row, { selector: 'span' })).closest('[role=option]')!.querySelectorAll('[style*="--c"]')].map(e => [e.textContent, e.getAttribute('title')])
  expect(await labels('tiêu đề bbbb')).toEqual([['main', 'main\norigin/main'], ['v1', 'v1']])
  expect(screen.getByText('+1').title).toBe('feat')
  expect(await labels('tiêu đề aaaa')).toEqual([['origin/feat', 'origin/feat']])
})

test('F5 làm mới, chuột phải không ra menu của trình duyệt', async () => {
  render(<App />)
  const box = await screen.findByLabelText('Nội dung bản ghi')
  const before = called('status').length
  fireEvent.keyDown(box, { key: 'F5' })
  await waitFor(() => expect(called('status').length).toBe(before + 1))
  expect(fireEvent.contextMenu(screen.getByText('Lịch sử'))).toBe(false)
  expect(screen.queryByRole('menu')).toBeNull()
  expect(fireEvent.contextMenu(box)).toBe(false)
  await screen.findByRole('menuitem', { name: 'Dán' })
})

test('repo lồng trong repo thì nói rõ, không hỏi Git diff', async () => {
  handlers.status = () => status({ files: [file('con/', { worktree: '?', untracked: true })] })
  render(<App />)
  await screen.findByText('Thư mục này là một kho khác nằm trong kho này.')
  expect(called('diff_file')).toEqual([])
})

test('lỗi hay gặp có lời giải thích, vẫn xem được nguyên văn của Git', async () => {
  handlers.push = () => { throw ' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs' }
  render(<App />)
  fireEvent.click(await button('Gửi lên GitHub'))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Bấm Lấy từ GitHub trước rồi gửi lại.')
  expect(alert.textContent).toContain('[rejected]')
  expect(within(alert).queryByText('Đổi tài khoản')).toBeNull()
})

const LINES = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,4 @@\n giữ\n-cũ một\n-cũ hai\n+mới một\n+mới hai\n+mới ba\n@@ -20 +21 @@\n-xa\n+gần\n'

/** jsdom không xếp chỗ, nên cho mỗi dòng cao 20px kể từ mép trên của đoạn. */
const drag = (text: string, from: number, to = from, shiftKey = false) => {
  const box = screen.getByText(text).parentElement!
  box.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20 * box.childElementCount)
  fireEvent.pointerDown(screen.getByText(text), { button: 0, clientY: 20 * from + 5, shiftKey })
  fireEvent.pointerUp(window, { clientY: 20 * to + 5 })
}

test('chọn từng dòng trong một đoạn', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: LINES, cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  await screen.findByText('cũ một')
  drag('cũ một', 1)
  await button('Chọn 1 dòng')
  drag('cũ một', 4, 3)
  await button('Chọn 3 dòng')
  expect(screen.getAllByText('Chọn đoạn').length).toBe(1)
  // Bấm lại dòng đang chọn thì bỏ nó; kéo quá mép dưới thì lấy tới dòng cuối của đoạn.
  drag('cũ một', 3)
  await button('Chọn 2 dòng')
  drag('cũ một', 5, 99)
  fireEvent.click(await button('Chọn 3 dòng'))
  await waitFor(() => expect(called('hunk')[0].args).toEqual({ repo: 'C:/a', path: 'x', id: 'h1', lines: [1, 4, 5], op: 'stage' }))

  // Bấm dòng không đổi là bỏ chọn hết; Shift+bấm lấy từ dòng bấm trước.
  drag('cũ một', 0)
  await waitFor(() => expect(screen.getAllByText('Chọn đoạn').length).toBe(2))
  drag('cũ một', 1)
  drag('cũ một', 3, 3, true)
  await button('Chọn 3 dòng')
  // Chọn ở đoạn khác thì đoạn này thôi.
  drag('xa', 0)
  await button('Chọn 1 dòng')
  await waitFor(() => expect(screen.getByText('Bỏ 1 dòng…').matches(':disabled')).toBe(false))
  fireEvent.click(screen.getByText('Bỏ 1 dòng…'))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['- xa'])
  fireEvent.click(box.getByText('Bỏ thay đổi'))
  await waitFor(() => expect(called('hunk')[1].args).toMatchObject({ id: 'h2', lines: [0], op: 'discard' }))
  // Git giả nên đoạn này vẫn còn nguyên: dòng vẫn đang chọn, Esc thì bỏ.
  fireEvent.keyDown(screen.getByText('xa'), { key: 'Escape' })
  await waitFor(() => expect(screen.getAllByText('Chọn đoạn').length).toBe(2))
})

const chain = () => {
  handlers.status = () => status({ oid: 'c3', upstream: 'origin/main', ahead: 2 })
  handlers.branches = () => [branch('main', 'c3', { current: true })]
  handlers.log = () => [commit('c3', ['c2']), commit('c2', ['c1'], { body: 'thân c2' }), commit('c1', ['c0']), commit('c0')]
}
const rows = () => within(screen.getByRole('dialog')).getAllByRole('option')

test('rebase interactive: gộp, bỏ, đổi chỗ, sửa nội dung', async () => {
  chain()
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('tiêu đề c1', 'Sắp xếp lại từ đây…')
  const dialog = within(await screen.findByRole('dialog'))
  const run = dialog.getByRole<HTMLButtonElement>('button', { name: 'Viết lại nhánh' })
  const message = () => dialog.getByLabelText<HTMLTextAreaElement>('Nội dung bản ghi')
  expect(rows().map(r => r.textContent)).toEqual(['tiêu đề c3', 'tiêu đề c2', 'tiêu đề c1'].map((s, n) => `${s}c${3 - n}Gộp xuốngBỏ`))
  expect(run.disabled).toBe(true)
  const toggle = (row: number, name: string) => within(rows()[row]).getByRole<HTMLButtonElement>('button', { name })
  expect(toggle(2, 'Gộp xuống').disabled).toBe(true)

  // Gộp c2 vào c1: nội dung nối lại, sửa được; commit đã gửi lên thì báo trước.
  expect(message().value).toBe('tiêu đề c1')
  fireEvent.change(message(), { target: { value: 'c1 sửa' } })
  dialog.getByText(/phải gửi đè/)
  fireEvent.click(toggle(1, 'Gộp xuống'))
  expect(message().value).toBe('c1 sửa\n\ntiêu đề c2\n\nthân c2')
  fireEvent.change(message(), { target: { value: 'c1 và c2' } })
  expect(rows()[2].textContent).toContain('c1 và c2')
  fireEvent.click(toggle(0, 'Bỏ'))
  dialog.getByText('Bản ghi này sẽ bị bỏ cùng với các thay đổi trong đó.')
  // c3 xuống dưới c2.
  fireEvent.keyDown(dialog.getByRole('listbox'), { key: 'ArrowDown', altKey: true })
  expect(rows().map(r => r.textContent!.match(/c\d(?=Gộp)/)![0])).toEqual(['c2', 'c3', 'c1'])
  fireEvent.click(run)
  await waitFor(() => expect(called('rearrange')[0].args).toEqual({
    repo: 'C:/a',
    todo: [{ id: 'c1', action: 'pick', message: null }, { id: 'c3', action: 'drop', message: null }, { id: 'c2', action: 'fixup', message: 'c1 và c2' }],
  }))
})

test('rebase interactive: chỉ sửa phần chưa gửi lên thì không nhắc gửi đè', async () => {
  chain()
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  await menu('tiêu đề c1', 'Sắp xếp lại từ đây…')
  const dialog = within(await screen.findByRole('dialog'))
  const run = dialog.getByRole<HTMLButtonElement>('button', { name: 'Viết lại nhánh' })
  fireEvent.click(rows()[1])
  const message = dialog.getByLabelText('Nội dung bản ghi')
  fireEvent.change(message, { target: { value: ' ' } })
  expect(run.disabled).toBe(true)
  fireEvent.change(message, { target: { value: 'c2 mới' } })
  expect(run.disabled).toBe(false)
  expect(dialog.queryByText(/phải gửi đè/)).toBeNull()
  for (const row of rows()) fireEvent.click(within(row).getByRole('button', { name: 'Bỏ' }))
  expect(run.disabled).toBe(true)
})

test('rebase interactive: vướng commit merge thì không mở, còn thay đổi chưa commit thì báo', async () => {
  chain()
  handlers.log = () => [commit('c3', ['c2']), commit('c2', ['c1', 'x']), commit('c1'), commit('x')]
  handlers.status = () => status({ oid: 'c3', files: [file('a.txt')] })
  render(<App />)
  fireEvent.click(await screen.findByText('Lịch sử'))
  fireEvent.contextMenu(await screen.findByText('tiêu đề c1', { selector: 'span' }))
  expect((await screen.findByRole('menuitem', { name: 'Sắp xếp lại (vướng một bản ghi gộp)' })).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await menu('tiêu đề c3', 'Sắp xếp lại từ đây…')
  expect((await screen.findByRole('alert')).textContent).toContain('Còn thay đổi chưa ghi.')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('nút Thao tác ở Lịch sử, chuyển nhánh nhanh và đổi ngôn ngữ ở thanh bên đều dùng được không cần chuột phải', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa', [], { refs: [{ name: 'main', kind: 'head' }] })]
  render(<App />)
  // Chuyển nhánh nhanh ngay từ thanh bên.
  fireEvent.click(await button('Chuyển sang feat'))
  await waitFor(() => expect(called('checkout')[0].args).toEqual({ repo: 'C:/a', name: 'feat', remote: false }))
  // Ở Lịch sử, bấm nút Thao tác trong phần chi tiết bản ghi để mở menu mà không cần chuột phải.
  fireEvent.click(await screen.findByRole('tab', { name: 'Lịch sử' }))
  fireEvent.click(await button('Thao tác'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Đưa main về đây…' }))
  await screen.findByText(/xóa hết mọi thay đổi sau đó/)
  fireEvent.click(await button('Đóng'))
  // Đổi ngôn ngữ nhanh ở đáy thanh bên.
  fireEvent.click(await button('Ngôn ngữ'))
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'English' }))
  await button('Actions')
})

test('khung khác biệt hiện mẹo chọn từng dòng và nút bỏ chọn dòng đang chọn', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: LINES, cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  await screen.findByText(/Mẹo: bấm hoặc kéo trên cột số dòng/)
  drag('cũ một', 1)
  await screen.findByText('Đang chọn 1 dòng')
  fireEvent.click(await button('Bỏ chọn'))
  await waitFor(() => expect(screen.queryByText('Đang chọn 1 dòng')).toBeNull())
})

test('đổi nhanh giao diện Sáng / Tối ngay trên thanh trên cùng', async () => {
  render(<App />)
  fireEvent.click(await button('Giao diện'))
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Tối' }))
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.getItem('theme')).toBe('dark')
  fireEvent.click(await button('Giao diện'))
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Sáng' }))
  expect(document.documentElement.dataset.theme).toBe('light')
  expect(localStorage.getItem('theme')).toBe('light')
})

test('thanh công cụ Sourcetree có đủ nút Gộp, Thư mục, Cửa sổ lệnh và nút Ghi đặt con trỏ vào ô nhập', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  render(<App />)
  fireEvent.click(await button('Gộp'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'feat' }))
  await waitFor(() => expect(called('merge')[0].args).toEqual({ repo: 'C:/a', branch: 'feat' }))
  fireEvent.click(await button('Thư mục'))
  await waitFor(() => expect(called('open_folder')[0].args).toEqual({ repo: 'C:/a' }))
  fireEvent.click(await button('Cửa sổ lệnh'))
  await waitFor(() => expect(called('open_terminal')[0].args).toEqual({ repo: 'C:/a' }))
  fireEvent.click(await button('Ghi'))
  expect(document.activeElement).toBe(screen.getByLabelText('Nội dung bản ghi'))
})

const TRAP = ['core.fsmonitor = calc.exe', '.git/hooks/pre-commit (0123456789ab)']
/** Phần Rust từ chối mọi lệnh đụng tới kho `repo` cho tới khi người dùng tin danh sách `shown`. */
const untrusted = (repo: string, shown: string[]) => {
  let trusted = false
  for (const cmd of ['status', 'log', 'branches', 'tags', 'stashes', 'account', 'missing_account', 'push']) {
    const real = handlers[cmd]
    handlers[cmd] = args => { if (!trusted && args.repo === repo) throw 'UNTRUSTED'; return real?.(args) ?? null }
  }
  handlers.risks = args => trusted || args.repo !== repo ? [] : shown
  handlers.trust_repo = args => { trusted = JSON.stringify(args.shown) === JSON.stringify(shown); return null }
}

test('kho có cài đặt chạy chương trình: liệt kê ra và chưa mở kho', async () => {
  untrusted('C:/a', TRAP)
  render(<App />)
  await screen.findByText(TRAP[0])
  screen.getByText(TRAP[1])
  fireEvent.keyDown(window, { key: 'F5' })
  fireEvent.focus(window)
  await new Promise(r => setTimeout(r, 50))
  screen.getByText(TRAP[0])
  expect(screen.queryByRole('button', { name: 'Gửi lên GitHub' })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('tin kho thì mở ra, và chỉ tin đúng những gì đã hiện', async () => {
  untrusted('C:/a', TRAP)
  render(<App />)
  fireEvent.click(await button('Tôi tin kho này'))
  await button('Gửi lên GitHub')
  expect(called('trust_repo').map(c => c.args)).toEqual([{ repo: 'C:/a', shown: TRAP }])
  expect(screen.queryByText(TRAP[0])).toBeNull()
})

test('không tin kho thì gỡ khỏi danh sách, chuyển sang kho khác', async () => {
  untrusted('C:/a', TRAP)
  handlers.remove_repo = () => ({ repos: ['C:/b'], last: null })
  render(<App />)
  fireEvent.click(await button('Gỡ khỏi danh sách'))
  await button('Gửi lên GitHub')
  expect(called('remove_repo')[0].args).toEqual({ path: 'C:/a' })
  expect(screen.queryByText(TRAP[0])).toBeNull()
})

test('kho đang mở mà cài đặt đổi: che kho lại và hỏi ngay ở lần làm mới kế tiếp', async () => {
  render(<App />)
  await button('Gửi lên GitHub')
  expect(called('risks')).toEqual([])
  untrusted('C:/a', TRAP)
  fireEvent.focus(window)
  await screen.findByText(TRAP[0])
  expect(screen.queryByRole('button', { name: 'Gửi lên GitHub' })).toBeNull()
  fireEvent.click(await button('Tôi tin kho này'))
  await button('Gửi lên GitHub')
})

test('cài đặt đổi rồi mới bấm gửi lên: không gửi, nói rõ lý do và hỏi', async () => {
  render(<App />)
  const push = await button('Gửi lên GitHub')
  untrusted('C:/a', TRAP)
  fireEvent.click(push)
  await screen.findByText(TRAP[0])
  expect((await screen.findByRole('alert')).textContent).toContain('Cài đặt của kho vừa thay đổi')
})

/** Bấm một mục trong menu của nút + trên thanh tab. */
const plus = async (item: string) => {
  fireEvent.click(await button('Thêm kho có sẵn…'))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}
const picked = () => calls.filter(c => c.cmd === 'plugin:dialog|open')

test('thêm tab khi chưa có tài khoản: phải đăng nhập trước, xong thì đi tiếp tới chọn thư mục', async () => {
  const add = noneYet()
  handlers.login = () => { add('moi'); return ['moi'] }
  handlers['plugin:dialog|open'] = () => 'C:/c'
  render(<App />)
  await plus('Thêm kho có sẵn…')
  await screen.findByText('Đăng nhập trước khi thêm kho')
  expect(picked()).toEqual([])
  fireEvent.click(await button('Đăng nhập GitHub…'))
  await waitFor(() => expect(called('open_repo').map(c => c.args)).toEqual([{ path: 'C:/c' }]))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('đóng hộp đăng nhập thì không thêm được tab, kể cả bằng cách sao chép về', async () => {
  noneYet()
  render(<App />)
  for (const item of ['Thêm kho có sẵn…', 'Sao chép kho về máy…']) {
    await plus(item)
    const box = within(await screen.findByRole('dialog', { name: 'Đăng nhập trước khi thêm kho' }))
    fireEvent.click(box.getByRole('button', { name: 'Đóng' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  expect(picked()).toEqual([])
  expect(called('open_repo')).toEqual([])
})

test('màn hình mở app lần đầu cũng phải đăng nhập trước', async () => {
  noneYet()
  handlers.repos = () => ({ repos: [], last: null })
  render(<App />)
  fireEvent.click(await screen.findByText('Thêm kho có sẵn…'))
  await screen.findByRole('dialog', { name: 'Đăng nhập trước khi thêm kho' })
  expect(picked()).toEqual([])
})

test('đã có tài khoản thì thêm tab không bị hỏi', async () => {
  handlers['plugin:dialog|open'] = () => 'C:/c'
  render(<App />)
  await plus('Thêm kho có sẵn…')
  await waitFor(() => expect(called('open_repo').length).toBe(1))
  await plus('Sao chép kho về máy…')
  await screen.findByRole('dialog', { name: 'Sao chép kho về máy' })
})

test('đăng nhập GitLab cũng đủ để thêm tab', async () => {
  noneYet()
  handlers.login_gitlab = () => null
  handlers['plugin:dialog|open'] = () => 'C:/c'
  render(<App />)
  await plus('Thêm kho có sẵn…')
  fireEvent.click(await button('Đăng nhập GitLab…'))
  await waitFor(() => expect(called('open_repo').length).toBe(1))
  expect(called('login')).toEqual([])
})

test('đăng nhập GitLab hỏng thì báo lỗi và vẫn chặn', async () => {
  noneYet()
  handlers.login_gitlab = () => { throw 'LOGIN_FAILED\tuser cancelled' }
  render(<App />)
  await plus('Thêm kho có sẵn…')
  fireEvent.click(await button('Đăng nhập GitLab…'))
  expect((await screen.findByRole('alert')).textContent).toContain('Chưa đăng nhập được GitLab')
  expect(picked()).toEqual([])
})

test('kho GitLab: gửi lên thì đòi tài khoản GitLab, đăng nhập xong gửi tiếp', async () => {
  let signedIn = false
  handlers.account = () => ({ needed: true, username: signedIn ? 'GitLab' : null, github: false, gitlab: true })
  handlers.missing_account = () => signedIn ? null : 'gitlab'
  handlers.login_gitlab = () => { signedIn = true; return null }
  render(<App />)
  fireEvent.click(await button('Gửi lên máy chủ'))
  const box = within(await screen.findByRole('dialog', { name: 'Kho này cần tài khoản GitLab' }))
  expect(box.queryByRole('button', { name: 'Đăng nhập GitHub…' })).toBeNull()
  expect(called('push')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Đăng nhập GitLab…' }))
  await waitFor(() => expect(called('push').length).toBe(1))
  await button('GitLab')
})

test('kho GitHub không chọn được tài khoản GitLab nhưng vẫn gỡ được', async () => {
  handlers.list_accounts = () => [{ name: 'toi', signedIn: true }, { name: 'gitlab.com', signedIn: true }]
  render(<App />)
  fireEvent.click(await button('toi'))
  await button('Gỡ GitLab khỏi danh sách')
  expect(screen.getAllByRole('radio').length).toBe(1)
  fireEvent.click(await button('Gỡ GitLab khỏi danh sách'))
  await waitFor(() => expect(called('remove_account')[0].args).toEqual({ name: 'gitlab.com' }))
})
