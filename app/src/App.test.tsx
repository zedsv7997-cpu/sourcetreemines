import { emit } from '@tauri-apps/api/event'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from './App'
import { WHEN, bar, branch, button, called, calls, commit, dialog, file, fill, handlers, menu, page, settings, status, through } from './App.test.helpers'

test('đổi repo nhanh không hiện dữ liệu cũ', async () => {
  let release = () => {}
  handlers.status = ({ repo }) => repo === 'C:/a'
    ? new Promise(r => { release = () => r(status({ files: [file('của-a.txt')] })) })
    : status({ files: [file('của-b.txt')] })
  render(<App />)
  fireEvent.click(await button('b'))
  await screen.findAllByText('của-b.txt')
  release()
  await new Promise(r => setTimeout(r, 50))
  expect(screen.queryByText('của-a.txt')).toBeNull()
})

test('commit lỗi giữ nội dung, commit được thì xóa', async () => {
  handlers.status = () => status({ files: [file('x.txt', { index: 'M', worktree: ' ' })] })
  handlers.commit = () => { throw 'lint hỏng' }
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Commit message')
  fireEvent.change(box, { target: { value: 'sửa x' } })
  fireEvent.click(await button('Commit to main'))
  await screen.findByText('lint hỏng')
  screen.getByText('Could not commit to main')
  expect(box.value).toBe('sửa x')
  handlers.commit = () => null
  await waitFor(async () => expect((await button('Commit to main')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Commit to main'))
  await waitFor(() => expect(box.value).toBe(''))
  expect(called('commit')[1].args).toEqual({ repo: 'C:/a', message: 'sửa x', amend: false })
  expect(screen.queryByText('lint hỏng')).toBeNull()
})

test('push khi chưa có tài khoản mở hộp chọn, chọn xong mới push', async () => {
  handlers.account = () => ({ needed: true, username: null })
  handlers.missing_account = () => called('set_account').length ? null : 'github'
  render(<App />)
  await through('Push')
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Use this account'))
  await waitFor(() => expect(called('push_to').length).toBe(1))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'khac' })
  expect(called('push_to')[0].args).toEqual({ repo: 'C:/a', remote: 'origin', branches: [{ local: 'main', to: 'main', track: true }], tags: false })
  expect(calls.findIndex(c => c.cmd === 'set_account')).toBeLessThan(calls.findIndex(c => c.cmd === 'push_to'))
})

test('chọn nhầm tài khoản: báo lỗi trong hộp, không push', async () => {
  handlers.account = () => ({ needed: true, username: null })
  handlers.missing_account = () => 'github'
  handlers.set_account = () => { throw 'remote: Repository not found.' }
  render(<App />)
  await through('Push')
  expect((await button('Use this account')).disabled).toBe(true)
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Use this account'))
  const alert = await within(screen.getByRole('dialog')).findByRole('alert')
  expect(alert.textContent).toContain('khac cannot access this repo')
  expect(alert.textContent).toContain('remote: Repository not found.')
  expect(called('push_to')).toEqual([])
})

/** App chưa có tài khoản nào, còn Windows đang giữ sẵn `windows`. Thêm và gỡ có tác dụng thật như phần Rust. */
const noneYet = (...windows: string[]) => {
  let added: string[] = []
  const add = (name: string) => { added = [...added, name]; return null }
  handlers.account = () => ({ needed: true, username: null })
  let used = false
  handlers.missing_account = () => used ? null : 'github'
  handlers.any_signed_in = () => added.length > 0
  handlers.set_account = () => { used = true; return null }
  const nicknames: Record<string, string> = {}
  handlers.list_accounts = () => added.map(name => ({ name, signedIn: true, nickname: nicknames[name] ?? null }))
  handlers.set_nickname = ({ name, nickname }) => { nicknames[name] = nickname; return null }
  handlers.windows_accounts = () => windows
  handlers.add_account = ({ name }) => add(name)
  handlers.remove_account = ({ name }) => { added = added.filter(n => n !== name); return null }
  return add
}

test('mới cài thì chưa có tài khoản nào, không tự lấy tài khoản của Windows', async () => {
  noneYet('cua-windows')
  render(<App />)
  fireEvent.click(await button('Choose account'))
  await screen.findByText(/No accounts yet/)
  expect(screen.queryByText('cua-windows')).toBeNull()
  expect(called('windows_accounts')).toEqual([])
  expect(called('add_account')).toEqual([])
})

/** Điền hộp đặt nickname của tài khoản đó. */
const nickname = async (account: string, name: string) => {
  const box = await dialog(`Choose a nickname for ${account}`)
  fireEvent.change(box.getByLabelText('Nickname'), { target: { value: name } })
  fireEvent.click(box.getByRole('button', { name: 'Save nickname' }))
}

test('đăng nhập tài khoản mới xong thì phải đặt nickname, chọn sẵn nó, rồi gửi lên tiếp', async () => {
  const add = noneYet()
  handlers.login = () => { add('moi'); return ['moi'] }
  render(<App />)
  await through('Push')
  fireEvent.click(await button('Sign in to GitHub…'))
  await nickname('moi', ' cáo nhỏ ')
  await waitFor(() => expect(called('set_nickname').map(c => c.args)).toEqual([{ name: 'moi', nickname: 'cáo nhỏ' }]))
  await waitFor(async () => expect((await button('Use this account')).disabled).toBe(false))
  fireEvent.click(await button('Use this account'))
  await waitFor(() => expect(called('push_to').length).toBe(1))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'moi' })
})

test('đăng nhập trúng tài khoản Windows đã có thì mời chọn nó, không tự thêm', async () => {
  noneYet('co-san')
  handlers.login = () => []
  render(<App />)
  fireEvent.click(await button('Choose account'))
  fireEvent.click(await button('Sign in to GitHub…'))
  await button('Add co-san')
  expect(called('add_account')).toEqual([])
})

test('chỉ thêm tài khoản của Windows khi bấm thêm', async () => {
  noneYet('mot', 'hai')
  render(<App />)
  fireEvent.click(await button('Choose account'))
  fireEvent.click(await button('Take from Windows…'))
  fireEvent.click(await button('Add hai'))
  await nickname('hai', 'sóc')
  await screen.findByRole('radio', { name: 'hai' })
  expect(called('add_account').map(c => c.args)).toEqual([{ name: 'hai' }])
  await button('Add mot')
  expect(screen.queryByRole('button', { name: 'Add hai' })).toBeNull()
})

test('không đặt nickname thì tài khoản có trong danh sách nhưng chưa chọn được', async () => {
  const add = noneYet()
  handlers.login = () => { add('moi'); return ['moi'] }
  render(<App />)
  fireEvent.click(await button('Choose account'))
  fireEvent.click(await button('Sign in to GitHub…'))
  const box = await dialog('Choose a nickname for moi')
  expect(box.getByRole<HTMLButtonElement>('button', { name: 'Save nickname' }).disabled).toBe(true)
  fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
  await screen.findByText('no nickname yet')
  expect(screen.getByRole('radio', { name: /moi/ }).getAttribute('aria-disabled')).toBe('true')
  expect((await button('Use this account')).disabled).toBe(true)
  fireEvent.click(await button('Set nickname for moi'))
  await nickname('moi', 'cáo')
  await waitFor(async () => expect((await button('Use this account')).disabled).toBe(false))
  expect(called('set_account')).toEqual([])
})

test('nickname không được nhận: báo ngay trong hộp, không mất chữ đã gõ', async () => {
  noneYet('mot')
  handlers.set_nickname = () => { throw 'BAD_NICKNAME' }
  render(<App />)
  fireEvent.click(await button('Choose account'))
  fireEvent.click(await button('Take from Windows…'))
  fireEvent.click(await button('Add mot'))
  await nickname('mot', 'toi@gmail.com')
  const box = await dialog('Choose a nickname for mot')
  expect((await box.findByRole('alert')).textContent).toContain('not an email address')
  expect(box.getByLabelText<HTMLInputElement>('Nickname').value).toBe('toi@gmail.com')
})

test('commit khi tài khoản cũ chưa có nickname: hỏi, đặt xong thì commit và gửi lên luôn', async () => {
  handlers.status = () => status({ upstream: 'origin/main', files: [file('x.txt', { index: 'M', worktree: ' ' })] })
  handlers.commit = () => { if (!called('set_nickname').length) throw 'NO_NICKNAME\ttoi'; return null }
  render(<App />)
  const text = await screen.findByLabelText<HTMLTextAreaElement>('Commit message')
  fireEvent.change(text, { target: { value: 'sửa x' } })
  fireEvent.click(await screen.findByText(/Push changes immediately/))
  fireEvent.click(await button('Commit to main'))
  await dialog('Choose a nickname for toi')
  expect(text.value).toBe('sửa x')
  await nickname('toi', 'cáo')
  await waitFor(() => expect(called('push').length).toBe(1))
  expect(called('commit').length).toBe(2)
  expect(text.value).toBe('')
})

test('commit ở kho GitHub chưa chọn tài khoản: chọn xong mới commit', async () => {
  handlers.account = () => ({ needed: true, username: null })
  handlers.status = () => status({ files: [file('x.txt', { index: 'M', worktree: ' ' })] })
  handlers.commit = () => { if (!called('set_account').length) throw 'NO_ACCOUNT'; return null }
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Commit message'), { target: { value: 'sửa x' } })
  fireEvent.click(await button('Commit to main'))
  fireEvent.click(await screen.findByText('khac'))
  fireEvent.click(await button('Use this account'))
  await waitFor(() => expect(called('commit').length).toBe(2))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'khac' })
})

