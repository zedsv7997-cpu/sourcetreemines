import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, called, dialog, file, handlers, menu, remote, status } from './App.test.helpers'

const args = (cmd: string) => called(cmd).map(c => c.args)
/** Các mục trong menu con Git LFS bấm được hay không. */
const open = async () => {
  await bar('Repository', 'Git LFS')
  await screen.findByRole('menuitem', { name: 'Initialise Repository' })
}
const off = (name: string) => screen.getByRole('menuitem', { name }).getAttribute('aria-disabled') === 'true'
const choose = async (...path: string[]) => {
  await open()
  for (const name of path) fireEvent.click(await screen.findByRole('menuitem', { name }))
}
const CONTENT = ['Pull LFS Content', 'Fetch LFS Content', 'Checkout LFS Content', 'Prune LFS Content']

test('chưa bật thì chỉ bật được; bật xong thì chọn luôn loại tệp cần theo dõi', async () => {
  handlers.lfs_patterns = () => []
  handlers.lfs_init = () => { handlers.lfs_ready = () => true }
  render(<App />)
  await screen.findByText('Stashes')
  await open()
  expect(['Track / untrack files…', ...CONTENT].map(off)).toEqual([true, true, true, true, true])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Initialise Repository' }))
  const box = await dialog('Start using Git LFS')
  expect(called('lfs_init')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Start Using Git LFS' }))
  const track = await dialog('File types kept by Git LFS')
  expect(args('lfs_init')).toEqual([{ repo: 'C:/a' }])
  await track.findByText('No file types yet.')
  fireEvent.click(track.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await open()
  expect(off('Initialise Repository')).toBe(true)
  expect(off('Track / untrack files…')).toBe(false)
})

test('thêm và bỏ loại tệp, lỗi hiện tại chỗ', async () => {
  let list = ['*.psd', 'a b.zip']
  handlers.lfs_ready = () => true
  handlers.lfs_patterns = () => list
  handlers.lfs_track = ({ patterns }) => { list = [...list, ...patterns] }
  handlers.lfs_untrack = ({ pattern }) => { list = list.filter(p => p !== pattern) }
  render(<App />)
  await screen.findByText('Stashes')
  await choose('Track / untrack files…')
  const box = await dialog('File types kept by Git LFS')
  fireEvent.click(await box.findByRole('button', { name: 'Remove a b.zip' }))
  await waitFor(() => expect(box.queryByText('a b.zip')).toBeNull())
  expect(args('lfs_untrack')).toEqual([{ repo: 'C:/a', pattern: 'a b.zip' }])
  const add = box.getByRole<HTMLButtonElement>('button', { name: 'Add' })
  expect(add.disabled).toBe(true)
  const input = box.getByRole<HTMLInputElement>('textbox')
  fireEvent.change(input, { target: { value: ' *.mp4 ' } })
  fireEvent.click(add)
  await box.findByText('*.mp4')
  expect(args('lfs_track')).toEqual([{ repo: 'C:/a', patterns: ['*.mp4'] }])
  expect(input.value).toBe('')
  handlers.lfs_track = () => { throw 'LINKED\t.gitattributes' }
  fireEvent.change(input, { target: { value: '*.x' } })
  fireEvent.click(add)
  await box.findByText(/^\.gitattributes is a link/)
  expect(input.value).toBe('*.x')
  // Đóng hộp thì tải lại, vì .gitattributes và các tệp khớp mẫu đã hiện là thay đổi.
  const before = called('status').length
  fireEvent.click(box.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(called('status').length).toBeGreaterThan(before))
})

test('lấy về, đặt vào kho và dọn tệp lớn; nhiều nơi chứa thì phải chọn', async () => {
  handlers.lfs_ready = () => true
  const { unmount } = render(<App />)
  await screen.findByText('Stashes')
  for (const [name, what, done] of [
    ['Pull LFS Content', 'pull', 'Pulled the large files'], ['Fetch LFS Content', 'fetch', 'Fetched the large files'],
    ['Checkout LFS Content', 'checkout', 'Put the large files in place'], ['Prune LFS Content', 'prune', 'Pruned old large files on this computer'],
  ]) {
    await choose(name)
    await screen.findByText(done)
    expect(args('lfs_content').at(-1)).toEqual({ repo: 'C:/a', what, remote: null })
  }
  unmount()

  handlers.remotes = () => [remote('origin'), remote('khac')]
  render(<App />)
  await screen.findByText('Stashes')
  await choose('Fetch LFS Content', 'khac')
  await waitFor(() => expect(args('lfs_content').at(-1)).toEqual({ repo: 'C:/a', what: 'fetch', remote: 'khac' }))
})

test('chuột phải vào tệp để giao cả loại tệp đó cho Git LFS', async () => {
  handlers.lfs_ready = () => true
  handlers.status = () => status({ files: [file('ảnh/a.PSD'), file('b.zip'), file('Makefile'), file('.env')] })
  render(<App />)
  await menu('ảnh/a.PSD', 'Track file type in Git LFS')
  await waitFor(() => expect(args('lfs_track')).toEqual([{ repo: 'C:/a', patterns: ['*.PSD'] }]))
  await screen.findByText('Tracked *.PSD in Git LFS')
  // Không có phần mở rộng thì không biết là loại gì.
  for (const name of ['Makefile', '.env']) {
    await menu(name)
    expect(off('Track file type in Git LFS')).toBe(true)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  }
})
