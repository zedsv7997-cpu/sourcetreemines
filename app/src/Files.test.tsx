import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from './App'
import { button, called, commit, dialog, file, handlers, status } from './App.test.helpers'

const list = () => within(screen.getByRole('listbox', { name: 'Changed files' }))
const rows = () => list().getAllByRole('option')
const row = (path: string) => rows().find(r => r.textContent!.startsWith(path))!
const click = (path: string, keys = {}) => fireEvent.click(row(path), keys)
const menu = async (path: string, ...items: string[]) => {
  fireEvent.contextMenu(row(path))
  for (const name of items) fireEvent.click(await screen.findByRole('menuitem', { name }))
}
const picked = () => rows().filter(r => r.getAttribute('aria-selected') === 'true').map(r => r.textContent)
const args = (cmd: string) => called(cmd).map(c => c.args)
const staged = { index: 'M', worktree: ' ' }
const untracked = { worktree: '?', untracked: true }
const off = async (name: string) => (await screen.findByRole('menuitem', { name })).getAttribute('aria-disabled') === 'true'
const open = async (...files: ReturnType<typeof file>[]) => {
  handlers.status = () => status({ files })
  render(<App />)
  await waitFor(() => expect(rows().length).toBe(files.length))
}

// ---- chọn nhiều tệp

test('Ctrl thêm bớt từng tệp, Shift chọn cả khoảng, nút Selected làm với mọi tệp đã chọn', async () => {
  await open(...['a', 'b', 'c', 'd'].map(f => file(f)))
  click('b')
  expect(picked()).toEqual(['b'])
  click('d', { ctrlKey: true })
  expect(picked()).toEqual(['b', 'd'])
  click('b', { ctrlKey: true })
  expect(picked()).toEqual(['d'])
  // Luôn còn một tệp để xem nội dung.
  click('d', { ctrlKey: true })
  expect(picked()).toEqual(['d'])
  click('a', { shiftKey: true })
  expect(picked()).toEqual(['a', 'b', 'c', 'd'])
  // Khoảng luôn tính từ tệp bấm lúc chưa giữ Shift.
  click('c', { shiftKey: true })
  expect(picked()).toEqual(['c', 'd'])
  fireEvent.click(await button('Stage Selected'))
  await waitFor(() => expect(args('stage')).toEqual([{ repo: 'C:/a', paths: ['c', 'd'] }]))
})

test('mỗi lần chỉ chọn trong một danh sách', async () => {
  await open(file('a'), file('b'), file('x', staged), file('y', staged))
  click('a')
  click('x', { ctrlKey: true })
  expect(picked()).toEqual(['x'])
  expect((await button('Stage Selected')).disabled).toBe(true)
  click('y', { shiftKey: true })
  expect(picked()).toEqual(['x', 'y'])
  fireEvent.click(await button('Unstage Selected'))
  await waitFor(() => expect(args('unstage')).toEqual([{ repo: 'C:/a', paths: ['x', 'y'] }]))
})

test('stage xong thì các tệp đã chọn vẫn được chọn ở danh sách kia', async () => {
  await open(file('a'), file('b'), file('c'))
  click('a')
  click('b', { ctrlKey: true })
  handlers.status = () => status({ files: [file('a', staged), file('b', staged), file('c')] })
  fireEvent.click(await button('Stage Selected'))
  await waitFor(async () => expect((await button('Unstage Selected')).matches(':disabled')).toBe(false))
  expect(picked()).toEqual(['a', 'b'])
})

test('bàn phím: mũi tên đi tiếp từ tệp vừa bấm, Shift và mũi tên chọn thêm, Ctrl+A chọn cả danh sách', async () => {
  await open(...['a', 'b', 'c', 'd'].map(f => file(f)), file('x', staged))
  const box = screen.getByRole('listbox', { name: 'Changed files' })
  click('a')
  click('b', { shiftKey: true })
  fireEvent.keyDown(box, { key: 'ArrowDown', shiftKey: true })
  expect(picked()).toEqual(['a', 'b', 'c'])
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(picked()).toEqual(['d'])
  fireEvent.keyDown(box, { key: 'a', ctrlKey: true })
  expect(picked()).toEqual(['a', 'b', 'c', 'd'])
})