test('push khi commit còn mang email thật: chưa gửi gì, đổi email của mình rồi mới gửi', async () => {
  const found = { refs: ['refs/heads/main'], emails: [
    { name: 'Bạn Tôi', email: 'ban@example.com', count: 1, mine: false }, { name: 'Tôi', email: 'toi@gmail.com', count: 3, mine: true },
  ] }
  handlers.push_to = () => { if (!called('hide_emails').length) throw `EXPOSED\t${JSON.stringify(found)}`; return null }
  render(<App />)
  await through('Push')
  const box = await dialog('These commits show an email address')
  const boxes = box.getAllByRole('checkbox')
  expect(boxes.map(b => b.getAttribute('aria-checked'))).toEqual(['false', 'true'])
  box.getByText('Tôi <toi@gmail.com>')
  box.getByText('3 commits')
  expect(called('hide_emails')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Replace and push' }))
  await waitFor(() => expect(called('push_to').length).toBe(2))
  expect(called('hide_emails').map(c => c.args)).toEqual([{ repo: 'C:/a', refs: ['refs/heads/main'], hide: ['toi@gmail.com'], keep: ['ban@example.com'] }])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('đóng hộp hỏi email thì không đổi và không gửi gì', async () => {
  handlers.push_to = () => { throw `EXPOSED\t${JSON.stringify({ refs: [], emails: [{ name: 'Tôi', email: 'toi@gmail.com', count: 1, mine: true }] })}` }
  render(<App />)
  await through('Push')
  const box = await dialog('These commits show an email address')
  fireEvent.click(box.getByRole('checkbox'))
  box.getByRole('button', { name: 'Push as it is' })
  fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect([called('push_to').length, called('hide_emails').length]).toEqual([1, 0])
})

test('gỡ tài khoản khỏi danh sách', async () => {
  noneYet()('mot')
  render(<App />)
  fireEvent.click(await button('Choose account'))
  fireEvent.click(await button('Remove mot from the list'))
  await screen.findByText(/No accounts yet/)
  expect(called('remove_account')[0].args).toEqual({ name: 'mot' })
})

test('gửi lên khi tài khoản hết đăng nhập: không gọi Git, đăng nhập lại xong thì gửi tiếp', async () => {
  let signedIn = false
  handlers.missing_account = () => signedIn ? null : 'github'
  handlers.list_accounts = () => [{ name: 'toi', signedIn, nickname: 'cáo' }]
  handlers.login = () => { signedIn = true; return ['toi'] }
  render(<App />)
  await through('Push')
  await screen.findByText('toi is no longer signed in on this computer. Sign in again or choose another account.')
  expect(called('push_to')).toEqual([])
  expect((await button('Use this account')).disabled).toBe(true)
  fireEvent.click(await button('Sign in to GitHub…'))
  await waitFor(async () => expect((await button('Use this account')).disabled).toBe(false))
  fireEvent.click(await button('Use this account'))
  await waitFor(() => expect(called('push_to').length).toBe(1))
})

test('tài khoản còn đăng nhập thì gửi lên luôn, bao nhiêu lần cũng không hỏi', async () => {
  render(<App />)
  for (const times of [1, 2, 3]) {
    await waitFor(async () => expect((await button('Push')).matches(':disabled')).toBe(false))
    await through('Push')
    await waitFor(() => expect(called('push_to').length).toBe(times))
  }
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(called('missing_account').length).toBe(3)
})

test('lỗi do sai tài khoản có nút đổi tài khoản', async () => {
  handlers.push_to = () => { throw 'error: 403' }
  render(<App />)
  await through('Push')
  fireEvent.click(await button('Switch account'))
  await screen.findByText('khac')
})

test('bỏ thay đổi phải xác nhận, nút an toàn được chọn sẵn', async () => {
  handlers.status = () => status({ files: [file('sửa.txt'), file('mới.txt', { worktree: '?', untracked: true })] })
  render(<App />)
  await bar('Actions', 'Discard…')
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('mới.txt (the file is deleted)')
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Cancel'))
  fireEvent.click(box.getByText('Cancel'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(called('discard')).toEqual([])
  await bar('Actions', 'Discard…')
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Discard'))
  await waitFor(() => expect(called('discard')[0].args.paths).toEqual(['sửa.txt', 'mới.txt']))
})

const TWO = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-một\n+MỘT\n@@ -9 +9 @@\n-chín\n+CHÍN\n'

test('stage và bỏ đúng đoạn được bấm', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: TWO, cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  fireEvent.click((await screen.findAllByText('Stage hunk'))[1])
  await waitFor(() => expect(called('hunk')[0].args).toEqual({ repo: 'C:/a', path: 'x', id: 'h2', lines: null, op: 'stage' }))
  await waitFor(() => expect(screen.getAllByText('Discard hunk…')[0].matches(':disabled')).toBe(false))
  fireEvent.click(screen.getAllByText('Discard hunk…')[0])
  const box = within(await screen.findByRole('alertdialog'))
  expect(called('hunk').length).toBe(1)
  box.getByText('x, Hunk 1 : Lines 1-1')
  fireEvent.click(box.getByText('Discard'))
  await waitFor(() => expect(called('hunk')[1].args).toMatchObject({ id: 'h1', op: 'discard' }))
})

test('đoạn không có mã thì không có nút', async () => {
  handlers.status = () => status({ files: [file('x', { worktree: '?', untracked: true })] })
  handlers.diff_file = () => ({ text: TWO, cut: false, hunks: [] })
  render(<App />)
  await screen.findByText('MỘT')
  expect(screen.queryByText('Stage hunk')).toBeNull()
})

test('amend commit đã push có cảnh báo', async () => {
  handlers.last_commit = () => ({ message: 'cũ', pushed: true })
  render(<App />)
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Amend latest commit' }))
  await screen.findByText('This commit is already pushed. After amending it you will have to force push.')
  expect(screen.getByLabelText<HTMLTextAreaElement>('Commit message').value).toBe('cũ')
})

test('commit cuối đã khác, hoặc đang merge dở, thì thôi amend; chỉ giữ nội dung tự gõ', async () => {
  const files = [file('x.txt', { index: 'M', worktree: ' ' })]
  const amend = () => screen.findByRole('checkbox', { name: 'Amend latest commit' })
  const box = () => screen.findByLabelText<HTMLTextAreaElement>('Commit message')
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
    fireEvent.click(await button(/^Commit to/))
    await waitFor(() => expect(called('commit').at(-1)?.args).toEqual({ repo: 'C:/a', message: left || 'cuối ở b', amend: false }))
    cleanup()
    calls.length = 0
  }
})

test('đang merge dở: điền sẵn nội dung, còn xung đột thì chưa commit được', async () => {
  handlers.status = () => status({ state: 'merge', mergeMsg: "Merge branch 'b'", files: [file('x.txt', { conflict: true })] })
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Commit message')
  expect(box.value).toBe("Merge branch 'b'")
  expect((await button('Commit to main')).disabled).toBe(true)
  fireEvent.click(await button('Abort merge…'))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Abort merge'))
  await waitFor(() => expect(called('resume')[0].args).toEqual({ repo: 'C:/a', step: 'abort' }))
})

test('đang rebase dở: không có ô commit, hết xung đột mới tiếp tục được', async () => {
  let conflict = true
  handlers.status = () => status({ branch: null, state: 'rebase', rebasing: 'feat', step: [1, 3], files: [file('x.txt', conflict ? { conflict } : { index: 'M', worktree: ' ' })] })
  render(<App />)
  await screen.findByText(/Rebasing feat \(step 1 of 3\)/)
  expect(screen.queryByLabelText('Commit message')).toBeNull()
  expect((await button('Continue')).disabled).toBe(true)
  conflict = false
  fireEvent.click((await screen.findAllByText('Mark resolved'))[0])
  await waitFor(async () => expect((await button('Continue')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Continue'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('continue'))
})

test('git am đang dở: gọi đúng là patch, và có đủ cách đi tiếp', async () => {
  handlers.status = () => status({ state: 'am', files: [file('x.txt', { conflict: true })] })
  render(<App />)
  await screen.findByText(/Patch in progress\./)
  expect(screen.queryByLabelText('Commit message')).toBeNull()
  fireEvent.click(await button('Abort patch…'))
  const box = within(await screen.findByRole('alertdialog', { name: 'Abort the patch?' }))
  fireEvent.click(box.getByRole('button', { name: 'Abort patch' }))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('abort'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  fireEvent.contextMenu(screen.getByRole('option', { name: /x\.txt/ }))
  for (const name of ['Resolve Conflicts', "Resolve Using 'Theirs'"]) fireEvent.click(await screen.findByRole('menuitem', { name }))
  await screen.findByText(/'Theirs' is the patch being applied/)
})

test('merge gặp xung đột thì về phần Thay đổi, không hiện lỗi đỏ', async () => {
  let state: string | null = null
  handlers.status = () => status(state ? { state, files: [file('x.txt', { conflict: true })] } : {})
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  handlers.merge = () => { state = 'merge'; throw 'CONFLICT (content): Merge conflict in x.txt' }
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('feat', 'Merge into main')
  await screen.findByText(/1 conflicted file left/)
  expect(screen.queryByRole('alert')).toBeNull()
})

test('cherry-pick commit đã có sẵn thì chỉ cách bỏ qua, không hiện lỗi của Git', async () => {
  let state: string | null = null
  handlers.status = () => status({ state })
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  handlers.cherry_pick = () => { state = 'cherry-pick'; throw 'The previous cherry-pick is now empty' }
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('tiêu đề bbbb', 'Cherry-pick onto main')
  await screen.findByText(/has nothing left to add/)
  expect(screen.queryByRole('alert')).toBeNull()
  await waitFor(async () => expect((await button('Skip this commit')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Skip this commit'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('skip'))
})

test('cherry-pick commit đã có sẵn khi còn file chưa theo dõi: vẫn chỉ cách bỏ qua, không dọa mất file đó', async () => {
  let state: string | null = null
  handlers.status = () => status({ state, files: [file('ghi chú.txt', { worktree: '?', untracked: true })] })
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  handlers.cherry_pick = () => { state = 'cherry-pick'; throw 'The previous cherry-pick is now empty' }
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('tiêu đề bbbb', 'Cherry-pick onto main')
  await screen.findByText(/has nothing left to add/)
  expect(screen.queryByRole('alert')).toBeNull()
  expect((await button('Continue')).disabled).toBe(true)
  await waitFor(async () => expect((await button('Abort cherry-pick…')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Abort cherry-pick…'))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.queryByText('ghi chú.txt')).toBeNull()
  fireEvent.click(box.getByText('Cancel'))
  fireEvent.click(await button('Skip this commit'))
  await waitFor(() => expect(called('resume')[0].args.step).toBe('skip'))
})

test('đang dở mà không có file nào: việc khác hỏng vẫn phải báo lỗi', async () => {
  handlers.status = () => status({ branch: null, state: 'rebase', rebasing: 'feat', step: [1, 2] })
  handlers.fetch = () => { throw 'lint hỏng' }
  render(<App />)
  fireEvent.click(await button('Fetch'))
  fireEvent.click(await button('OK'))
  expect((await screen.findByRole('alert')).textContent).toContain('lint hỏng')
})

test('merge dừng vì hook thì vẫn phải thấy câu báo của hook', async () => {
  let state: string | null = null
  handlers.status = () => status(state ? { state, files: [file('x.txt', { index: 'M', worktree: ' ' })] } : {})
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.merge = () => { state = 'merge'; throw 'lint hỏng' }
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('feat', 'Merge into main')
  await screen.findByText('lint hỏng')
  await screen.findByText(/Merge in progress/)
})

test('xóa nhánh báo số commit sẽ mất', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb'), branch('origin/feat', 'bbbb', { remote: true })]
  handlers.only_on = () => 2
  render(<App />)
  await menu('feat', 'Delete branch…')
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('2 commits exist only on this branch and will be lost.')
  fireEvent.click(box.getByText('Delete branch'))
  await waitFor(() => expect(called('delete_branch')[0].args).toEqual({ repo: 'C:/a', name: 'feat' }))
  await menu('origin/feat', 'Delete branch on the remote…')
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Delete branch'))
  await waitFor(() => expect(called('delete_remote_branch')[0].args.name).toBe('origin/feat'))
})

test('force push liệt kê đúng commit bị thay', async () => {
  handlers.status = () => status({ oid: 'n2', upstream: 'origin/main', ahead: 1, behind: 2 })
  handlers.branches = () => [branch('main', 'n2', { current: true }), branch('origin/main', 'o2', { remote: true })]
  // Lịch sử đang hiện không có hai bản ghi kia, ví dụ vì đang lọc: vẫn phải báo chúng sẽ bị thay.
  handlers.log = () => [commit('n2', ['r']), commit('r')]
  handlers.replaced = () => ['origin/main', [commit('o2', ['o1']), commit('o1', ['r'])]]
  render(<App />)
  await bar('Repository', 'Force push…')
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['o2 tiêu đề o2', 'o1 tiêu đề o1'])
  box.getByText(/^The 2 commits below on origin\/main will be replaced/)
  fireEvent.click(box.getByText('Force push'))
  await waitFor(() => expect(called('push')[0].args).toEqual({ repo: 'C:/a', force: true }))
})

test('nhánh chưa gắn upstream nhưng đã có trên remote vẫn force push được', async () => {
  handlers.status = () => status({ branch: 'feat', oid: 'n1' })
  handlers.branches = () => [branch('feat', 'n1', { current: true }), branch('origin/feat', 'o1', { remote: true }), branch('origin/main', 'r', { remote: true })]
  handlers.replaced = () => ['origin/feat', [commit('o1', ['r'])]]
  render(<App />)
  await bar('Repository', 'Force push…')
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
  handlers.stashes = () => [{ index: 0, id: 's0', date: WHEN, message: 'cất tạm' }]
  handlers.stash_files = () => [{ status: 'M', path: 'a.txt', orig: null, id: 's0' }, { status: '?', path: 'mới.txt', orig: null, id: 'u0' }]
  render(<App />)
  fireEvent.click(await screen.findByText('cất tạm'))
  fireEvent.click(await screen.findByText('mới.txt'))
  await waitFor(() => expect(called('diff_commit').at(-1)!.args).toEqual({ repo: 'C:/a', file: { status: '?', path: 'mới.txt', orig: null, id: 'u0' } }))
  fireEvent.click(await button('Pop'))
  await waitFor(() => expect(called('stash_op')[0].args).toEqual({ repo: 'C:/a', index: 0, id: 's0', op: 'pop' }))
})

test('commit trên nhánh khác thì cherry-pick, trên nhánh này thì revert', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('tiêu đề bbbb', 'Cherry-pick onto main')
  await waitFor(() => expect(called('cherry_pick')[0].args.id).toBe('bbbb'))
  fireEvent.contextMenu(await screen.findByText('tiêu đề aaaa', { selector: 'span' }))
  await screen.findByRole('menuitem', { name: 'Revert this commit' })
  expect(screen.queryByText('Cherry-pick onto main')).toBeNull()
})

test('tạo tag rồi push luôn nếu được chọn', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await menu('origin/main', 'Create tag here…')
  fireEvent.change(await screen.findByLabelText('Tag name'), { target: { value: 'v1' } })
  fireEvent.click(screen.getByText('Push this tag to the remote too'))
  fireEvent.click(await button('Create tag'))
  await waitFor(() => expect(called('push_tag')[0].args).toEqual({ repo: 'C:/a', name: 'v1' }))
  expect(called('create_tag')[0].args).toEqual({ repo: 'C:/a', name: 'v1', id: 'aaaa', message: '' })
  await screen.findByText('Pushed tag v1')
})

test('nút lấy và gửi nói rõ là GitHub, repo ở nơi khác thì ghi máy chủ', async () => {
  handlers.account = ({ repo }) => ({ needed: false, username: null, github: repo === 'C:/a' })
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await through('Pull')
  await screen.findByText('Pulled')
  await through('Push')
  await screen.findByText('Pushed main')
  screen.getByText('Remotes')
  fireEvent.click(await button('b'))
  await button('Pull')
  await button('Push')
  screen.getByText('Remotes')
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
  await screen.findByText('Git was not found on this computer')
  await button('Close')
})

test('cả app chỉ có tiếng Anh', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt', { index: 'M', worktree: ' ' })] })
  handlers.diff_file = () => ({ text: TWO.replace(/[^\x20-\x7e\n]/g, '?'), cut: true, hunks: ['h1', 'h2'] })
  render(<App />)
  await button('Commit to main')
  await screen.findAllByText('Unstage hunk')
  expect(document.body.innerHTML).not.toMatch(/[À-ỹ]/)
})

test('không ở nhánh nào: bản cất tạm không lộ chữ (no branch) của Git', async () => {
  handlers.status = () => status({ branch: null, oid: 'aaaa1111bbbb' })
  handlers.log = () => [commit('aaaa1111bbbb', [], { refs: [{ name: 'HEAD', kind: 'head' }] })]
  handlers.stashes = () => [{ index: 0, id: 's0', date: WHEN, message: 'WIP on (no branch): aaaa111 tiêu đề' }]
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await screen.findAllByText('HEAD')
  screen.getByText('Unnamed')
  fireEvent.click(await button('Branch'))
  await screen.findByText(/^Starts at aaaa111\./)
  expect(document.body.innerHTML).not.toMatch(/no branch/)
})

test('hộp chọn thư mục của Windows có tiêu đề', async () => {
  render(<App />)
  await bar('File', 'Add existing repo…')
  await waitFor(() => expect(picked().length).toBe(1))
  for (const item of ['Clone repo…', 'Create repo…']) {
    await bar('File', item)
    for (const b of await screen.findAllByRole('button', { name: 'Browse…' })) fireEvent.click(b)
  }
  await page('Add')
  fireEvent.click(await button('Browse…'))
  await waitFor(() => expect(picked().map(c => c.args.options.title)).toEqual([
    'Choose a repo folder', 'Choose the folder of the repo to clone', 'Put it in folder', 'Choose a folder for the new repo', 'Choose a repo folder',
  ]))
})

test('kho đã mất thư mục vẫn mở tới được để gỡ khỏi danh sách', async () => {
  const gone = ({ path, repo }: Record<string, string>) => {
    if ((path ?? repo) === 'C:/b') throw "fatal: cannot change to 'C:/b': No such file or directory"
    return path ?? status()
  }
  Object.assign(handlers, { open_repo: gone, status: gone, remove_repo: () => ({ repos: ['C:/a'], closed: [], last: null }) })
  render(<App />)
  fireEvent.click(await button('b'))
  await screen.findByText('Could not open b')
  expect((await screen.findByRole('alert')).textContent).toContain('That folder no longer exists')
  fireEvent.contextMenu(await button('b'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete b…' }))
  fireEvent.click(await button('Remove from the list'))
  await button('a')
  expect(called('remove_repo')[0].args).toEqual({ path: 'C:/b' })
})

const tab = (name: string) => screen.queryByRole('button', { name })
const addMenu = async () => fireEvent.click(await button('Repositories'))

test('đóng tab đang mở: chuyển sang tab khác, kho vẫn ở danh sách để mở lại', async () => {
  handlers.status = ({ repo }) => status({ files: [file(repo === 'C:/a' ? 'của-a.txt' : 'của-b.txt')] })
  render(<App />)
  await screen.findAllByText('của-a.txt')
  fireEvent.click(await button('Close tab a'))
  await screen.findAllByText('của-b.txt')
  expect(tab('a')).toBeNull()
  expect(called('close_repo').map(c => c.args)).toEqual([{ path: 'C:/a' }])
  // Ghi nhớ tab vừa chuyển sang, để lần sau mở app thì vẫn ở đó.
  expect(called('open_repo').map(c => c.args)).toEqual([{ path: 'C:/b' }])
  expect(called('remove_repo')).toEqual([])
  await addMenu()
  expect(screen.queryByRole('menuitem', { name: 'b' })).toBeNull()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'a' }))
  await screen.findAllByText('của-a.txt')
  expect(tab('a')).not.toBeNull()
})

test('đóng tab khác bằng nút X hoặc chuột giữa thì kho đang mở giữ nguyên', async () => {
  handlers.repos = () => ({ repos: ['C:/a', 'C:/b', 'C:/c'], closed: [], last: 'C:/a' })
  render(<App />)
  await button('Push')
  const before = called('status').length
  fireEvent.click(await button('Close tab b'))
  fireEvent(await button('c'), new MouseEvent('auxclick', { bubbles: true, button: 1 }))
  await waitFor(() => expect(tab('c')).toBeNull())
  expect(tab('b')).toBeNull()
  expect(called('close_repo').map(c => c.args.path)).toEqual(['C:/b', 'C:/c'])
  expect(called('status').length).toBe(before)
})

test('Ctrl+W đóng tab đang mở, nhưng không đóng khi có hộp thoại', async () => {
  render(<App />)
  fireEvent.click(await button('Branch'))
  await screen.findByRole('dialog')
  fireEvent.keyDown(window, { key: 'w', ctrlKey: true })
  expect(called('close_repo')).toEqual([])
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.keyDown(window, { key: 'w', ctrlKey: true })
  await waitFor(() => expect(tab('a')).toBeNull())
  expect(called('close_repo').map(c => c.args.path)).toEqual(['C:/a'])
})

test('đóng hết tab thì hiện danh sách kho để mở lại, không bảo thêm kho đầu tiên', async () => {
  handlers.repos = () => ({ repos: ['C:/a', 'C:/b'], closed: ['C:/b'], last: 'C:/a' })
  render(<App />)
  await button('Push')
  expect(tab('b')).toBeNull()
  fireEvent.click(await button('Close tab a'))
  await screen.findByRole('heading', { name: 'Local repositories' })
  expect(screen.queryByText('Add your first repo')).toBeNull()
  fireEvent.doubleClick(await screen.findByRole('option', { name: /C:.b/ }))
  await button('Push')
  expect(tab('b')).not.toBeNull()
  expect(tab('a')).toBeNull()
})

test('mở app khi mọi tab đã đóng thì không tự mở kho nào', async () => {
  handlers.repos = () => ({ repos: ['C:/a'], closed: ['C:/a'], last: null })
  render(<App />)
  await screen.findByRole('heading', { name: 'Local repositories' })
  expect(called('log')).toEqual([])
})

test('chuột phải vào tab khác để gỡ kho đó, kho đang mở giữ nguyên', async () => {
  handlers.remove_repo = () => ({ repos: ['C:/a'], closed: [], last: 'C:/a' })
  render(<App />)
  await button('Push')
  const before = called('status').length
  fireEvent.contextMenu(await button('b'))
  await screen.findByRole('menuitem', { name: 'Close tab b' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete b…' }))
  fireEvent.click(await button('Remove from the list'))
  await waitFor(() => expect(tab('b')).toBeNull())
  expect(called('remove_repo').map(c => c.args)).toEqual([{ path: 'C:/b' }])
  // Kho kia chỉ được xem một lần, để đếm tệp chưa ghi.
  expect(called('status').slice(before).map(c => c.args)).toEqual([{ repo: 'C:/b' }])
  expect(called('delete_repo')).toEqual([])
})

test('chuột phải vào kho ở Local: đủ các mục như Sourcetree, mục nào cũng làm với đúng kho đó', async () => {
  handlers.repos = () => ({ repos: ['C:/a', 'C:/b'], closed: ['C:/a', 'C:/b'], last: null })
  render(<App />)
  const items = async () => {
    fireEvent.contextMenu(await screen.findByRole('option', { name: /C:.b/ }))
    return within(await screen.findByRole('menu')).getAllByRole('menuitem')
  }
  expect((await items()).map(e => e.textContent)).toEqual(['Open', 'Show in Explorer', 'View Remote', 'Open in Terminal', 'Delete b…'])
  for (const [i, cmd] of [[1, 'open_folder'], [2, 'open_remote'], [3, 'open_terminal']] as const) {
    fireEvent.click((await items())[i])
    await waitFor(() => expect(called(cmd).map(c => c.args)).toEqual([{ repo: 'C:/b' }]))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  }
  fireEvent.click((await items())[0])
  await button('Push')
  expect(called('open_repo').map(c => c.args)).toEqual([{ path: 'C:/b' }])
})

test('xóa cả thư mục của kho đang mở: nói rõ xóa gì, xong thì sang kho khác', async () => {
  handlers.status = ({ repo }) => status({ files: repo === 'C:/a' ? [file('x'), file('y')] : [] })
  handlers.delete_repo = () => ({ repos: ['C:/b'], closed: [], last: null })
  render(<App />)
  await button('Push')
  fireEvent.contextMenu(await button('a'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete a…' }))
  const box = within(await screen.findByRole('alertdialog', { name: 'Remove a?' }))
  box.getByText('C:\\a')
  box.getByText(/to the Recycle Bin, including 2 files with changes you have not committed\.$/)
  expect(called('delete_repo')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Delete Repository on Disk' }))
  await screen.findByText('Deleted a')
  expect(called('delete_repo').map(c => c.args)).toEqual([{ path: 'C:/a' }])
  expect([tab('a'), called('remove_repo')]).toEqual([null, []])
  expect(called('status').at(-1)!.args.repo).toBe('C:/b')
})

test('không xóa được thư mục thì kho vẫn mở, vẫn được theo dõi và báo lý do', async () => {
  handlers.delete_repo = () => { throw 'NOT_DELETED\tC:/a' }
  // Như thật: tải lại mất một lúc, trong lúc đó màn hình đã vẽ lại.
  handlers.log = () => new Promise(r => setTimeout(() => r([]), 20))
  render(<App />)
  await waitFor(() => expect(called('watch').length).toBe(1))
  await bar('File', 'Delete a…')
  fireEvent.click(await button('Delete Repository on Disk'))
  expect((await screen.findByRole('alert')).textContent).toContain('C:/a is still there')
  await button('Push')
  await waitFor(() => expect(called('watch').length).toBe(2))
  expect(tab('a')).not.toBeNull()
})

test('chuột phải vào kho đã đóng ở danh sách để gỡ hẳn', async () => {
  handlers.repos = () => ({ repos: ['C:/a', 'C:/b'], closed: ['C:/b'], last: 'C:/a' })
  handlers.remove_repo = () => ({ repos: ['C:/a'], closed: [], last: 'C:/a' })
  render(<App />)
  await addMenu()
  fireEvent.contextMenu(await screen.findByRole('menuitem', { name: 'b' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete b…' }))
  fireEvent.click(await button('Remove from the list'))
  await waitFor(() => expect(called('remove_repo').map(c => c.args)).toEqual([{ path: 'C:/b' }]))
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  await addMenu()
  await screen.findByRole('menuitem', { name: 'Clone repo…' })
  expect(screen.queryByRole('menuitem', { name: 'b' })).toBeNull()
  expect(within(screen.getByRole('menu')).queryByRole('separator')).toBeNull()
  expect(tab('a')).not.toBeNull()
})

test('hết commit cũ thì không còn nút tải thêm', async () => {
  handlers.log = () => Array.from({ length: 500 }, (_, i) => commit(`id${i}`, i < 499 ? [`id${i + 1}`] : []))
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  fireEvent.click(await button('Load older commits'))
  await waitFor(() => expect(screen.queryByText('Load older commits')).toBeNull())
}, 20000)

const FEAT = { name: 'feat', id: 'bbbb', remote: false, current: false }

test('nút và cột trái đặt tên như Sourcetree', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), FEAT, branch('origin/main', 'aaaa', { remote: true })]
  handlers.tags = () => [{ name: 'v1', id: 'aaaa' }]
  handlers.stashes = () => [{ index: 0, id: 's0', date: WHEN, message: 'On main: x' }]
  render(<App />)
  const bar = within(await screen.findByRole('banner')), side = within(await screen.findByRole('navigation'))
  for (const name of ['Commit', 'Pull', 'Push', 'Fetch', 'Branch', 'Merge', 'Stash', 'Discard', 'Tag', 'Remote', 'Terminal', 'Explorer', 'Settings']) bar.getByRole('button', { name })
  expect(side.getAllByRole('tab').map(e => e.textContent)).toEqual(['File Status', 'History', 'Search'])
  for (const name of ['Branches', 'Remotes', 'Tags', 'Stashes']) side.getByText(name)
  screen.getByText('Staged files')
  screen.getByText('Unstaged files')
  expect(screen.getAllByText('(0 files)').length).toBe(2)
  screen.getByText('No changes')
})

test('nút có chữ thì không còn chú thích khi rê chuột', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt', { index: 'M', worktree: ' ' })] })
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), FEAT]
  handlers.diff_file = () => ({ text: TWO, cut: false, hunks: ['h1', 'h2'] })
  handlers.stashes = () => [{ index: 0, id: 's0', date: WHEN, message: 'On main: x' }]
  handlers.stash_files = () => []
  render(<App />)
  await screen.findAllByText('Unstage hunk')
  // Chỉ còn đường dẫn, tên đầy đủ khi bị cắt, và tên của nút chỉ có hình.
  const hints = () => [...document.querySelectorAll('button[title], label[title]')].filter(e => e.textContent).map(e => e.getAttribute('title'))
  expect(hints()).toEqual(['C:/a', 'C:/b', 'main', 'feat', expect.stringMatching(/^x\nStashed /)])
  fireEvent.click(await screen.findByText('x', { selector: 'span' }))
  await button('Apply')
  expect(hints()).toEqual(['C:/a', 'C:/b', 'main', 'feat', expect.stringMatching(/^x\nStashed /)])
})

test('bảng Hướng dẫn giải thích mọi nút trên thanh công cụ, đọc xong thì đóng được', async () => {
  render(<App />)
  await button('Push')
  await bar('Help', 'Guide')
  const guide = within(await screen.findByRole('dialog', { name: 'User guide' }))
  const rows = new Map(guide.getAllByRole('row').map(r => [r.querySelector('th')!.textContent, r.querySelector('td')?.textContent]))
  for (const name of ['Commit', 'Pull', 'Push', 'Fetch', 'Branch', 'Merge', 'Stash', 'Discard', 'Tag', 'Remote', 'Terminal', 'Explorer', 'Settings']) expect([name, rows.get(name)]).toEqual([name, expect.stringMatching(/\w/)])
  fireEvent.click(guide.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('chưa có kho nào vẫn mở được bảng Hướng dẫn', async () => {
  handlers.repos = () => ({ repos: [], closed: [], last: null })
  render(<App />)
  await screen.findByText('Add your first repo')
  await bar('Help', 'Guide')
  await screen.findByRole('dialog', { name: 'User guide' })
})

test('phần Thay đổi và Lịch sử, tài khoản, nhánh đang đứng ở đúng chỗ của chúng', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt')] })
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  render(<App />)
  const bar = within(await screen.findByRole('banner')), side = within(await screen.findByRole('navigation'))
  expect(side.getAllByRole('tab').map(e => [e.textContent, e.getAttribute('aria-selected')])).toEqual([['File Status', 'true'], ['History', 'false'], ['Search', 'false']])
  expect(side.getByRole('button', { name: 'main' }).closest('[aria-current]')!.getAttribute('aria-current')).toBe('location')
  expect(bar.queryByRole('tab')).toBeNull()
  fireEvent.click(side.getByRole('button', { name: 'toi' }))
  await screen.findByText('Which GitHub account does this repo use?')
})

test('vòng tròn của nhánh đang đứng theo màu nhánh, nút chính thì không', async () => {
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

test('mỗi tệp có biểu tượng cho biết là mới, sửa hay xóa', async () => {
  handlers.status = () => status({ files: [
    file('a', { index: 'A', worktree: ' ' }), file('r', { index: 'R', worktree: ' ', orig: 'cũ' }), file('m'), file('d', { worktree: 'D' }), file('u', { worktree: '?', untracked: true }),
    file('c', { index: 'U', worktree: 'U', conflict: true }),
  ] })
  render(<App />)
  const rows = await screen.findAllByRole('option')
  expect(rows.map(r => within(r).getByRole('img').getAttribute('aria-label')).sort()).toEqual(['Added', 'Conflict', 'Deleted', 'Modified', 'Renamed', 'Untracked'])
})

test('mỗi nhánh một nhãn, nhiều quá thì gom lại sau dấu …', async () => {
  const ref = (name: string, kind: string) => ({ name, kind })
  handlers.log = () => [
    commit('bbbb', ['aaaa'], { refs: [ref('main', 'head'), ref('v1', 'tag'), ref('origin/main', 'remote'), ref('feat', 'branch')] }),
    commit('aaaa', [], { refs: [ref('origin/feat', 'remote')] }),
  ]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  const labels = async (row: string) => [...(await screen.findByText(row, { selector: 'span' })).closest('[role=option]')!.querySelectorAll('[style*="--c"]')].map(e => [e.textContent, e.getAttribute('title')])
  expect(await labels('tiêu đề bbbb')).toEqual([['main', 'main'], ['v1', 'v1']])
  expect(screen.getByText('…').title).toBe('origin/main\nfeat')
  expect(await labels('tiêu đề aaaa')).toEqual([['origin/feat', 'origin/feat']])
})

test('F5 làm mới, chuột phải không ra menu của trình duyệt', async () => {
  render(<App />)
  const box = await screen.findByLabelText('Commit message')
  const before = called('status').length
  fireEvent.keyDown(box, { key: 'F5' })
  await waitFor(() => expect(called('status').length).toBe(before + 1))
  expect(fireEvent.contextMenu(screen.getByText('History'))).toBe(false)
  expect(screen.queryByRole('menu')).toBeNull()
  expect(fireEvent.contextMenu(box)).toBe(false)
  await screen.findByRole('menuitem', { name: 'Paste' })
})

test('repo lồng trong repo thì nói rõ, không hỏi Git diff', async () => {
  handlers.status = () => status({ files: [file('con/', { worktree: '?', untracked: true, nested: true })] })
  render(<App />)
  await screen.findByText('This folder is another repo inside this one.')
  expect(called('diff_file')).toEqual([])
})

test('lỗi hay gặp có lời giải thích, vẫn xem được nguyên văn của Git', async () => {
  handlers.push_to = () => { throw ' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs' }
  render(<App />)
  await through('Push')
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Pull first, then push again.')
  expect(alert.textContent).toContain('[rejected]')
  expect(within(alert).queryByText('Switch account')).toBeNull()
})

const LINES = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,4 @@\n giữ\n-cũ một\n-cũ hai\n+mới một\n+mới hai\n+mới ba\n@@ -20 +21 @@\n-xa\n+gần\n'

/** jsdom không xếp chỗ, nên cho mỗi dòng cao 20px kể từ mép trên của đoạn. */
const drag = (text: string, from: number, to = from, shiftKey = false) => {
  const box = screen.getByText(text).closest('.font-mono')!
  box.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20 * box.querySelectorAll('[data-n]').length)
  fireEvent.pointerDown(screen.getByText(text), { button: 0, clientY: 20 * from + 5, shiftKey })
  fireEvent.pointerUp(window, { clientY: 20 * to + 5 })
}

test('chọn từng dòng trong một đoạn', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: LINES, cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  await screen.findByText('cũ một')
  drag('cũ một', 1)
  await button('Stage 1 line')
  drag('cũ một', 4, 3)
  await button('Stage 3 lines')
  expect(screen.getAllByText('Stage hunk').length).toBe(1)
  // Bấm lại dòng đang chọn thì bỏ nó; kéo quá mép dưới thì lấy tới dòng cuối của đoạn.
  drag('cũ một', 3)
  await button('Stage 2 lines')
  drag('cũ một', 5, 99)
  fireEvent.click(await button('Stage 3 lines'))
  await waitFor(() => expect(called('hunk')[0].args).toEqual({ repo: 'C:/a', path: 'x', id: 'h1', lines: [1, 4, 5], op: 'stage' }))

  // Bấm dòng không đổi là bỏ chọn hết; Shift+bấm lấy từ dòng bấm trước.
  drag('cũ một', 0)
  await waitFor(() => expect(screen.getAllByText('Stage hunk').length).toBe(2))
  drag('cũ một', 1)
  drag('cũ một', 3, 3, true)
  await button('Stage 3 lines')
  // Chọn ở đoạn khác thì đoạn này thôi.
  drag('xa', 0)
  await button('Stage 1 line')
  await waitFor(() => expect(screen.getByText('Discard 1 line…').matches(':disabled')).toBe(false))
  fireEvent.click(screen.getByText('Discard 1 line…'))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['- xa'])
  fireEvent.click(box.getByText('Discard'))
  await waitFor(() => expect(called('hunk')[1].args).toMatchObject({ id: 'h2', lines: [0], op: 'discard' }))
  // Git giả nên đoạn này vẫn còn nguyên: dòng vẫn đang chọn, Esc thì bỏ.
  fireEvent.keyDown(screen.getByText('xa'), { key: 'Escape' })
  await waitFor(() => expect(screen.getAllByText('Stage hunk').length).toBe(2))
})

test('đoạn dài được chia khối để vẽ mà dòng nào vẫn đúng số của dòng đó', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: `@@ -0,0 +1,200 @@\n${Array.from({ length: 200 }, (_, i) => `+dòng ${i}\n`).join('')}`, cut: false, hunks: ['h1'] })
  render(<App />)
  await screen.findByText('dòng 199')
  drag('dòng 120', 49, 120)
  await button('Stage 72 lines')
  expect([49, 120].map(i => screen.getByText(`dòng ${i}`).dataset.on)).toEqual(['true', 'true'])
  expect([48, 121].map(i => screen.getByText(`dòng ${i}`).dataset.on)).toEqual([undefined, undefined])
  fireEvent.click(await button('Stage 72 lines'))
  await waitFor(() => expect(called('hunk')[0].args.lines).toEqual(Array.from({ length: 72 }, (_, i) => 49 + i)))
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
  fireEvent.click(await screen.findByText('History'))
  await menu('tiêu đề c1', 'Interactive rebase from here…')
  const dialog = within(await screen.findByRole('dialog'))
  const run = dialog.getByRole<HTMLButtonElement>('button', { name: 'Rebase' })
  const message = () => dialog.getByLabelText<HTMLTextAreaElement>('Commit message')
  expect(rows().map(r => r.textContent)).toEqual(['tiêu đề c3', 'tiêu đề c2', 'tiêu đề c1'].map((s, n) => `${s}c${3 - n}SquashDrop`))
  expect(run.disabled).toBe(true)
  const toggle = (row: number, name: string) => within(rows()[row]).getByRole<HTMLButtonElement>('button', { name })
  expect(toggle(2, 'Squash').disabled).toBe(true)

  // Gộp c2 vào c1: nội dung nối lại, sửa được; commit đã gửi lên thì báo trước.
  expect(message().value).toBe('tiêu đề c1')
  fireEvent.change(message(), { target: { value: 'c1 sửa' } })
  dialog.getByText(/have to force push/)
  fireEvent.click(toggle(1, 'Squash'))
  expect(message().value).toBe('c1 sửa\n\ntiêu đề c2\n\nthân c2')
  fireEvent.change(message(), { target: { value: 'c1 và c2' } })
  expect(rows()[2].textContent).toContain('c1 và c2')
  fireEvent.click(toggle(0, 'Drop'))
  dialog.getByText('This commit will be removed together with its changes.')
  // c3 xuống dưới c2.
  fireEvent.keyDown(dialog.getByRole('listbox'), { key: 'ArrowDown', altKey: true })
  expect(rows().map(r => r.textContent!.match(/c\d(?=Squash)/)![0])).toEqual(['c2', 'c3', 'c1'])
  fireEvent.click(run)
  await waitFor(() => expect(called('rearrange')[0].args).toEqual({
    repo: 'C:/a',
    todo: [{ id: 'c1', action: 'pick', message: null }, { id: 'c3', action: 'drop', message: null }, { id: 'c2', action: 'fixup', message: 'c1 và c2' }],
  }))
})

test('rebase interactive: chỉ sửa phần chưa gửi lên thì không nhắc gửi đè', async () => {
  chain()
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('tiêu đề c1', 'Interactive rebase from here…')
  const dialog = within(await screen.findByRole('dialog'))
  const run = dialog.getByRole<HTMLButtonElement>('button', { name: 'Rebase' })
  fireEvent.click(rows()[1])
  const message = dialog.getByLabelText('Commit message')
  fireEvent.change(message, { target: { value: ' ' } })
  expect(run.disabled).toBe(true)
  fireEvent.change(message, { target: { value: 'c2 mới' } })
  expect(run.disabled).toBe(false)
  expect(dialog.queryByText(/have to force push/)).toBeNull()
  for (const row of rows()) fireEvent.click(within(row).getByRole('button', { name: 'Drop' }))
  expect(run.disabled).toBe(true)
})

test('rebase interactive: vướng commit merge thì không mở, còn thay đổi chưa commit thì báo', async () => {
  chain()
  handlers.log = () => [commit('c3', ['c2']), commit('c2', ['c1', 'x']), commit('c1'), commit('x')]
  handlers.status = () => status({ oid: 'c3', files: [file('a.txt')] })
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  fireEvent.contextMenu(await screen.findByText('tiêu đề c1', { selector: 'span' }))
  expect((await screen.findByRole('menuitem', { name: 'Interactive rebase (blocked by a merge commit)' })).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await menu('tiêu đề c3', 'Interactive rebase from here…')
  expect((await screen.findByRole('alert')).textContent).toContain('You have uncommitted changes.')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('nội dung commit quá dài: nói rõ là chỉ hiện một phần, và không ghi lại phần đó', async () => {
  chain()
  handlers.log = () => [commit('c3', ['c2']), commit('c2', ['c1'], { body: 'thân c2', cut: true }), commit('c1', ['c0']), commit('c0')]
  render(<App />)
  fireEvent.click(await button('Recent commit messages'))
  await screen.findByRole('menuitem', { name: 'tiêu đề c3' })
  expect(screen.queryByRole('menuitem', { name: 'tiêu đề c2' })).toBeNull()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })

  fireEvent.click(await screen.findByText('History'))
  fireEvent.click(await screen.findByText('tiêu đề c3', { selector: 'span' }))
  expect(screen.queryByText(/only part of it is shown/)).toBeNull()
  fireEvent.click(await screen.findByText('tiêu đề c2', { selector: 'span' }))
  await screen.findByText('This commit is too long, so only part of it is shown.')
  await menu('tiêu đề c1', 'Interactive rebase from here…')
  expect((await screen.findByRole('alert')).textContent).toContain('is too long for this app to edit')
  expect(screen.queryByRole('dialog')).toBeNull()
  // Những commit mới hơn nó thì vẫn làm được.
  await menu('tiêu đề c3', 'Interactive rebase from here…')
  await screen.findByRole('dialog')
})

test('nút cuối dòng ở Lịch sử, và chuyển nhánh nhanh ở thanh bên đều dùng được không cần chuột phải', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa', [], { refs: [{ name: 'main', kind: 'head' }] })]
  render(<App />)
  // Chuyển nhánh nhanh ngay từ thanh bên.
  fireEvent.click(await button('Checkout feat'))
  await waitFor(() => expect(called('checkout')[0].args).toEqual({ repo: 'C:/a', name: 'feat', remote: false }))
  // Ở Lịch sử, nút ở cuối dòng mở cùng một menu với chuột phải.
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  fireEvent.click(await button('Actions for tiêu đề aaaa'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Reset main to here…' }))
  await screen.findByText(/delete all later and uncommitted changes/)
})

test('đang chọn dòng thì có nút bỏ chọn', async () => {
  handlers.status = () => status({ files: [file('x')] })
  handlers.diff_file = () => ({ text: LINES, cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  await screen.findAllByText('Stage hunk')
  drag('cũ một', 1)
  await button('Stage 1 line')
  fireEvent.click(await button('Clear selection'))
  await waitFor(() => expect(screen.queryByText('Stage 1 line')).toBeNull())
})

test('đổi giao diện Sáng / Tối trong Settings', async () => {
  render(<App />)
  await settings('Appearance')
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Dark' }))
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.getItem('theme')).toBe('dark')
  await settings('Appearance')
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Light' }))
  expect(document.documentElement.dataset.theme).toBe('light')
  expect(localStorage.getItem('theme')).toBe('light')
})

test('tab giữ nguyên chỗ khi chuyển kho, đóng thì sang tab ngay bên phải', async () => {
  handlers.repos = () => ({ repos: ['C:/a', 'C:/b', 'C:/c'], closed: [], last: 'C:/b' })
  render(<App />)
  await button('Push')
  const names = () => screen.getAllByRole('button', { name: /^Close tab/ }).map(e => e.getAttribute('aria-label'))
  expect(names()).toEqual(['Close tab a', 'Close tab b', 'Close tab c'])
  fireEvent.click(await button('Close tab b'))
  await waitFor(() => expect(called('status').at(-1)!.args.repo).toBe('C:/c'))
  fireEvent.click(await button('Close tab c'))
  await waitFor(() => expect(called('status').at(-1)!.args.repo).toBe('C:/a'))
})

test('thanh menu làm được việc như thanh công cụ', async () => {
  render(<App />)
  await button('Push')
  await bar('Repository', 'Push…')
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Push' }))
  await waitFor(() => expect(called('push_to').length).toBe(1))
  await screen.findByText('Pushed main')
  await bar('View', 'History')
  await waitFor(() => expect(screen.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true'))
  await bar('Help', 'Guide')
  await screen.findByRole('dialog', { name: 'User guide' })
})

test('chưa có kho nào thì menu Repository bị mờ', async () => {
  handlers.repos = () => ({ repos: [], closed: [], last: null })
  render(<App />)
  await screen.findByText('Add your first repo')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Repository' }))
  expect((await screen.findByRole('menuitem', { name: 'Pull…' })).getAttribute('aria-disabled')).toBe('true')
})

test('Discard trên thanh công cụ hỏi lại, chỉ gồm tệp chưa stage', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt', { index: 'M', worktree: ' ' })] })
  render(<App />)
  fireEvent.click(await within(await screen.findByRole('banner')).findByRole('button', { name: 'Discard' }))
  const box = within(await screen.findByRole('alertdialog'))
  box.getByText('x.txt')
  expect(box.queryByText('y.txt')).toBeNull()
  fireEvent.click(box.getByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(called('discard').map(c => c.args)).toEqual([{ repo: 'C:/a', paths: ['x.txt'] }]))
})

test('bỏ thay đổi ở tệp mới chỉ có tên trong Git (git add -N): nói rõ là tệp sẽ bị xóa', async () => {
  handlers.status = () => status({ files: [file('moi.txt', { worktree: 'A' }), file('doi.txt', { worktree: 'R', orig: 'cu.txt' }), file('x.txt')] })
  render(<App />)
  fireEvent.click(await within(await screen.findByRole('banner')).findByRole('button', { name: 'Discard' }))
  const box = within(await screen.findByRole('alertdialog'))
  expect(box.getAllByRole('listitem').map(li => li.textContent)).toEqual(['moi.txt (the file is deleted)', 'doi.txt (the file is deleted)', 'x.txt'])
  box.getByText(/2 untracked files will be deleted from the disk/)
})

test('dấu + và − ở cuối dòng để stage và bỏ stage', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('y.txt', { index: 'M', worktree: ' ' })] })
  render(<App />)
  fireEvent.click(await button('Stage x.txt'))
  await waitFor(() => expect(called('stage').map(c => c.args)).toEqual([{ repo: 'C:/a', paths: ['x.txt'] }]))
  await waitFor(async () => expect((await button('Unstage y.txt')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Unstage y.txt'))
  await waitFor(() => expect(called('unstage').map(c => c.args)).toEqual([{ repo: 'C:/a', paths: ['y.txt'] }]))
})

test('không ở nhánh nào thì cột trái nói rõ', async () => {
  handlers.status = () => status({ branch: null })
  render(<App />)
  within(await screen.findByRole('navigation')).getByText('Detached HEAD')
})

test('thanh công cụ Sourcetree có đủ nút Gộp, Thư mục, Cửa sổ lệnh và nút Ghi đặt con trỏ vào ô nhập', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  render(<App />)
  fireEvent.click(await button('Merge'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'feat' }))
  await waitFor(() => expect(called('merge')[0].args).toEqual({ repo: 'C:/a', branch: 'feat' }))
  fireEvent.click(await button('Explorer'))
  await waitFor(() => expect(called('open_folder')[0].args).toEqual({ repo: 'C:/a' }))
  fireEvent.click(await button('Terminal'))
  await waitFor(() => expect(called('open_terminal')[0].args).toEqual({ repo: 'C:/a' }))
  fireEvent.click(await button('Commit'))
  expect(document.activeElement).toBe(screen.getByLabelText('Commit message'))
})

const TRAP = ['core.fsmonitor = calc.exe', '.git/hooks/pre-commit (0123456789ab)']
/** Phần Rust từ chối mọi lệnh đụng tới kho `repo` cho tới khi người dùng tin danh sách `shown`. */
const untrusted = (repo: string, shown: string[]) => {
  let trusted = false
  for (const cmd of ['status', 'log', 'branches', 'tags', 'stashes', 'account', 'missing_account', 'push_to']) {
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
  expect(screen.queryByRole('button', { name: 'Push' })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

/** Ký tự đảo chiều chữ (U+202E…) làm dòng hiện ra khác với thứ sẽ chạy. */
test('ký tự đảo chiều chữ hiện thành mã, ở phần khác biệt lẫn chỗ hỏi tin kho', async () => {
  handlers.status = () => status({ files: [file('x\u202egpj.exe')] })
  handlers.diff_file = () => ({ text: TWO.replace('MỘT', 'if (a\u202e // b\u2066)'), cut: false, hunks: ['h1', 'h2'] })
  render(<App />)
  await screen.findByText('if (a[U+202E] // b[U+2066])')
  fireEvent.click(await button('Discard'))
  within(await screen.findByRole('alertdialog')).getByText('x[U+202E]gpj.exe')

  cleanup()
  untrusted('C:/a', ['core.pager = \u202eexe.clac'])
  render(<App />)
  await screen.findByText('core.pager = [U+202E]exe.clac')
  fireEvent.click(await button('I trust this repo'))
  await waitFor(() => expect(called('trust_repo')[0].args.shown).toEqual(['core.pager = \u202eexe.clac']))
})

test('tin kho thì mở ra, và chỉ tin đúng những gì đã hiện', async () => {
  untrusted('C:/a', TRAP)
  render(<App />)
  fireEvent.click(await button('I trust this repo'))
  await button('Push')
  expect(called('trust_repo').map(c => c.args)).toEqual([{ repo: 'C:/a', shown: TRAP }])
  expect(screen.queryByText(TRAP[0])).toBeNull()
})

test('không tin kho thì gỡ khỏi danh sách, chuyển sang kho khác', async () => {
  untrusted('C:/a', TRAP)
  handlers.remove_repo = () => ({ repos: ['C:/b'], closed: [], last: null })
  render(<App />)
  fireEvent.click(await button('Remove from the list'))
  await button('Push')
  expect(called('remove_repo')[0].args).toEqual({ path: 'C:/a' })
  expect(screen.queryByText(TRAP[0])).toBeNull()
})

test('kho đang mở mà cài đặt đổi: che kho lại và hỏi ngay ở lần làm mới kế tiếp', async () => {
  render(<App />)
  await button('Push')
  expect(called('risks')).toEqual([])
  untrusted('C:/a', TRAP)
  fireEvent.focus(window)
  await screen.findByText(TRAP[0])
  expect(screen.queryByRole('button', { name: 'Push' })).toBeNull()
  fireEvent.click(await button('I trust this repo'))
  await button('Push')
})

test('cài đặt đổi rồi mới bấm gửi lên: không gửi, nói rõ lý do và hỏi', async () => {
  render(<App />)
  await button('Push')
  untrusted('C:/a', TRAP)
  await through('Push')
  await screen.findByText(TRAP[0])
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Stopped, possibly with part of it doneThe settings of this repo have just changed/)
})

/** Bấm một mục trong menu của nút + trên thanh tab. */
const plus = async (item: string) => {
  fireEvent.click(await button('Repositories'))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}
const picked = () => calls.filter(c => c.cmd === 'plugin:dialog|open')

test('thêm tab khi chưa có tài khoản: phải đăng nhập trước, xong thì đi tiếp tới chọn thư mục', async () => {
  const add = noneYet()
  handlers.login = () => { add('moi'); return ['moi'] }
  handlers['plugin:dialog|open'] = () => 'C:/c'
  render(<App />)
  await plus('Add existing repo…')
  await screen.findByText('Sign in before adding a repo')
  expect(picked()).toEqual([])
  fireEvent.click(await button('Sign in to GitHub…'))
  await dialog('Choose a nickname for moi')
  expect(picked()).toEqual([])
  await nickname('moi', 'cáo')
  await waitFor(() => expect(called('open_repo').map(c => c.args)).toEqual([{ path: 'C:/c' }]))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('đóng hộp đăng nhập thì không thêm được kho bằng cách nào', async () => {
  noneYet()
  render(<App />)
  const ways: (() => Promise<void>)[] = [
    () => plus('Add existing repo…'),
    async () => { await plus('Clone repo…'); await fill('Source Path / URL', 'https://example.com/moi'); await fill('Destination Path', 'C:/moi'); fireEvent.click(await button('Clone')) },
    async () => { await page('Add'); await fill('Working Copy Path', 'C:/moi'); fireEvent.click(await button('Add')) },
    async () => { await page('Create'); await fill('Destination Path', 'C:/moi'); fireEvent.click(await button('Create')) },
  ]
  for (const way of ways) {
    await way()
    const box = within(await screen.findByRole('dialog', { name: 'Sign in before adding a repo' }))
    fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  expect(picked()).toEqual([])
  for (const cmd of ['open_repo', 'clone_repo', 'create_repo']) expect(called(cmd)).toEqual([])
})

test('đã có tài khoản thì thêm tab không bị hỏi', async () => {
  handlers['plugin:dialog|open'] = () => 'C:/c'
  render(<App />)
  await plus('Add existing repo…')
  await waitFor(() => expect(called('open_repo').length).toBe(1))
  await plus('Clone repo…')
  await screen.findByRole('heading', { name: 'Clone' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('đăng nhập GitLab cũng đủ để thêm tab', async () => {
  noneYet()
  handlers.login_gitlab = () => null
  handlers['plugin:dialog|open'] = () => 'C:/c'
  render(<App />)
  await plus('Add existing repo…')
  fireEvent.click(await button('Sign in to GitLab…'))
  await waitFor(() => expect(called('open_repo').length).toBe(1))
  expect(called('login')).toEqual([])
})

test('đăng nhập GitLab hỏng thì báo lỗi và vẫn chặn', async () => {
  noneYet()
  handlers.login_gitlab = () => { throw 'LOGIN_FAILED\tuser cancelled' }
  render(<App />)
  await plus('Add existing repo…')
  fireEvent.click(await button('Sign in to GitLab…'))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not sign in to GitLab')
  expect(picked()).toEqual([])
})

test('kho GitLab: gửi lên thì đòi tài khoản GitLab, đăng nhập xong gửi tiếp', async () => {
  let signedIn = false
  handlers.account = () => ({ needed: true, username: signedIn ? 'GitLab' : null, gitlab: true })
  handlers.missing_account = () => signedIn ? null : 'gitlab'
  handlers.login_gitlab = () => { signedIn = true; return null }
  render(<App />)
  await through('Push')
  const box = within(await screen.findByRole('dialog', { name: 'This repo needs a GitLab account' }))
  expect(box.queryByRole('button', { name: 'Sign in to GitHub…' })).toBeNull()
  expect(called('push_to')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Sign in to GitLab…' }))
  await waitFor(() => expect(called('push_to').length).toBe(1))
  await button('GitLab')
})

test('kho GitHub không chọn được tài khoản GitLab nhưng vẫn gỡ được', async () => {
  handlers.list_accounts = () => [{ name: 'toi', signedIn: true, nickname: 'cáo' }, { name: 'gitlab.com', signedIn: true, nickname: null }]
  render(<App />)
  fireEvent.click(await button('toi'))
  await button('Remove GitLab from the list')
  expect(screen.getAllByRole('radio').length).toBe(1)
  fireEvent.click(await button('Remove GitLab from the list'))
  await waitFor(() => expect(called('remove_account')[0].args).toEqual({ name: 'gitlab.com' }))
})

const fresh = () => { handlers.repos = () => ({ repos: [], closed: [], last: null }) }

test('vừa mở app mà chưa có kho: thấy New tab và Local repositories như Sourcetree', async () => {
  fresh()
  render(<App />)
  await screen.findByRole('heading', { name: 'Local repositories' })
  const top = within(screen.getByRole('banner'))
  top.getByRole('button', { name: 'New tab' })
  expect(top.getAllByRole('tab').map(e => [e.textContent, e.getAttribute('aria-selected')])).toEqual([['Local', 'true'], ['Remote', 'false'], ['Clone', 'false'], ['Add', 'false'], ['Create', 'false']])
  expect(top.getAllByRole('menuitem').map(e => e.textContent)).toEqual(['File', 'Edit', 'View', 'Repository', 'Actions', 'Tools', 'Help'])
  expect(top.queryByRole('button', { name: 'Push' })).toBeNull()
  screen.getByText('Add your first repo')
})

test('danh sách kho ghi nhánh và số tệp thay đổi, bấm một lần chỉ chọn, bấm đúp mới mở', async () => {
  handlers.repos = () => ({ repos: ['C:/a', 'C:/b'], closed: ['C:/a', 'C:/b'], last: null })
  handlers.status = ({ repo }) => status({ branch: repo === 'C:/a' ? 'fix' : 'dev', files: repo === 'C:/a' ? [file('x'), file('y')] : [] })
  render(<App />)
  const row = async (path: string) => screen.findByRole('option', { name: new RegExp(path.replace('/', '.')) })
  await screen.findByText('fix')
  expect((await row('C:/a')).textContent).toBe('a2fixC:\\a')
  expect((await row('C:/b')).textContent).toBe('bdevC:\\b')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Open in Terminal' }).disabled).toBe(true)
  fireEvent.click(await row('C:/b'))
  expect(called('open_repo')).toEqual([])
  fireEvent.click(await button('Open in Terminal'))
  await waitFor(() => expect(called('open_terminal').map(c => c.args)).toEqual([{ repo: 'C:/b' }]))
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: '/A' } })
  expect(screen.getAllByRole('option').length).toBe(1)
  fireEvent.doubleClick(await row('C:/a'))
  await button('Push')
  expect(called('open_repo').map(c => c.args)).toEqual([{ path: 'C:/a' }])
  expect(screen.queryByRole('button', { name: 'New tab' })).toBeNull()
})

test('nút + mở New tab, đóng nó thì về lại kho', async () => {
  render(<App />)
  await button('Push')
  fireEvent.click(await button('Open a new tab'))
  await screen.findByRole('heading', { name: 'Local repositories' })
  expect(tab('a')).not.toBeNull()
  fireEvent.click(await button('b'))
  await button('Push')
  expect(called('status').at(-1)!.args.repo).toBe('C:/b')
  // Sang kho khác thì New tab vẫn còn đó.
  fireEvent.click(await button('New tab'))
  await screen.findByRole('heading', { name: 'Local repositories' })
  fireEvent.keyDown(window, { key: 'w', ctrlKey: true })
  await button('Push')
  expect(screen.queryByRole('button', { name: 'New tab' })).toBeNull()
  expect(called('close_repo')).toEqual([])
})

test('Create: chọn thư mục, tạo kho rồi mở', async () => {
  fresh()
  handlers['plugin:dialog|open'] = () => 'C:/moi'
  render(<App />)
  await page('Create')
  await screen.findByRole('heading', { name: 'Create a repository' })
  expect((await button('Create')).disabled).toBe(true)
  fireEvent.click(await button('Browse…'))
  await waitFor(async () => expect((await button('Create')).disabled).toBe(false))
  expect(called('create_repo')).toEqual([])
  fireEvent.click(await button('Create'))
  await waitFor(() => expect(called('open_repo').map(c => c.args)).toEqual([{ path: 'C:/moi' }]))
  expect(called('create_repo').map(c => c.args)).toEqual([{ path: 'C:/moi' }])
})

test('Add: thư mục không phải kho thì báo lỗi và giữ nguyên chữ đã gõ, đúng thì mở', async () => {
  fresh()
  handlers.open_repo = ({ path }) => { if (path === 'C:/sai') throw 'fatal: not a git repository'; return path }
  render(<App />)
  await page('Add')
  await fill('Working Copy Path', ' C:/sai ')
  fireEvent.click(await button('Add'))
  await screen.findByRole('alert')
  expect(screen.getByLabelText<HTMLInputElement>('Working Copy Path').value).toBe(' C:/sai ')
  await fill('Working Copy Path', 'C:/a')
  fireEvent.click(await button('Add'))
  await button('Push')
  // Mở kho xong thì New tab lần sau lại bắt đầu ở Local.
  fireEvent.click(await button('Open a new tab'))
  await screen.findByRole('heading', { name: 'Local repositories' })
})

test('Clone: chọn thư mục bằng Browse thì tên kho tự nối vào, gõ tay thì giữ đúng chữ đã gõ', async () => {
  fresh()
  handlers['plugin:dialog|open'] = () => 'C:\\code\\'
  render(<App />)
  await page('Clone')
  const dest = () => screen.getByLabelText<HTMLInputElement>('Destination Path').value
  fireEvent.click((await screen.findAllByRole('button', { name: 'Browse…' }))[1])
  await waitFor(() => expect(dest()).toBe('C:\\code\\'))
  await fill('Source Path / URL', 'https://example.com/nhom/web.git/')
  expect(dest()).toBe('C:\\code\\web')
  await fill('Source Path / URL', 'git@example.com:app')
  expect(dest()).toBe('C:\\code\\app')
  await fill('Destination Path', 'D:\\khac')
  await fill('Source Path / URL', 'https://example.com/web')
  expect(dest()).toBe('D:\\khac')
  handlers.clone_repo = () => { throw 'fatal: hỏng' }
  fireEvent.click(await button('Clone'))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not clone the repo')
  expect(called('clone_repo').map(c => c.args)).toEqual([{ url: 'https://example.com/web', dest: 'D:\\khac', account: null }])
  expect([dest(), called('open_repo')]).toEqual(['D:\\khac', []])
})

test('Clone kho GitHub: phải chọn tài khoản rồi mới bấm được', async () => {
  fresh()
  render(<App />)
  await page('Clone')
  await fill('Source Path / URL', 'https://github.com/a/web')
  await fill('Destination Path', 'C:/web')
  expect((await button('Clone')).disabled).toBe(true)
  fireEvent.click((await screen.findAllByRole('radio'))[1])
  fireEvent.click(await button('Clone'))
  await waitFor(() => expect(called('clone_repo').map(c => c.args)).toEqual([{ url: 'https://github.com/a/web', dest: 'C:/web', account: 'khac' }]))
})

test('Remote: xem các tài khoản, thêm bằng nút dấu cộng, gỡ bằng dấu X', async () => {
  fresh()
  let names = ['toi']
  const nicknames: Record<string, string> = { toi: 'cáo' }
  handlers.list_accounts = () => names.map(name => ({ name, signedIn: name !== 'toi', nickname: nicknames[name] ?? null }))
  handlers.set_nickname = ({ name, nickname }) => { nicknames[name] = nickname; return null }
  handlers.login = () => { names = [...names, 'moi']; return ['moi'] }
  handlers.login_gitlab = () => { names = [...names, 'gitlab.com']; return null }
  handlers.remove_account = ({ name }) => { names = names.filter(n => n !== name); return null }
  render(<App />)
  await page('Clone')
  fireEvent.click(await button('remote account'))
  const list = within(await screen.findByRole('list', { name: 'Remote accounts' }))
  const rows = () => list.getAllByRole('listitem').map(li => li.querySelector('div')?.textContent)
  await waitFor(() => expect(rows()).toEqual(['toiGitHub · cáo · signed out']))
  fireEvent.click(await button('Add an account…'))
  fireEvent.click(await button('Sign in to GitHub…'))
  await nickname('moi', 'sóc')
  await waitFor(() => expect(rows()).toEqual(['toiGitHub · cáo · signed out', 'moiGitHub · sóc']))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(await button('Add an account…'))
  await fill('Hosting Service', 'GitLab')
  expect(screen.queryByRole('button', { name: 'Sign in to GitHub…' })).toBeNull()
  fireEvent.click(await button('Sign in to GitLab…'))
  await waitFor(() => expect(rows()).toEqual(['toiGitHub · cáo · signed out', 'moiGitHub · sóc', 'GitLabgitlab.com']))
  await waitFor(async () => expect((await button('Remove toi from the list')).disabled).toBe(false))
  fireEvent.click(await button('Remove toi from the list'))
  await waitFor(() => expect(rows()).toEqual(['moiGitHub · sóc', 'GitLabgitlab.com']))
  await waitFor(async () => expect((await button('Set nickname for moi')).disabled).toBe(false))
  expect(screen.queryByRole('button', { name: 'Set nickname for GitLab' })).toBeNull()
  fireEvent.click(await button('Set nickname for moi'))
  expect((await dialog('Choose a nickname for moi')).getByLabelText<HTMLInputElement>('Nickname').value).toBe('sóc')
  await nickname('moi', 'thỏ')
  await waitFor(() => expect(rows()).toEqual(['moiGitHub · thỏ', 'GitLabgitlab.com']))
})

test('dòng Uncommitted changes ở History: chọn thì xem và stage được tệp', async () => {
  handlers.status = () => status({ files: [file('x.txt')] })
  handlers.log = () => [commit('aaaa', [], { refs: [{ name: 'main', kind: 'head' }] })]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  const list = within(await screen.findByRole('listbox', { name: 'Commit history' }))
  expect(list.getAllByRole('option').map(o => o.getAttribute('aria-selected'))).toEqual(['false', 'true'])
  fireEvent.click(list.getByText('Uncommitted changes'))
  fireEvent.click(await button('Stage x.txt'))
  await waitFor(() => expect(called('stage').map(c => c.args)).toEqual([{ repo: 'C:/a', paths: ['x.txt'] }]))
  expect(screen.queryByLabelText('Commit message')).toBeNull()
})

test('không có thay đổi thì không có dòng Uncommitted changes', async () => {
  handlers.log = () => [commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  await screen.findByText('tiêu đề aaaa', { selector: 'span' })
  expect(screen.queryByText('Uncommitted changes')).toBeNull()
})

test('History lọc theo nhánh, nhánh trên remote và thứ tự; bấm nhánh ngoài phần đang lọc thì thôi lọc', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.log = ({ view }) => [...(view.all ? [commit('bbbb', ['aaaa'])] : []), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  const last = () => called('log').at(-1)!.args.view
  expect(last()).toEqual({ all: true, remotes: true, date: true })
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Show Remote Branches' }))
  await waitFor(() => expect(last()).toEqual({ all: true, remotes: false, date: true }))
  fireEvent.click(await button('Date Order'))
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Ancestor Order' }))
  await waitFor(() => expect(last()).toEqual({ all: true, remotes: false, date: false }))
  fireEvent.click(await button('All Branches'))
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Current Branch' }))
  await waitFor(() => expect(screen.queryByText('tiêu đề bbbb')).toBeNull())
  fireEvent.click(await button('feat'))
  await screen.findByText('tiêu đề bbbb', { selector: 'span' })
  expect(last()).toEqual({ all: true, remotes: true, date: false })
})

test('mục Search đưa con trỏ vào ô tìm bản ghi', async () => {
  handlers.log = () => [commit('aaaa'), commit('bbbb')]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Search' }))
  const box = await screen.findByLabelText('Filter commits by message, author, or ID…')
  expect(document.activeElement).toBe(box)
})

/** Mở mục Search và gõ chữ cần tìm. */
const find = async (text: string) => {
  fireEvent.click(await screen.findByRole('tab', { name: 'Search' }))
  fireEvent.change(await screen.findByLabelText('Filter commits by message, author, or ID…'), { target: { value: text } })
}
const shownCommits = () => within(screen.getByRole('listbox', { name: 'Commit history' })).queryAllByRole('option').map(o => o.dataset.id)

test('tìm trong cả lịch sử, thấy được bản ghi chưa tải', async () => {
  handlers.log = () => [commit('aaaa'), commit('bbbb')]
  handlers.search = ({ text, count }) => text === 'kim' ? Array.from({ length: Math.min(count, 700) }, (_, i) => commit(`cũ${i}`)) : []
  render(<App />)
  await find(' kim ')
  await waitFor(() => expect(shownCommits()[0]).toBe('cũ0'))
  expect(called('search').map(c => c.args)).toEqual([{ repo: 'C:/a', view: { all: true, remotes: true, date: true }, text: 'kim', count: 500 }])
  fireEvent.click(screen.getByText('tiêu đề cũ1', { selector: 'span' }))
  await waitFor(() => expect(called('commit_files').at(-1)!.args.id).toBe('cũ1'))
  // Quá nhiều kết quả thì lấy thêm được, hết rồi thì thôi.
  fireEvent.click(await button('Load older commits'))
  await waitFor(() => expect(called('search').at(-1)!.args.count).toBe(1000))
  await waitFor(() => expect(screen.queryByText('Load older commits')).toBeNull())
  await find('không có')
  await screen.findByText('No matching commits found.')
  await find('')
  await waitFor(() => expect(shownCommits()).toEqual(['aaaa', 'bbbb']))
})

test('tìm hỏng thì nói rõ, không bảo là không có', async () => {
  handlers.log = () => [commit('aaaa')]
  handlers.search = () => { throw 'UNTRUSTED' }
  render(<App />)
  await find('kim')
  await screen.findByText(/^The settings of this repo have just changed/)
  expect(screen.queryByText('No matching commits found.')).toBeNull()
})

/** App chưa biết bản ghi đó có nằm trên nhánh đang đứng không nên đưa ra cả hai việc, như Sourcetree. */
test('bản ghi tìm thấy mà chưa tải: có cả Revert lẫn Cherry-pick', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  handlers.log = () => [commit('aaaa')]
  handlers.search = () => [commit('xưa')]
  render(<App />)
  await find('kim')
  await menu('tiêu đề xưa', 'Cherry-pick onto main')
  await waitFor(() => expect(called('cherry_pick')[0].args.id).toBe('xưa'))
  await menu('tiêu đề xưa', 'Revert this commit')
  await waitFor(() => expect(called('revert')[0].args.id).toBe('xưa'))
})

test('lịch sử dài chỉ vẽ phần đang thấy, mũi tên vẫn đi được hết', async () => {
  handlers.log = () => Array.from({ length: 500 }, (_, i) => commit(`c${i}`, i < 499 ? [`c${i + 1}`] : []))
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  const list = await screen.findByRole('listbox', { name: 'Commit history' })
  await waitFor(() => expect(shownCommits()[0]).toBe('c0'))
  expect(shownCommits().length).toBeLessThan(250)
  fireEvent.keyDown(list, { key: 'ArrowDown' })
  await waitFor(() => expect(called('commit_files').at(-1)!.args.id).toBe('c1'))
  Object.defineProperty(list, 'scrollTop', { value: 19 * 400, writable: true })
  fireEvent.scroll(list)
  await waitFor(() => expect(shownCommits()).toContain('c410'))
  expect(shownCommits()).not.toContain('c100')
  // Hàng nào cũng nằm đúng chỗ của nó dù các hàng trước không được vẽ.
  const first = shownCommits()[0]!
  expect(list.querySelector<HTMLElement>(`[data-id=${first}]`)!.parentElement!.style.top).toBe(`${19 * Number(first.slice(1))}px`)
})

test('hàng trăm nhánh song song: sơ đồ không vẽ những làn nằm ngoài khung', async () => {
  handlers.log = () => [...Array.from({ length: 100 }, (_, i) => commit(`c${i}`, [`p${i}`])), ...Array.from({ length: 100 }, (_, i) => commit(`p${i}`))]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  await waitFor(() => expect(document.querySelector('[data-id=c0]')).not.toBeNull())
  const svg = [...document.querySelectorAll('svg')].find(s => s.querySelector('path[stroke-width="6"]'))!
  const starts = [...svg.querySelectorAll('path[stroke^="var(--line"]')].flatMap(p => [...p.getAttribute('d')!.matchAll(/M(\d+)/g)].map(m => Number(m[1])))
  // Mỗi làn rộng 12px, làn đầu ở 12px.
  expect(Math.max(...starts)).toBe(Number(svg.getAttribute('width')))
})

test('cột trái: lần đầu chỉ mở Branches, gõ vào ô lọc thì mở hết và chỉ còn tên khớp', async () => {
  localStorage.clear()
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb'), branch('origin/feat', 'bbbb', { remote: true })]
  handlers.tags = () => [{ name: 'v1', id: 'aaaa' }]
  render(<App />)
  const side = within(await screen.findByRole('navigation'))
  side.getByText('main')
  expect([side.queryByText('v1'), side.queryByLabelText('origin/feat')]).toEqual([null, null])
  fireEvent.change(side.getByLabelText('Search'), { target: { value: 'FEAT' } })
  expect(side.getAllByText('feat').map(e => e.closest('button')!.ariaLabel)).toEqual([null, 'origin/feat'])
  expect([side.queryByText('main'), side.queryByText('v1')]).toEqual([null, null])
})

test('đánh dấu Push changes immediately thì ghi xong gửi lên luôn', async () => {
  handlers.status = () => status({ upstream: 'origin/main', files: [file('x', { index: 'M', worktree: ' ' })] })
  render(<App />)
  await screen.findByText('toi <toi@example.com>')
  fireEvent.change(await screen.findByLabelText('Commit message'), { target: { value: 'xong' } })
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Push changes immediately to origin/main' }))
  fireEvent.click(await button('Commit to main'))
  await waitFor(() => expect(called('push').map(c => c.args)).toEqual([{ repo: 'C:/a', force: false }]))
  expect(calls.findIndex(c => c.cmd === 'commit')).toBeLessThan(calls.findIndex(c => c.cmd === 'push'))
})

test('gửi lên remote khác nơi lấy về thì ô Push changes immediately ghi đúng nơi gửi', async () => {
  handlers.status = () => status({ upstream: 'origin/main', files: [file('x', { index: 'M', worktree: ' ' })] })
  handlers.branches = () => [branch('main', 'aaaa', { current: true, upstream: ['origin', 'main'], target: ['khac', 'main'] })]
  render(<App />)
  await screen.findByRole('checkbox', { name: 'Push changes immediately to khac/main' })
})

test('ghi hỏng thì không gửi lên', async () => {
  handlers.status = () => status({ upstream: 'origin/main', files: [file('x', { index: 'M', worktree: ' ' })] })
  handlers.commit = () => { throw 'lint hỏng' }
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Commit message'), { target: { value: 'xong' } })
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Push changes immediately to origin/main' }))
  fireEvent.click(await button('Commit to main'))
  await screen.findByRole('alert')
  expect(called('push')).toEqual([])
})

test('File Status: xếp theo trạng thái hoặc đường dẫn, lọc tệp thì Stage All chỉ gồm tệp đang thấy', async () => {
  handlers.status = () => status({ files: [file('a.txt', { worktree: '?', untracked: true }), file('b.txt'), file('c.md')] })
  render(<App />)
  const names = () => screen.getAllByRole('option').map(o => o.textContent)
  await button('Stage a.txt')
  expect(names()).toEqual(['b.txt', 'c.md', 'a.txt'])
  fireEvent.click(await button('Pending files, sorted by file status'))
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Pending files, sorted by path' }))
  expect(names()).toEqual(['a.txt', 'b.txt', 'c.md'])
  fireEvent.change(screen.getAllByLabelText('Search').at(-1)!, { target: { value: '.txt' } })
  expect(names()).toEqual(['a.txt', 'b.txt'])
  fireEvent.click(await button('Stage All'))
  await waitFor(() => expect(called('stage').map(c => c.args.paths)).toEqual([['a.txt', 'b.txt']]))
})

test('Stage Selected, chuột phải vào tệp để bỏ thay đổi, nút Remote mở trang của kho', async () => {
  handlers.status = () => status({ files: [file('a.txt'), file('b.txt')] })
  render(<App />)
  fireEvent.click(await screen.findByRole('option', { name: /b\.txt/ }))
  fireEvent.click(await button('Stage Selected'))
  await waitFor(() => expect(called('stage').map(c => c.args.paths)).toEqual([['b.txt']]))
  await waitFor(async () => expect((await button('Stage b.txt')).matches(':disabled')).toBe(false))
  await menu('a.txt', 'Discard…')
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Discard'))
  await waitFor(() => expect(called('discard').map(c => c.args.paths)).toEqual([['a.txt']]))
  await waitFor(async () => expect((await button('Remote')).matches(':disabled')).toBe(false))
  fireEvent.click(await button('Remote'))
  await waitFor(() => expect(called('open_remote').map(c => c.args)).toEqual([{ repo: 'C:/a' }]))
})

test('chuột phải vào bản ghi để sao chép mã đầy đủ', async () => {
  const id = 'abcdef0123456789'
  const copied: string[] = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text) } } })
  handlers.log = () => [commit(id)]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  await menu(`tiêu đề ${id}`, 'Copy commit ID')
  await screen.findByText('Copied commit ID')
  expect(copied).toEqual([id])
  Reflect.deleteProperty(navigator, 'clipboard')
})

test('F5 ở New tab đọc lại trạng thái các kho', async () => {
  handlers.repos = () => ({ repos: ['C:/a'], closed: ['C:/a'], last: null })
  let name = 'cũ'
  handlers.status = () => status({ branch: name })
  render(<App />)
  await screen.findByText('cũ')
  name = 'mới'
  fireEvent.keyDown(document.body, { key: 'F5' })
  await screen.findByText('mới')
})

test('tên nhánh có dấu cách thì đổi thành dấu gạch như Sourcetree, và cho thấy trước', async () => {
  render(<App />)
  fireEvent.click(await button('Branch'))
  fireEvent.change(await screen.findByLabelText('Branch name'), { target: { value: ' sửa  lỗi nhỏ ' } })
  screen.getByText('sửa-lỗi-nhỏ')
  fireEvent.click(await button('Create branch'))
  await waitFor(() => expect(called('create_branch')[0].args.name).toBe('sửa-lỗi-nhỏ'))
})

/** Kho con không bỏ thay đổi từ kho ngoài được; để nó trong danh sách thì cả lần Discard bị từ chối. */
test('Discard trên thanh công cụ bỏ qua kho con', async () => {
  handlers.status = () => status({ files: [file('x.txt'), file('phu', { nested: true }), file('lồng/', { worktree: '?', untracked: true, nested: true })] })
  render(<App />)
  const discard = async () => within(await screen.findByRole('banner')).findByRole<HTMLButtonElement>('button', { name: 'Discard' })
  fireEvent.click(await discard())
  expect(within(await screen.findByRole('alertdialog')).getAllByRole('listitem').map(l => l.textContent)).toEqual(['x.txt'])
  cleanup()
  handlers.status = () => status({ files: [file('phu', { nested: true })] })
  render(<App />)
  expect((await discard()).disabled).toBe(true)
})

/** Kho lạ làm hỏng một phần giao diện thì không được trắng cả cửa sổ: vẫn phải chuyển hay đóng được tab. */
test('một phần không vẽ được thì báo tại chỗ, tab và menu vẫn dùng được', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  handlers.status = ({ repo }) => status({ files: [repo === 'C:/a' ? { ...file('x'), path: null } : file('của-b.txt')] })
  render(<App />)
  await screen.findByRole('heading', { name: 'This part could not be shown' })
  fireEvent.click(await button('b'))
  await screen.findAllByText('của-b.txt')
  quiet.mockRestore()
})

test('có bản mới thì hiện nút Update, bấm là tải và cài, không cài được thì nói rõ và bấm lại được', async () => {
  handlers.new_version = () => '0.4.0'
  let fail = (_: string) => {}
  handlers.update_app = () => new Promise((_, no) => { fail = no })
  render(<App />)
  fireEvent.click(await button('Update to 0.4.0'))
  await screen.findByText('Updating to 0.4.0…')
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
  expect((await button('Update to 0.4.0')).matches(':disabled')).toBe(true)
  fail('UPDATE_FAILED\tmất mạng')
  await screen.findByText('Could not update to 0.4.0')
  screen.getByText(/^Nothing was installed.*mất mạng$/)
  await waitFor(async () => expect((await button('Update to 0.4.0')).matches(':disabled')).toBe(false))
  expect(called('update_app').length).toBe(1)
})

test('không có bản mới, hoặc mất mạng nên không biết, thì app mở như thường', async () => {
  for (const answer of [() => null, () => { throw 'UPDATE_FAILED\tmất mạng' }]) {
    calls.length = 0
    handlers.new_version = answer
    render(<App />)
    await button('Push')
    expect(called('new_version').length).toBe(1)
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    cleanup()
  }
})

test('đang chạy lệnh Git thì chưa cập nhật được', async () => {
  handlers.new_version = () => '0.4.0'
  handlers.push_to = () => new Promise(() => {})
  render(<App />)
  expect((await button('Update to 0.4.0')).matches(':disabled')).toBe(false)
  await through('Push')
  await waitFor(async () => expect((await button('Update to 0.4.0')).matches(':disabled')).toBe(true))
})

/** Windows báo có người muốn đóng cửa sổ: nút X, Alt+F4, Exit hay từ thanh taskbar đều tới đây. */
const askClose = async () => {
  await emit('tauri://close-requested')
  return within(await screen.findByRole('alertdialog', { name: 'Exit TreeMine?' }))
}

test('đóng cửa sổ thì hỏi lại: Cancel thì ở lại, Exit mới tắt', async () => {
  render(<App />)
  await button('Push')
  let ask = await askClose()
  expect(ask.queryByText(/still working/)).toBeNull()
  fireEvent.click(ask.getByText('Cancel'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  ask = await askClose()
  expect(called('plugin:window|destroy')).toEqual([])
  fireEvent.click(ask.getByText('Exit'))
  await waitFor(() => expect(called('plugin:window|destroy').length).toBe(1))
})

test('đang push mà đóng cửa sổ thì hộp hỏi có thêm cảnh báo, push xong thì hết', async () => {
  let finish = () => {}
  handlers.push_to = () => new Promise<void>(done => { finish = done })
  render(<App />)
  await through('Push')
  await waitFor(() => expect(called('push_to').length).toBe(1))
  const ask = await askClose()
  ask.getByText(/still working/)
  expect(ask.getByText<HTMLButtonElement>('Exit').disabled).toBe(false)
  finish()
  await waitFor(() => expect(ask.queryByText(/still working/)).toBeNull())
})

test('nội dung commit đang gõ dở còn nguyên sau khi tắt app, tới khi commit', async () => {
  handlers.status = () => status({ files: [file('x', { index: 'M', worktree: ' ' })] })
  const box = () => screen.findByLabelText<HTMLTextAreaElement>('Commit message')
  render(<App />)
  fireEvent.change(await box(), { target: { value: 'sửa x' } })
  for (let i = 0; i < 2; i++) {
    cleanup()
    render(<App />)
    expect((await box()).value).toBe('sửa x')
  }
  fireEvent.click(await button('Commit to main'))
  await waitFor(async () => expect((await box()).value).toBe(''))
  cleanup()
  render(<App />)
  expect((await box()).value).toBe('')
})

test('chưa gõ gì thì tắt app không nhớ: ô đã xóa trắng, hay bật Amend mà chưa sửa', async () => {
  const box = () => screen.findByLabelText<HTMLTextAreaElement>('Commit message')
  const amend = () => screen.findByRole('checkbox', { name: 'Amend latest commit' })
  handlers.last_commit = () => ({ message: 'cuối', pushed: false })
  render(<App />)
  fireEvent.click(await amend())
  await waitFor(async () => expect((await box()).value).toBe('cuối'))
  cleanup()
  render(<App />)
  expect([(await box()).value, (await amend()).getAttribute('aria-checked')]).toEqual(['', 'false'])
  for (const value of ['a', '']) fireEvent.change(await box(), { target: { value } })
  cleanup()
  // Nhớ ô trống thì lần merge sau mất nội dung Git điền sẵn.
  handlers.status = () => status({ state: 'merge', mergeMsg: "Merge branch 'b'" })
  render(<App />)
  expect((await box()).value).toBe("Merge branch 'b'")
})

test('nội dung commit đang gõ dở còn nguyên sau khi cập nhật', async () => {
  handlers.new_version = () => '0.4.0'
  handlers.update_app = () => new Promise(() => {})
  const message = async () => (await screen.findByLabelText<HTMLTextAreaElement>('Commit message')).value
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Commit message'), { target: { value: 'sửa x' } })
  fireEvent.click(await button('Update to 0.4.0'))
  await waitFor(() => expect(called('update_app').length).toBe(1))
  // App tắt ở đây, rồi bản mới mở lên.
  cleanup()
  render(<App />)
  expect(await message()).toBe('sửa x')
})

test('không cập nhật được thì nội dung đang gõ vẫn ở đó', async () => {
  handlers.new_version = () => '0.4.0'
  handlers.update_app = () => { throw 'UPDATE_FAILED\tmất mạng' }
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Commit message'), { target: { value: 'sửa x' } })
  fireEvent.click(await button('Update to 0.4.0'))
  await screen.findByText('Could not update to 0.4.0')
  expect(screen.getByLabelText<HTMLTextAreaElement>('Commit message').value).toBe('sửa x')
})

test('Check for updates hỏi ngay: chưa có bản mới, có bản mới, hay không hỏi được đều nói rõ', async () => {
  handlers['plugin:app|version'] = () => '0.3.9'
  render(<App />)
  await button('Push')
  // Số phiên bản đang chạy luôn hiện trên thanh tiêu đề.
  await screen.findByText('v0.3.9')
  await bar('Help', 'Check for updates')
  await screen.findByText('You have the newest version (0.3.9)')
  expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()

  handlers.new_version = () => { throw 'UPDATE_FAILED\tmất mạng' }
  await bar('Help', 'Check for updates')
  await screen.findByText('Could not check for updates')
  expect(screen.queryByText(/^You have the newest version/)).toBeNull()

  handlers.new_version = () => '0.4.0'
  await bar('Help', 'Check for updates')
  await screen.findByText('Version 0.4.0 is available. Click Update to 0.4.0 at the top right.')
  await button('Update to 0.4.0')
  expect(screen.queryByRole('alert')).toBeNull()
  // Một lần lúc mở app, ba lần bấm.
  expect(called('new_version').length).toBe(4)
})
