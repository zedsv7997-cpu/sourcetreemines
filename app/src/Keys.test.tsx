import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, branch, button, called, calls, commit, file, handlers, press, status } from './App.test.helpers'

const tab = (name: string) => screen.queryByRole('button', { name })
const search = () => screen.queryByRole('textbox', { name: 'Tìm bản ghi theo nội dung, tác giả hoặc mã…' })
const message = () => screen.queryByLabelText('Nội dung bản ghi')
const open = async (...files: ReturnType<typeof file>[]) => {
  handlers.status = () => status({ files, upstream: 'origin/main' })
  handlers.log = () => [commit('aaaa')]
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  render(<App />)
  await button('Fetch')
}
/** Chờ đủ lâu để việc không được làm, nếu có, đã kịp chạy. */
const settle = () => new Promise(r => setTimeout(r, 30))

// ---- chữ trong menu

test('phím tắt ghi ở cuối mỗi mục như Sourcetree, còn tên mục giữ nguyên', async () => {
  await open(file('a'))
  const keys = async (menu: string) => {
    fireEvent.click(await screen.findByRole('menuitem', { name: menu }))
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem')
    const list = Object.fromEntries(items.map(i => [i.getAttribute('aria-label') ?? i.firstChild!.textContent, i.querySelector('[data-slot=dropdown-menu-shortcut]')?.textContent]))
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    return list
  }
  expect(await keys('File')).toMatchObject({
    'New tab': 'Ctrl+T', 'Add existing repo…': 'Ctrl+O', 'Clone repo…': 'Ctrl+N', 'Create repo…': undefined, 'Close tab a': 'Ctrl+W', Exit: 'Alt+F4',
  })
  expect(await keys('Edit')).toEqual({ Cut: 'Ctrl+X', Copy: 'Ctrl+C', Paste: 'Ctrl+V', 'Select All': 'Ctrl+A' })
  expect(await keys('View')).toEqual({
    'File Status': 'Ctrl+1', History: 'Ctrl+2', Search: 'Ctrl+3', 'Next Tab': 'Ctrl+Tab', 'Previous Tab': 'Shift+Ctrl+Tab', Refresh: 'F5',
  })
  expect(await keys('Repository')).toMatchObject({
    'Pull…': 'Shift+Ctrl+L', 'Push…': 'Shift+Ctrl+P', 'Fetch…': 'Shift+Ctrl+F', 'Create branch…': 'Shift+Ctrl+B', 'Create tag…': 'Shift+Ctrl+T',
    Merge: 'Shift+Ctrl+M', 'Stash…': 'Shift+Ctrl+S',
  })
  expect(await keys('Actions')).toMatchObject({ Commit: 'Shift+Ctrl+C', 'Discard…': 'Shift+Ctrl+R', Terminal: 'Shift+Alt+T' })
})

test('phím tắt không lẫn vào tên mục, máy đọc màn hình đọc riêng', async () => {
  await open()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Repository' }))
  expect((await screen.findByRole('menuitem', { name: 'Push…' })).getAttribute('aria-keyshortcuts')).toBe('Shift+Control+P')
})

// ---- bấm phím

test('Ctrl+1, 2, 3 chuyển giữa File Status, History và Search, kể cả khi đang gõ hoặc bàn phím gõ số ra chữ khác', async () => {
  await open()
  message()!.focus()
  press('Ctrl+2')
  await waitFor(() => expect(message()).toBeNull())
  expect(search()).not.toBe(document.activeElement)
  press('Ctrl+3')
  await waitFor(() => expect(search()).toBe(document.activeElement))
  press('Ctrl+1', { key: 'ă' })
  await waitFor(() => expect(message()).not.toBeNull())
})

test.each([
  ['Shift+Ctrl+P', 'dialog', 'Push'], ['Shift+Ctrl+L', 'dialog', 'Pull'], ['Shift+Ctrl+F', 'dialog', 'OK'], ['Shift+Ctrl+B', 'dialog', 'Create branch'],
  ['Shift+Ctrl+T', 'dialog', 'Create tag'], ['Shift+Ctrl+S', 'dialog', 'Stash'], ['Shift+Ctrl+R', 'alertdialog', 'Discard'],
])('%s mở hộp thoại như khi bấm nút', async (keys, role, run) => {
  await open(file('a'))
  press(keys)
  within(await screen.findByRole(role)).getByRole('button', { name: run })
})

test('Shift+Ctrl+C đưa con trỏ vào ô nội dung bản ghi, Shift+Alt+T mở cửa sổ lệnh', async () => {
  await open(file('a'))
  press('Ctrl+2')
  await waitFor(() => expect(search()).not.toBeNull())
  press('Shift+Ctrl+C')
  await waitFor(() => expect(message()).toBe(document.activeElement))
  press('Shift+Alt+T')
  await waitFor(() => expect(called('open_terminal').map(c => c.args)).toEqual([{ repo: 'C:/a' }]))
})

test('Shift+Ctrl+M mở danh sách nhánh để gộp', async () => {
  await open()
  press('Shift+Ctrl+M')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'feat' }))
  await waitFor(() => expect(called('merge').map(c => c.args.branch)).toEqual(['feat']))
})