test('chuột phải trong phần đã chọn thì làm với cả phần đó, ra ngoài thì chỉ tệp vừa bấm', async () => {
  await open(...['a', 'b', 'c'].map(f => file(f)))
  click('a')
  click('c', { ctrlKey: true })
  await menu('c', 'Stage Selected')
  await waitFor(() => expect(args('stage')).toEqual([{ repo: 'C:/a', paths: ['a', 'c'] }]))
  await waitFor(async () => expect((await button('Stage Selected')).matches(':disabled')).toBe(false))
  fireEvent.contextMenu(row('b'))
  expect(picked()).toEqual(['b'])
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Stage file' }))
  await waitFor(() => expect(args('stage')[1]).toEqual({ repo: 'C:/a', paths: ['b'] }))
})

test('bỏ thay đổi ở nhiều tệp đã chọn thì hỏi một lần cho tất cả', async () => {
  await open(...['a', 'b', 'c'].map(f => file(f)))
  click('a')
  click('b', { shiftKey: true })
  await menu('a', 'Discard…')
  const box = within(await screen.findByRole('alertdialog', { name: 'Discard changes in 2 files?' }))
  fireEvent.click(box.getByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(args('discard')).toEqual([{ repo: 'C:/a', paths: ['a', 'b'] }]))
})

// ---- danh sách dài

const many = (n: number, first: string, over = {}) => Array.from({ length: n }, (_, i) => file(`${first}${String(i).padStart(4, '0')}`, over))
/** Mọi dòng đang được vẽ, theo tên tệp. Không tìm bằng vai trò như ở trên vì nhiều dòng thì rất chậm. */
const drawn = () => new Map([...document.querySelectorAll<HTMLElement>('[role=option]')].map(r => [r.querySelector('[title] span')!.textContent, r]))
const chosen = () => [...drawn()].filter(([, r]) => r.ariaSelected === 'true').map(([path]) => path)
/** jsdom không có bố cục, nên tự đặt chỗ đã cuộn tới: `n` dòng của danh sách có `path` nằm phía trên khung nhìn. */
const scroll = (path: string, n: number) => {
  const box = drawn().get(path)!.parentElement!
  box.getBoundingClientRect = () => new DOMRect(0, -24 * n, 100, 0)
  fireEvent.scroll(box.parentElement!)
}

test('hàng nghìn tệp chỉ vẽ phần đang thấy, phím và nút vẫn làm với mọi tệp', async () => {
  handlers.status = () => status({ files: [...many(3000, 'x', staged), ...many(3000, 'a')] })
  render(<App />)
  await waitFor(() => expect(drawn().has('a0000')).toBe(true))
  expect(drawn().size).toBeLessThan(500)
  scroll('a0000', 2000)
  expect([drawn().has('a1000'), drawn().has('a2000'), drawn().has('a2060')]).toEqual([false, true, true])
  expect(drawn().size).toBeLessThan(500)
  // Dòng nào cũng nằm đúng chỗ của nó dù các dòng trước không được vẽ.
  const at = drawn().get('a2010')!
  expect([at.parentElement!.style.height, at.style.top]).toEqual([`${24 * 3000}px`, `${24 * 2010}px`])
  // Mũi tên đi từ tệp đang xem dù đã cuộn đi chỗ khác, và qua được danh sách kia.
  const list = screen.getByLabelText('Changed files'), press = (key: string) => { fireEvent.keyDown(list, { key }); return chosen() }
  fireEvent.click(at)
  scroll('a2010', 0)
  expect(drawn().has('a0100')).toBe(true)
  expect(press('ArrowDown')).toEqual(['a2011'])
  fireEvent.click(drawn().get('a0000')!)
  expect(press('ArrowUp')).toEqual(['x2999'])
  expect(press('ArrowDown')).toEqual(['a0000'])
  fireEvent.keyDown(list, { key: 'a', ctrlKey: true })
  fireEvent.click(screen.getByText('Stage Selected'))
  await waitFor(() => expect(args('stage')[0].paths.length).toBe(3000))
})

