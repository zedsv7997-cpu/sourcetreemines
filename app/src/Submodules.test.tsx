import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, branch, button, called, dialog, handlers, menu } from './App.test.helpers'

const args = (cmd: string) => called(cmd).map(c => c.args)
type Box = Awaited<ReturnType<typeof dialog>>
const click = (box: Box, name: string) => fireEvent.click(box.getByRole('button', { name }))
const type = (box: Box, name: string, value: string) => fireEvent.change(box.getByRole('textbox', { name }), { target: { value } })
const value = (box: Box, name: string) => box.getByRole<HTMLInputElement>('textbox', { name }).value
const ticked = (box: Box, name: string) => box.getByRole('checkbox', { name }).getAttribute('aria-checked') === 'true'

const OPEN = { path: 'nhom/phu', url: 'https://github.com/a/phu.git', open: true }
const CLOSED = { path: 'moi', url: '../moi', open: false }

test('nhóm Submodules chỉ có khi kho có kho con; bấm đúp thì mở trong tab riêng', async () => {
  const { unmount } = render(<App />)
  await screen.findByText('Stashes')
  expect(screen.queryByText('Submodules')).toBeNull()
  unmount()

  handlers.submodules = () => [OPEN, CLOSED]
  render(<App />)
  fireEvent.doubleClick(await screen.findByText('nhom/phu'))
  await waitFor(() => expect(args('open_repo')).toEqual([{ path: 'C:/a/nhom/phu' }]))
  expect(called('update_submodule')).toEqual([])
  await button('Close tab phu')
})

test('kho con chưa có trên máy thì lấy về rồi mới mở, lấy không được thì không mở', async () => {
  handlers.submodules = () => [OPEN, CLOSED]
  handlers.update_submodule = () => { throw 'fatal: remote error: upload-pack: not our ref abc' }
  render(<App />)
  await menu('moi', 'Open')
  await screen.findByText('The place that holds the submodule does not have the commit this repo needs. Whoever made that commit may not have pushed it yet.')
  expect(called('open_repo')).toEqual([])
  handlers.update_submodule = () => null
  await menu('moi', 'Open')
  await waitFor(() => expect(args('open_repo')).toEqual([{ path: 'C:/a/moi' }]))
  expect(args('update_submodule')).toEqual([{ repo: 'C:/a', path: 'moi' }, { repo: 'C:/a', path: 'moi' }])
})