test('Ctrl+N mở trang Clone ở New tab', async () => {
  await open()
  press('Ctrl+N')
  await screen.findByRole('heading', { name: 'Clone' })
})

test('Ctrl+O chọn thư mục kho để thêm', async () => {
  await open()
  press('Ctrl+O')
  await waitFor(() => expect(calls.some(c => c.cmd === 'plugin:dialog|open')).toBe(true))
})

test('Ctrl+Tab đi vòng qua các tab, kể cả New tab', async () => {
  await open()
  const at = async (path: string | null) => {
    if (path) await waitFor(() => expect(called('status').at(-1)!.args.repo).toBe(path))
    else await screen.findByRole('heading', { name: 'Local repositories' })
    await settle()
  }
  await at('C:/a')
  press('Ctrl+Tab')
  await at('C:/b')
  press('Ctrl+Tab')
  await at('C:/a')
  press('Shift+Ctrl+Tab')
  await at('C:/b')
  press('Ctrl+T')
  await at(null)
  press('Ctrl+Tab')
  await at('C:/a')
  press('Shift+Ctrl+Tab')
  await at(null)
  press('Ctrl+W')
  await at('C:/b')
  expect(tab('New tab')).toBeNull()
})

// ---- lúc không được chạy

test('mục đang mờ thì phím của nó cũng không chạy', async () => {
  handlers.status = () => status({ oid: null })
  render(<App />)
  await button('Fetch')
  for (const keys of ['Shift+Ctrl+P', 'Shift+Ctrl+B', 'Shift+Ctrl+S', 'Shift+Ctrl+R', 'Shift+Ctrl+M']) press(keys)
  await settle()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('menu')).toBeNull()
})

test('đang có hộp thoại, menu hoặc giữ phím thì phím tắt không chạy', async () => {
  await open(file('a'))
  press('Shift+Ctrl+P', { repeat: true })
  await settle()
  expect(screen.queryByRole('dialog')).toBeNull()
  for (const [keys, role] of [['Shift+Ctrl+F', 'dialog'], ['Shift+Ctrl+R', 'alertdialog']]) {
    press(keys)
    await screen.findByRole(role)
    press('Shift+Ctrl+P')
    press('Ctrl+2')
    await settle()
    expect(screen.queryAllByRole('dialog').length + screen.queryAllByRole('alertdialog').length).toBe(1)
    fireEvent.keyDown(screen.getByRole(role), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole(role)).toBeNull())
    expect(message()).not.toBeNull()
  }
  fireEvent.click(await screen.findByRole('menuitem', { name: 'View' }))
  await screen.findByRole('menu')
  press('Shift+Ctrl+P')
  await settle()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('đang làm việc khác thì phím tắt không chen vào', async () => {
  let done = () => {}
  handlers.stage = () => new Promise<void>(r => { done = r })
  await open(file('a'))
  fireEvent.click(await button('Stage All'))
  await waitFor(() => expect(called('stage').length).toBe(1))
  press('Shift+Ctrl+P')
  press('Ctrl+2')
  await settle()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(message()).not.toBeNull()
  done()
  await waitFor(() => expect(document.querySelector('fieldset:disabled')).toBeNull())
  press('Shift+Ctrl+P')
  await screen.findByRole('dialog')
})

test('cắt, chép, dán và Alt+F4 để ô nhập và Windows tự làm', async () => {
  await open()
  for (const keys of ['Ctrl+X', 'Ctrl+C', 'Ctrl+V', 'Ctrl+A', 'Alt+F4']) expect([keys, press(keys)]).toEqual([keys, true])
  expect(press('Ctrl+2')).toBe(false)
})

// ---- với các tệp đang chọn

test('phím cộng, trừ và Shift+Ctrl+O làm với các tệp đang chọn, và ghi trong menu của tệp', async () => {
  await open(file('a'), file('b'), file('c'), file('d', { index: 'M', worktree: ' ' }))
  const row = (path: string) => screen.getAllByRole('option').find(r => r.textContent!.startsWith(path))!
  fireEvent.click(row('a'))
  press('Shift+Ctrl+O')
  await waitFor(() => expect(called('open_file').map(c => c.args.path)).toEqual(['a']))
  fireEvent.click(row('c'), { ctrlKey: true })
  press('Shift+Ctrl+Plus')
  await waitFor(() => expect(called('stage').map(c => c.args.paths)).toEqual([['a', 'c']]))
  await waitFor(() => expect(document.querySelector('fieldset:disabled')).toBeNull())
  fireEvent.click(row('d'))
  press('Shift+Ctrl+Minus', { key: '-', code: 'NumpadSubtract' })
  await waitFor(() => expect(called('unstage').map(c => c.args.paths)).toEqual([['d']]))
  await waitFor(() => expect(document.querySelector('fieldset:disabled')).toBeNull())
  fireEvent.contextMenu(row('d'))
  expect((await screen.findByRole('menuitem', { name: 'Unstage file' })).textContent).toBe('Unstage fileShift+Ctrl+Minus')
  expect(screen.getByRole('menuitem', { name: 'Open' }).textContent).toBe('OpenShift+Ctrl+O')
})

test('chọn trong menu vẫn chạy như cũ', async () => {
  await open()
  await bar('View', 'History')
  await waitFor(() => expect(search()).not.toBeNull())
})