test('bản ghi có hàng nghìn tệp cũng chỉ vẽ phần đang thấy', async () => {
  handlers.log = () => [commit('aaaa')]
  handlers.commit_files = () => many(3000, 'a').map(({ path }) => ({ status: 'M', path, orig: null, id: 'aaaa' }))
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  const list = await screen.findByRole('listbox', { name: 'Files in this commit' })
  const names = () => [...list.querySelectorAll('[role=option]')].map(r => r.textContent)
  await waitFor(() => expect(names()).toContain('a0000'))
  expect(names().length).toBeLessThan(500)
  list.firstElementChild!.getBoundingClientRect = () => new DOMRect(0, -24 * 2900, 100, 0)
  fireEvent.scroll(list)
  expect(names()).toContain('a2950')
  expect(names()).not.toContain('a1000')
  fireEvent.keyDown(list, { key: 'ArrowDown' })
  await waitFor(() => expect(called('diff_commit').at(-1)!.args.file.path).toBe('a0001'))
})

// ---- đọc commit

const history = async () => {
  handlers.log = () => Array.from({ length: 30 }, (_, i) => commit(`id${i}`, [`id${i + 1}`]))
  handlers.commit_files = ({ id }) => ['a', 'b'].map(path => ({ status: 'M', path, orig: null, id }))
  const diff = (text: string) => ({ text: `@@ -0,0 +1 @@\n+${text}\n`, cut: false, hunks: [] })
  handlers.first_diff = ({ id, path }) => [{ status: 'M', path: path ?? 'a', orig: null, id }, diff(`${id} ${path ?? 'a'} sẵn`)]
  handlers.diff_commit = ({ file }) => diff(`${file.id} ${file.path} hỏi riêng`)
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  await screen.findByText('id0 a sẵn')
}
/** Quá ngưỡng coi là đang lướt. */
const pause = () => new Promise(r => setTimeout(r, 120))

test('mở commit thì diff của tệp hiện trước tới cùng danh sách, tệp khác mới phải hỏi', async () => {
  await history()
  expect(called('diff_commit')).toEqual([])
  expect(called('first_diff').at(-1)!.args).toEqual({ repo: 'C:/a', id: 'id0', path: null, order: 'UAMTDRC?' })
  await pause()
  fireEvent.click(await screen.findByRole('option', { name: /b$/ }))
  await screen.findByText('id0 b hỏi riêng')
  await pause()
  // Sang commit khác vẫn xem đúng tệp đó.
  fireEvent.click(screen.getByRole('option', { name: /tiêu đề id5/ }))
  await screen.findByText('id5 b sẵn')
  expect(called('diff_commit').length).toBe(1)
  // Không đọc trước được thì hỏi riêng, để có lỗi thì còn hiện ra.
  handlers.first_diff = () => { throw 'hỏng' }
  await pause()
  fireEvent.click(screen.getByRole('option', { name: /tiêu đề id7/ }))
  await screen.findByText('id7 b hỏi riêng')
})

test('giữ mũi tên lướt qua nhiều commit thì chỉ đọc commit dừng lại', async () => {
  await history()
  await pause()
  const before = called('commit_files').length
  const list = screen.getByRole('listbox', { name: 'Commit history' })
  for (let i = 0; i < 12; i++) fireEvent.keyDown(list, { key: 'ArrowDown' })
  await screen.findByText('id12 a sẵn')
  expect(called('commit_files').slice(before).map(c => c.args.id)).toEqual(['id1', 'id12'])
})

// ---- menu của tệp

