import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { button, called, commit, file, handlers, press, status } from './App.test.helpers'

const BINARY = { text: 'diff --git a/x b/x\nBinary files a/x and b/x differ\n', cut: false, hunks: [] }
const bytes = (n: number) => new Uint8Array(n).buffer
let made: Blob[], freed: string[]
beforeEach(() => {
  made = []
  freed = []
  URL.createObjectURL = vi.fn((b: Blob) => { made.push(b); return `blob:${made.length}` }) as typeof URL.createObjectURL
  URL.revokeObjectURL = url => { freed.push(url) }
  handlers.diff_file = handlers.diff_commit = () => BINARY
  handlers.image_file = handlers.image_commit = ({ old }) => bytes(old ? 1024 : 4300)
})
const open = async (...files: ReturnType<typeof file>[]) => {
  handlers.status = () => status({ files })
  render(<App />)
  await button('Fetch')
}
const images = async () => {
  await screen.findAllByRole('figure')
  return screen.getAllByRole('figure').map(f => [f.textContent, within(f).queryByRole('img')?.getAttribute('src')])
}

test('ảnh đổi thì hiện bản cũ và bản mới cạnh nhau, kèm kích thước', async () => {
  await open(file('ảnh/Logo.PNG'))
  expect(await images()).toEqual([['Before1 kB', 'blob:1'], ['After4.2 kB', 'blob:2']])
  expect(called('image_file').map(c => [c.args.file.path, c.args.staged, c.args.old])).toEqual([['ảnh/Logo.PNG', false, true], ['ảnh/Logo.PNG', false, false]])
  const img = screen.getByRole('img', { name: 'After' })
  Object.defineProperties(img, { naturalWidth: { value: 120 }, naturalHeight: { value: 80 } })
  fireEvent.load(img)
  await screen.findByText('120 x 80, 4.2 kB')
})

test('ảnh mới hoặc ảnh bị xóa thì chỉ có một bản', async () => {
  handlers.image_file = ({ old }) => bytes(old ? 0 : 2048)
  await open(file('mới.jpg', { worktree: '?', untracked: true }))
  expect(await images()).toEqual([['After2 kB', 'blob:1']])
})

test('xung đột thì hai bản mang tên Mine và Theirs', async () => {
  await open(file('a.webp', { conflict: true, index: 'U', worktree: 'U' }))
  expect((await images()).map(i => i[0])).toEqual(['Mine1 kB', 'Theirs4.2 kB'])
})

test('SVG hiện ảnh mà vẫn còn từng dòng thay đổi và nút Stage hunk', async () => {
  handlers.diff_file = () => ({ text: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-<svg/>\n+<svg></svg>\n', cut: false, hunks: ['m'] })
  await open(file('a.svg'))
  expect((await images()).length).toBe(2)
  expect(made.map(b => b.type)).toEqual(['image/svg+xml', 'image/svg+xml'])
  await screen.findByText('<svg></svg>')
  await button('Stage hunk')
})

test('ảnh do Git LFS giữ thì vẫn hiện ảnh; bản nào chưa lấy về máy thì nói rõ', async () => {
  const kept = (oid: string) => `version https://git-lfs.github.com/spec/v1\noid sha256:${oid.repeat(64)}\nsize 4300\n`
  handlers.diff_file = () => ({
    text: `--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n version https://git-lfs.github.com/spec/v1\n-oid sha256:${'a'.repeat(64)}\n+oid sha256:${'b'.repeat(64)}\n size 4300\n`,
    cut: false, hunks: ['m'],
  })
  handlers.image_file = ({ old }) => old ? new TextEncoder().encode(kept('a')).buffer : bytes(4300)
  await open(file('a.png'))
  expect((await images()).map(i => i[0])).toEqual(['Before', 'After4.2 kB'])
  expect(screen.queryByText(/oid sha256/)).toBeNull()
  fireEvent.error(screen.getByRole('img', { name: 'Before' }))
  await screen.findByText('Git LFS keeps this image, and it is not on this computer yet.')
  expect(screen.queryByText('This image cannot be shown.')).toBeNull()
})

test('tệp nhị phân khác, hoặc ảnh lưu bằng chữ, thì không đọc ảnh', async () => {
  await open(file('a.zip'))
  await screen.findByText('Binary file, its changes cannot be shown.')
  expect(called('image_file')).toEqual([])
})

test('ảnh trong một bản ghi', async () => {
  handlers.log = () => [commit('aaaa1111')]
  handlers.commit_files = () => [{ status: 'M', path: 'a.png', orig: null, id: 'aaaa1111' }]
  await open()
  press('Ctrl+2')
  expect((await images()).length).toBe(2)
  expect(called('image_commit').map(c => [c.args.file.id, c.args.file.path, c.args.old])).toEqual([['aaaa1111', 'a.png', true], ['aaaa1111', 'a.png', false]])
})

test('không hiện được ảnh thì nói rõ', async () => {
  await open(file('a.png'))
  await images()
  fireEvent.error(screen.getByRole('img', { name: 'Before' }))
  await screen.findByText('This image cannot be shown.')
  expect(screen.getAllByText('This image cannot be shown.').length).toBe(1)
  // Sửa tệp rồi thì ảnh hiện lại được.
  press('F5')
  await waitFor(() => expect(made.length).toBe(4))
  await waitFor(() => expect(document.querySelector('img[alt="Before"]')!.getAttribute('src')).toBe('blob:3'))
  fireEvent.load(document.querySelector('img[alt="Before"]')!)
  await waitFor(() => expect(screen.queryByText('This image cannot be shown.')).toBeNull())
})

test('chuyển từ ảnh sang tệp khác thì giữ ảnh tới lúc đọc xong, không chớp câu "tệp nhị phân"', async () => {
  await open(file('a.png'), file('b.txt'))
  await images()
  let done = () => {}
  handlers.diff_file = () => new Promise(r => { done = () => r({ text: '@@ -0,0 +1 @@\n+chữ\n', cut: false, hunks: ['m'] }) })
  fireEvent.click(screen.getByRole('option', { name: /b.txt/ }))
  await waitFor(() => expect(called('diff_file').at(-1)!.args.file.path).toBe('b.txt'))
  await new Promise(r => setTimeout(r, 30))
  expect(screen.getAllByRole('figure').length).toBe(2)
  expect(screen.queryByText('Binary file, its changes cannot be shown.')).toBeNull()
  done()
  await screen.findByText('chữ')
  expect(screen.queryByRole('figure')).toBeNull()
})

test('ảnh quá lớn thì nói lý do', async () => {
  handlers.image_file = () => { throw 'BIG_IMAGE' }
  await open(file('a.png'))
  await screen.findByText('This image is larger than 20 MB, so it is not shown.')
})

test('làm mới thì thay ảnh và bỏ ảnh cũ khỏi bộ nhớ, sang tệp khác cũng vậy', async () => {
  await open(file('a.png'), file('b.txt'))
  await images()
  press('F5')
  await waitFor(async () => expect((await images()).map(i => i[1])).toEqual(['blob:3', 'blob:4']))
  expect(freed).toEqual(['blob:1', 'blob:2'])
  handlers.diff_file = () => ({ text: '', cut: false, hunks: [] })
  fireEvent.click(screen.getByRole('option', { name: /b.txt/ }))
  await waitFor(() => expect(freed).toEqual(['blob:1', 'blob:2', 'blob:3', 'blob:4']))
})