test('cập nhật, đổi địa chỉ và xóa từ menu chuột phải', async () => {
  handlers.submodules = () => [OPEN]
  render(<App />)
  await menu('nhom/phu', 'Update')
  await waitFor(() => expect(args('update_submodule')).toEqual([{ repo: 'C:/a', path: 'nhom/phu' }]))
  await screen.findByText('Updated submodule nhom/phu')

  await menu('nhom/phu', 'Change source URL…')
  const box = await dialog('Change the address of submodule nhom/phu')
  expect(value(box, 'Source URL')).toBe(OPEN.url)
  expect(box.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(true)
  handlers.set_submodule_url = () => { throw 'URL_SECRET' }
  type(box, 'Source URL', ' https://example.com/x ')
  click(box, 'OK')
  await box.findByText(/contains a password/)
  handlers.set_submodule_url = () => null
  click(box, 'OK')
  await screen.findByText('Changed the address of submodule nhom/phu')
  expect(args('set_submodule_url').at(-1)).toEqual({ repo: 'C:/a', path: 'nhom/phu', url: 'https://example.com/x' })
  expect(screen.queryByRole('dialog')).toBeNull()

  await menu('nhom/phu', 'Delete…')
  await screen.findByRole('alertdialog', { name: 'Delete submodule nhom/phu?' })
  expect(called('remove_submodule')).toEqual([])
  handlers.remove_submodule = () => { throw 'error: the following file has local modifications:\n    nhom/phu' }
  fireEvent.click(await button('Delete'))
  await screen.findByText(/The submodule still has uncommitted changes/)
  expect(args('remove_submodule')).toEqual([{ repo: 'C:/a', path: 'nhom/phu' }])
})

test('Add Submodule: tên thư mục tự điền theo địa chỉ, chọn thư mục trong kho thì đặt vào đó', async () => {
  handlers.submodules = () => [OPEN]
  render(<App />)
  await menu('Submodules', 'New Submodule…')
  fireEvent.click((await dialog('Add submodule')).getByRole('button', { name: 'Cancel' }))
  await bar('Repository', 'Add Submodule…')
  const box = await dialog('Add submodule')
  const run = box.getByRole<HTMLButtonElement>('button', { name: 'Add Submodule' })
  expect([run.disabled, ticked(box, 'Recurse submodules')]).toEqual([true, true])
  type(box, 'Source Path / URL', 'https://github.com/a/thu-vien.git/')
  expect(value(box, 'Local Relative Path')).toBe('thu-vien')
  const browse = (nth: number, path: string) => {
    handlers['plugin:dialog|open'] = () => path
    fireEvent.click(box.getAllByRole('button', { name: 'Browse…' })[nth])
  }
  browse(1, 'c:\\a\\nhom')
  await waitFor(() => expect(value(box, 'Local Relative Path')).toBe('nhom/thu-vien'))
  // Ở ngoài kho thì để nguyên, phần Rust báo lỗi.
  browse(1, 'C:\\ab')
  await waitFor(() => expect(value(box, 'Local Relative Path')).toBe('C:/ab/thu-vien'))
  handlers.add_submodule = ({ path }) => { throw `BAD_NAME\t${path}` }
  click(box, 'Add Submodule')
  await box.findByText('Invalid name: C:/ab/thu-vien')
  browse(0, 'D:\\khac')
  await waitFor(() => expect(value(box, 'Source Path / URL')).toBe('D:\\khac'))
  type(box, 'Local Relative Path', ' libs/khac ')
  type(box, 'Source branch', ' ban-1 ')
  fireEvent.click(box.getByRole('checkbox', { name: 'Recurse submodules' }))
  handlers.add_submodule = () => null
  click(box, 'Add Submodule')
  await screen.findByText('Added submodule libs/khac')
  expect(args('add_submodule').at(-1)).toEqual({ repo: 'C:/a', url: 'D:\\khac', path: 'libs/khac', branch: 'ban-1', inside: false })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Clone lấy luôn các kho con, bỏ đánh dấu thì thôi', async () => {
  handlers.open_repo = ({ path }) => path.replaceAll('\\', '/')
  handlers.submodules = ({ repo }) => repo === 'C:/x/moi' ? [CLOSED] : []
  const clone = async (inside: boolean) => {
    await bar('File', 'Clone repo…')
    fireEvent.click(await button('Advanced Options'))
    const box = within(await screen.findByRole('main'))
    expect(ticked(box, 'Recurse submodules')).toBe(true)
    if (!inside) fireEvent.click(box.getByRole('checkbox', { name: 'Recurse submodules' }))
    type(box, 'Source Path / URL', 'https://example.com/moi')
    type(box, 'Destination Path', 'C:\\x\\moi')
    click(box, 'Clone')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Clone' })).toBeNull())
  }
  render(<App />)
  await clone(false)
  await button('Close tab moi')
  await screen.findByText('Submodules')
  expect(called('update_submodule')).toEqual([])
  await clone(true)
  await waitFor(() => expect(args('update_submodule')).toEqual([{ repo: 'C:/x/moi', path: null }]))
  await screen.findByText('Updated the submodules')
})

test('chuyển nhánh xong mà kho con không theo được thì nói rõ là nhánh đã chuyển', async () => {
  handlers.submodules = () => [OPEN]
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  handlers.checkout = () => { throw 'SUB_LEFT\tnhom/phu' }
  render(<App />)
  fireEvent.doubleClick(await screen.findByText('feat'))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Switched to feat')
  expect(alert.textContent).toContain('Submodule nhom/phu did not move along')
})

test('đang có kho con mở thì việc trên máy cũng có thể phải tải, nên dừng được', async () => {
  handlers.submodules = () => [OPEN]
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  let done = () => {}
  handlers.checkout = () => new Promise<null>(resolve => { done = () => resolve(null) })
  render(<App />)
  fireEvent.doubleClick(await screen.findByText('feat'))
  // Việc chưa xong sau 800ms mới có nút này, sát với thời gian chờ mặc định.
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }, { timeout: 3000 }))
  expect(called('cancel').length).toBe(1)
  done()
  await screen.findByText('Switched to feat')
})