test('mở tệp, hiện trong Explorer, chép đường dẫn', async () => {
  const writeText = vi.fn(async (_: string) => {})
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
  await open(file('thư mục/x.txt'), file('y.txt'))
  await menu('thư mục/x.txt', 'Open')
  await waitFor(() => expect(args('open_file')).toEqual([{ repo: 'C:/a', path: 'thư mục/x.txt' }]))
  await menu('thư mục/x.txt', 'Show in Explorer')
  await waitFor(() => expect(args('show_file')).toEqual([{ repo: 'C:/a', path: 'thư mục/x.txt' }]))
  await menu('thư mục/x.txt', 'Copy Path To Clipboard')
  await screen.findByText('Copied the path')
  click('y.txt', { ctrlKey: true })
  fireEvent.contextMenu(row('y.txt'))
  expect([await off('Open'), await off('Show in Explorer')]).toEqual([true, true])
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy Path To Clipboard' }))
  await waitFor(() => expect(writeText.mock.calls).toEqual([['C:\\a\\thư mục\\x.txt'], ['C:\\a\\thư mục\\x.txt\r\nC:\\a\\y.txt']]))
  vi.unstubAllGlobals()
})

test('tệp đã xóa thì không mở được; kho lồng bên trong chỉ mở được thư mục', async () => {
  await open(file('mất.txt', { worktree: 'D' }), file('bỏ.txt', { index: 'D', worktree: ' ' }), file('lồng/', { ...untracked, nested: true }))
  for (const path of ['mất.txt', 'bỏ.txt']) {
    fireEvent.contextMenu(row(path))
    expect([path, await off('Open'), await off('Show in Explorer')]).toEqual([path, true, true])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  }
  fireEvent.contextMenu(row('lồng/'))
  expect(await off('Open')).toBe(true)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Show in Explorer' }))
  await waitFor(() => expect(args('show_file')).toEqual([{ repo: 'C:/a', path: 'lồng' }]))
})

test('bỏ qua tệp: đúng tên, theo đuôi, cả thư mục, hoặc mẫu tự gõ', async () => {
  await open(file('ghi/sâu/x.log', untracked), file('ghi/y.tmp', untracked))
  const ignore = async (choose: (box: Awaited<ReturnType<typeof dialog>>) => void) => {
    const times = called('ignore').length
    choose(await dialog('Ignore 2 files?'))
    fireEvent.click(await button('Ignore'))
    await waitFor(() => expect(called('ignore').length).toBe(times + 1))
    await waitFor(async () => expect((await button('Stage Selected')).matches(':disabled')).toBe(false))
  }
  click('ghi/sâu/x.log')
  click('ghi/y.tmp', { ctrlKey: true })
  const ask = () => menu('ghi/y.tmp', 'Ignore…')
  const radio = (box: Awaited<ReturnType<typeof dialog>>, name: RegExp) => fireEvent.click(box.getByRole('radio', { name }))
  await ask()
  await ignore(() => {})
  await ask()
  await ignore(box => radio(box, /^Ignore all files with this extension/))
  await ask()
  await ignore(box => radio(box, /^Ignore everything beneath/))
  await ask()
  await ignore(box => {
    radio(box, /^Ignore custom pattern/)
    expect(box.getByRole<HTMLButtonElement>('button', { name: 'Ignore' }).disabled).toBe(true)
    fireEvent.change(box.getByRole('textbox'), { target: { value: ' ghi/**/*.log ' } })
  })
  expect(args('ignore').map(a => a.what)).toEqual([
    { by: 'paths', what: ['ghi/sâu/x.log', 'ghi/y.tmp'] }, { by: 'extensions', what: ['log', 'tmp'] }, { by: 'paths', what: ['ghi/'] }, { by: 'pattern', what: 'ghi/**/*.log' },
  ])
})

test('bỏ qua một tệp nằm sâu thì chọn được từng thư mục; tệp không có đuôi, nằm ở gốc thì hai lựa chọn đó bị mờ', async () => {
  await open(file('ghi/sâu/x.log', untracked), file('.env', untracked), file('đã.txt'))
  await menu('ghi/sâu/x.log', 'Ignore…')
  let box = await dialog('Ignore 1 file?')
  const folders = box.getByRole<HTMLSelectElement>('combobox')
  expect([...folders.options].map(o => o.value)).toEqual(['ghi/sâu/', 'ghi/'])
  // Chọn thư mục là chọn luôn dòng đó.
  fireEvent.change(folders, { target: { value: 'ghi/' } })
  fireEvent.click(box.getByRole('button', { name: 'Ignore' }))
  await waitFor(() => expect(args('ignore')[0].what).toEqual({ by: 'paths', what: ['ghi/'] }))
  await waitFor(async () => expect((await button('Stage All')).matches(':disabled')).toBe(false))
  await menu('.env', 'Ignore…')
  box = await dialog('Ignore 1 file?')
  const blocked = (name: RegExp) => box.getByRole('radio', { name }).getAttribute('aria-disabled')
  expect([blocked(/extension/), blocked(/beneath/)]).toEqual(['true', 'true'])
  fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.contextMenu(row('đã.txt'))
  expect([await off('Ignore…'), await off('Stop Tracking…')]).toEqual([true, false])
})

