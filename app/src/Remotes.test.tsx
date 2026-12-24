import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, branch, button, called, dialog, handlers, menu, remote, status } from './App.test.helpers'

/** Gắn với nhánh `name` ở `at`, cả lấy về lẫn gửi lên. */
const linked = (at: string, name: string) => ({ upstream: [at, name], target: [at, name] })
const MAIN = branch('main', 'aaaa', { current: true, ...linked('origin', 'main') })
const args = (cmd: string) => called(cmd).map(c => c.args)
type Box = Awaited<ReturnType<typeof dialog>>
const press = (box: Box, name: string) => fireEvent.click(box.getByRole('button', { name }))
const tick = (box: Box, name: string) => fireEvent.click(box.getByRole('checkbox', { name }))
const checked = (box: Box, name: string) => box.getByRole('checkbox', { name }).getAttribute('aria-checked') === 'true'
const pick = (box: Box, name: string, value: string) => fireEvent.change(box.getByRole('combobox', { name }), { target: { value } })
const options = (box: Box, name: string) => [...box.getByRole<HTMLSelectElement>('combobox', { name }).options].map(o => o.value)
const off = (box: Box, role: string, name: string) => {
  const e = box.getByRole(role, { name })
  return e.matches(':disabled') || e.getAttribute('aria-disabled') === 'true'
}

// ---- Push