test('thôi theo dõi thì hỏi lại; tệp chưa được theo dõi thì không có gì để thôi', async () => {
  await open(file('a.txt'), file('mới.txt', untracked))
  fireEvent.contextMenu(row('mới.txt'))
  expect(await off('Stop Tracking…')).toBe(true)
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  await menu('a.txt', 'Stop Tracking…')
  const box = within(await screen.findByRole('alertdialog', { name: 'Stop tracking 1 file?' }))
  box.getByText('a.txt')
  fireEvent.click(box.getByRole('button', { name: 'Stop Tracking' }))
  await waitFor(() => expect(args('stop_tracking')).toEqual([{ repo: 'C:/a', paths: ['a.txt'] }]))
})

// ---- xung đột

const conflict = (path: string, index = 'U', worktree = 'U') => file(path, { index, worktree, conflict: true })

test('lấy nguyên một bên cho các tệp xung đột: nói rõ bên nào là gì và tệp nào sẽ bị xóa', async () => {
  const files = [conflict('a.txt'), conflict('chỉ họ có.txt', 'U', 'A'), conflict('mình xóa.txt', 'D', 'U')]
  handlers.status = () => status({ state: 'merge', files })
  render(<App />)
  await waitFor(() => expect(rows().length).toBe(3))
  click('a.txt')
  fireEvent.keyDown(screen.getByRole('listbox', { name: 'Changed files' }), { key: 'a', ctrlKey: true })
  const take = async (side: string) => {
    await menu('a.txt', 'Resolve Conflicts', `Resolve Using '${side}'`)
    return within(await screen.findByRole('alertdialog', { name: `Take '${side}' for 3 files?` }))
  }
  let box = await take('Mine')
  box.getByText(/'Mine' is the current branch, main\. 'Theirs' is the branch being merged\./)
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['a.txt', 'chỉ họ có.txt (the file is deleted)', 'mình xóa.txt (the file is deleted)'])
  fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(called('resolve')).toEqual([])
  box = await take('Theirs')
  expect(box.getAllByRole('listitem').map(l => l.textContent)).toEqual(['a.txt', 'chỉ họ có.txt', 'mình xóa.txt'])
  fireEvent.click(box.getByRole('button', { name: "Resolve Using 'Theirs'" }))
  await waitFor(() => expect(args('resolve')).toEqual([{ repo: 'C:/a', paths: ['a.txt', 'chỉ họ có.txt', 'mình xóa.txt'], side: 'theirs' }]))
})

test('đang viết lại nhánh thì Mine và Theirs đổi chỗ, hộp hỏi nói đúng như vậy', async () => {
  handlers.status = () => status({ branch: null, state: 'rebase', rebasing: 'feat', step: [1, 2], files: [conflict('a.txt')] })
  render(<App />)
  await screen.findAllByText('a.txt')
  await menu('a.txt', 'Resolve Conflicts', "Resolve Using 'Mine'")
  within(await screen.findByRole('alertdialog')).getByText(/'Mine' is the branch you are rebasing onto\. 'Theirs' is your own commit/)
})

test('nút Open ở dòng xung đột mở đúng tệp đó', async () => {
  handlers.status = () => status({ state: 'merge', files: [conflict('a.txt')] })
  render(<App />)
  fireEvent.click(await button('Open'))
  await waitFor(() => expect(args('open_file')).toEqual([{ repo: 'C:/a', path: 'a.txt' }]))
})