test('Push mở hộp chọn như Sourcetree, đánh dấu sẵn nhánh đang đứng, bấm Push trong hộp mới gửi', async () => {
  handlers.branches = () => [MAIN, branch('feat', 'bbbb')]
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Gửi lên GitHub')
  box.getByText('https://github.com/a/origin.git')
  expect(['main', 'feat'].map(b => checked(box, `Push? ${b}`))).toEqual([true, false])
  expect(called('push_to')).toEqual([])
  press(box, 'Push')
  await waitFor(() => expect(args('push_to')).toEqual([{ repo: 'C:/a', remote: 'origin', branches: [{ local: 'main', to: 'main', track: true }], tags: false }]))
  await screen.findByText('Đã gửi main lên GitHub')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('gửi thêm nhánh khác dưới tên khác, không gắn với nó, kèm mọi thẻ', async () => {
  handlers.branches = () => [MAIN, branch('feat', 'bbbb')]
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Gửi lên GitHub')
  expect(off(box, 'combobox', 'Remote branch feat')).toBe(true)
  tick(box, 'Push? feat')
  expect(box.getByRole<HTMLInputElement>('combobox', { name: 'Remote branch feat' }).value).toBe('feat')
  expect(checked(box, 'Track? feat')).toBe(true)
  pick(box, 'Remote branch feat', '')
  expect(off(box, 'button', 'Push')).toBe(true)
  pick(box, 'Remote branch feat', 'thử/feat')
  tick(box, 'Track? feat')
  tick(box, 'Push all tags')
  press(box, 'Push')
  await waitFor(() => expect(args('push_to')).toEqual([{
    repo: 'C:/a', remote: 'origin', tags: true, branches: [{ local: 'main', to: 'main', track: true }, { local: 'feat', to: 'thử/feat', track: false }],
  }]))
})

test('Select All chọn hết hoặc bỏ hết; không chọn gì thì chưa gửi được, trừ khi gửi thẻ', async () => {
  handlers.branches = () => [MAIN, branch('feat', 'bbbb')]
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Gửi lên GitHub')
  tick(box, 'Select All')
  expect(['main', 'feat'].map(b => checked(box, `Push? ${b}`))).toEqual([true, true])
  tick(box, 'Select All')
  expect(['main', 'feat'].map(b => checked(box, `Push? ${b}`))).toEqual([false, false])
  expect(off(box, 'button', 'Push')).toBe(true)
  tick(box, 'Push all tags')
  press(box, 'Push')
  await waitFor(() => expect(args('push_to')).toEqual([{ repo: 'C:/a', remote: 'origin', branches: [], tags: true }]))
})

/** Nhánh tách bằng `git checkout -b feat origin/main` thì gắn luôn với origin/main. */
test('nhánh sắp vào thẳng một nhánh khác tên có sẵn thì hộp Push nói rõ', async () => {
  handlers.status = () => status({ branch: 'feat', upstream: 'origin/main', ahead: 1 })
  handlers.branches = () => [branch('feat', 'bbbb', { current: true, ...linked('origin', 'main') }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await bar('Repository', 'Push…')
  const box = await dialog('Gửi lên GitHub')
  box.getByText(/feat → origin\/main/)
  pick(box, 'Remote branch feat', 'feat')
  expect(box.queryByText(/feat → origin/)).toBeNull()
  expect(checked(box, 'Track? feat')).toBe(false)
  press(box, 'Push')
  await waitFor(() => expect(args('push_to')).toEqual([{ repo: 'C:/a', remote: 'origin', branches: [{ local: 'feat', to: 'feat', track: false }], tags: false }]))
})

test('lấy về một nơi, gửi lên nơi khác thì hộp Push chọn sẵn đúng nơi gửi; đổi remote thì gửi vào nhánh cùng tên', async () => {
  handlers.remotes = () => [remote('origin'), { ...remote('ban-sao'), push: ['https://github.com/toi/x.git', 'https://gitlab.com/toi/x.git'] }]
  handlers.branches = () => [branch('feat', 'bbbb', { current: true, upstream: ['origin', 'main'], target: ['ban-sao', 'feat'] })]
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Gửi lên GitHub')
  expect(box.getByRole<HTMLSelectElement>('combobox', { name: 'Push to repository' }).value).toBe('ban-sao')
  box.getByText('https://github.com/toi/x.git, https://gitlab.com/toi/x.git')
  expect(checked(box, 'Track? feat')).toBe(false)
  pick(box, 'Push to repository', 'origin')
  press(box, 'Push')
  await waitFor(() => expect(args('push_to')).toEqual([{ repo: 'C:/a', remote: 'origin', branches: [{ local: 'feat', to: 'feat', track: false }], tags: false }]))
})

/** `gh pr checkout` gắn nhánh thẳng với địa chỉ của người gửi. */
test('nhánh gắn thẳng với một địa chỉ thì địa chỉ đó cũng chọn được', async () => {
  const url = 'https://github.com/ban/x.git'
  handlers.branches = () => [branch('sửa', 'bbbb', { current: true, ...linked(url, 'main') })]
  handlers.status = () => status({ branch: 'sửa' })
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Gửi lên GitHub')
  expect(options(box, 'Push to repository')).toEqual(['origin', url])
  press(box, 'Push')
  await waitFor(() => expect(args('push_to')[0]).toMatchObject({ remote: url, branches: [{ local: 'sửa', to: 'main', track: true }] }))
  fireEvent.click(await button('Pull'))
  const pull = await dialog('Lấy về từ GitHub')
  expect([pull.getByRole<HTMLSelectElement>('combobox', { name: 'Pull from remote' }).value, options(pull, 'Remote branch to pull')]).toEqual([url, ['main']])
})

test('gửi một nhánh không đang đứng từ menu của nó', async () => {
  handlers.branches = () => [MAIN, branch('feat', 'bbbb')]
  render(<App />)
  await menu('feat', 'Push…')
  const box = await dialog('Gửi lên GitHub')
  expect(['main', 'feat'].map(b => checked(box, `Push? ${b}`))).toEqual([false, true])
})

// ---- Pull và Fetch

test('Pull chọn sẵn nhánh đang theo dõi, bấm Pull trong hộp mới lấy về', async () => {
  handlers.branches = () => [MAIN, branch('origin/feat', 'bbbb', { remote: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  fireEvent.click(await button('Pull'))
  const box = await dialog('Lấy về từ GitHub')
  box.getByText('https://github.com/a/origin.git')
  expect(options(box, 'Remote branch to pull')).toEqual(['feat', 'main'])
  expect(called('pull')).toEqual([])
  press(box, 'Pull')
  await waitFor(() => expect(args('pull')).toEqual([{ repo: 'C:/a', how: { remote: 'origin', branch: 'main', rebase: false, commit: true, log: false, noFf: false } }]))
})

test('Pull từ nhánh khác bằng rebase thì các lựa chọn của việc gộp bị mờ', async () => {
  handlers.branches = () => [MAIN, branch('origin/feat', 'bbbb', { remote: true }), branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await bar('Repository', 'Pull…')
  const box = await dialog('Lấy về từ GitHub')
  const merging = ['Commit merged changes immediately', 'Include messages from commits being merged in merge commit', 'Create a new commit even if fast-forward is possible']
  expect(merging.map(name => off(box, 'checkbox', name))).toEqual([false, false, false])
  pick(box, 'Remote branch to pull', 'feat')
  tick(box, 'Rebase instead of merge')
  expect(merging.map(name => off(box, 'checkbox', name))).toEqual([true, true, true])
  box.getByText(/Đừng dùng nếu/)
  press(box, 'Pull')
  await waitFor(() => expect(args('pull')[0].how).toMatchObject({ remote: 'origin', branch: 'feat', rebase: true }))
})

test('đã cài sẵn lấy về thì rebase thì hộp Pull đánh dấu sẵn', async () => {
  handlers.rebases = ({ branch }) => branch === 'main'
  handlers.branches = () => [MAIN]
  render(<App />)
  fireEvent.click(await button('Pull'))
  expect(checked(await dialog('Lấy về từ GitHub'), 'Rebase instead of merge')).toBe(true)
})

test('remote vừa thêm chưa biết có nhánh nào: Refresh lấy danh sách rồi mở lại hộp Pull', async () => {
  handlers.remotes = () => [remote('hai'), remote('origin')]
  handlers.branches = () => [MAIN, branch('origin/main', 'aaaa', { remote: true }), ...(called('fetch').length ? [branch('hai/chính', 'cccc', { remote: true })] : [])]
  render(<App />)
  await menu('hai', 'Pull from hai…')
  const box = await dialog('Lấy về từ GitHub')
  box.getByText(/Bấm Refresh/)
  // Chưa biết gì thì đoán là nhánh cùng tên.
  expect(options(box, 'Remote branch to pull')).toEqual(['main'])
  press(box, 'Refresh')
  await waitFor(() => expect(args('fetch')).toEqual([{ repo: 'C:/a', how: { remote: 'hai', prune: false, tags: false, force: false } }]))
  await waitFor(async () => expect(options(await dialog('Lấy về từ GitHub'), 'Remote branch to pull')).toEqual(['chính']))
})

test('không ở nhánh nào thì Pull nói rõ, không mở hộp', async () => {
  handlers.status = () => status({ branch: null })
  render(<App />)
  fireEvent.click(await button('Pull'))
  expect((await screen.findByRole('alert')).textContent).toContain('Bạn không ở nhánh nào.')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Fetch mặc định hỏi mọi remote, muốn đè thẻ thì phải lấy thẻ', async () => {
  handlers.status = () => status({ behind: 2 })
  render(<App />)
  fireEvent.click(await button('Fetch'))
  const box = await dialog('Kiểm tra GitHub có gì mới')
  expect(box.queryByRole('combobox')).toBeNull()
  expect(off(box, 'checkbox', 'Overwrite Local Tags (--force)')).toBe(true)
  press(box, 'OK')
  await waitFor(() => expect(args('fetch')).toEqual([{ repo: 'C:/a', how: { remote: null, prune: false, tags: false, force: false } }]))
  await screen.findByText('Đã kiểm tra, có 2 bản ghi mới để lấy về')
})

test('Fetch riêng một remote, dọn nhánh đã mất, lấy và đè thẻ', async () => {
  handlers.remotes = () => [remote('hai'), remote('origin')]
  render(<App />)
  await bar('Repository', 'Fetch…')
  const box = await dialog('Kiểm tra GitHub có gì mới')
  tick(box, 'Fetch from all remotes')
  pick(box, 'Fetch from remote', 'hai')
  for (const name of ['Prune tracking branches no longer present on remote(s)', 'Fetch all tags', 'Overwrite Local Tags (--force)']) tick(box, name)
  press(box, 'OK')
  await waitFor(() => expect(args('fetch')).toEqual([{ repo: 'C:/a', how: { remote: 'hai', prune: true, tags: true, force: true } }]))
})

// ---- remote

test('kho chưa nối đi đâu: Push hỏi địa chỉ trước, thêm xong thì mở hộp Push', async () => {
  handlers.remotes = () => called('add_remote').length ? [remote('origin')] : []
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Thêm nơi chứa kho')
  expect(box.getByRole<HTMLInputElement>('textbox', { name: 'Remote name' }).value).toBe('origin')
  expect(off(box, 'button', 'OK')).toBe(true)
  fireEvent.change(box.getByRole('textbox', { name: 'URL / Path' }), { target: { value: ' https://github.com/a/origin.git ' } })
  press(box, 'OK')
  await waitFor(() => expect(args('add_remote')).toEqual([{ repo: 'C:/a', name: 'origin', url: 'https://github.com/a/origin.git' }]))
  await dialog('Gửi lên GitHub')
})

test('thêm remote bị từ chối thì báo ngay trong hộp, chữ đã gõ còn nguyên', async () => {
  handlers.add_remote = () => { throw 'error: remote origin already exists.' }
  render(<App />)
  await bar('Repository', 'Add Remote…')
  const box = await dialog('Thêm nơi chứa kho')
  // Đã có remote thì không đoán tên nữa.
  const name = box.getByRole<HTMLInputElement>('textbox', { name: 'Remote name' })
  expect(name.value).toBe('')
  fireEvent.change(name, { target: { value: 'origin' } })
  fireEvent.change(box.getByRole('textbox', { name: 'URL / Path' }), { target: { value: 'https://github.com/a/b.git' } })
  press(box, 'OK')
  expect((await box.findByRole('alert')).textContent).toContain('Tên này đã có rồi.')
  expect(name.value).toBe('origin')
})

test('cột trái hiện từng remote, kể cả chưa có nhánh nào; sửa tên thì không gửi lại địa chỉ', async () => {
  handlers.remotes = () => [remote('hai'), remote('origin')]
  handlers.branches = () => [MAIN, branch('origin/main', 'aaaa', { remote: true }), branch('cũ/x', 'bbbb', { remote: true })]
  render(<App />)
  await screen.findByRole('button', { name: 'hai' })
  // Nằm dưới tên remote rồi nên chỉ hiện phần còn lại.
  expect(screen.getByLabelText('origin/main').textContent).toBe('main')
  screen.getByText('cũ/x')
  await menu('hai', 'Edit hai…')
  const box = await dialog('Sửa hai')
  expect(box.getByRole<HTMLInputElement>('textbox', { name: 'URL / Path' }).value).toBe('https://github.com/a/hai.git')
  fireEvent.change(box.getByRole('textbox', { name: 'Remote name' }), { target: { value: 'ba' } })
  press(box, 'OK')
  await waitFor(() => expect(args('edit_remote')).toEqual([{ repo: 'C:/a', name: 'hai', new: 'ba', url: null }]))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await menu('Remotes', 'New Remote…')
  await dialog('Thêm nơi chứa kho')
})

test('bỏ remote thì hỏi lại, lấy về riêng một remote thì làm luôn', async () => {
  handlers.remotes = () => [remote('hai'), remote('origin')]
  render(<App />)
  await menu('hai', 'Fetch from hai')
  await waitFor(() => expect(args('fetch')).toEqual([{ repo: 'C:/a', how: { remote: 'hai', prune: false, tags: false, force: false } }]))
  await waitFor(async () => expect((await button('Push')).matches(':disabled')).toBe(false))
  await menu('hai', 'Push to hai…')
  expect((await dialog('Gửi lên GitHub')).getByRole<HTMLSelectElement>('combobox', { name: 'Push to repository' }).value).toBe('hai')
  fireEvent.click(await button('Cancel'))
  await menu('hai', 'Delete hai…')
  const box = await screen.findByRole('alertdialog', { name: 'Bỏ hai khỏi kho này?' })
  expect(called('delete_remote')).toEqual([])
  fireEvent.click([...box.querySelectorAll('button')].find(b => b.textContent === 'Delete')!)
  await waitFor(() => expect(args('delete_remote')).toEqual([{ repo: 'C:/a', name: 'hai' }]))
})

test('địa chỉ gắn với nhánh mà có mật khẩu thì không hiện mật khẩu ra', async () => {
  const url = 'https://toi:matkhau@github.com/ban/x.git'
  handlers.branches = () => [branch('main', 'aaaa', { current: true, ...linked(url, 'main') })]
  render(<App />)
  fireEvent.click(await button('Push'))
  const box = await dialog('Gửi lên GitHub')
  const where = box.getByRole<HTMLSelectElement>('combobox', { name: 'Push to repository' })
  expect([...where.options].map(o => o.text)).toEqual(['origin', 'https://github.com/ban/x.git'])
  // Git vẫn cần đúng địa chỉ ghi trong kho.
  fireEvent.click(box.getByRole('button', { name: 'Push' }))
  await waitFor(() => expect(args('push_to')[0].remote).toBe(url))
  await waitFor(async () => expect((await button('Push')).matches(':disabled')).toBe(false))
  await menu('main', 'Rename…')
  expect((await screen.findByRole('dialog')).textContent).toContain('https://github.com/ban/x.git/main vẫn giữ tên cũ')
})
