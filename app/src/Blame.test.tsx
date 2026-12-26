import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { App } from './App'
import { button, called, commit, dialog, file, handlers, press, status } from './App.test.helpers'

const NEW = '0'.repeat(40)
const line = (id: string, author: string, text: string) => ({ id, author, text })
const LINES = [line('aaaa1111', 'Tôi', 'một'), line(NEW, 'Not Committed Yet', 'hai'), line('bbbb2222', 'Người Khác', '\tba  bốn')]
let copied: string[]
beforeEach(() => {
  copied = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text) } } })
  handlers.blame = () => ({ lines: LINES, cut: false })
  handlers.log = () => [commit('aaaa1111', ['bbbb2222']), commit('bbbb2222')]
  handlers.commit_files = ({ id }) => [{ status: 'M', path: 'a.txt', orig: null, id }, { status: 'D', path: 'mất.txt', orig: null, id }]
})
const open = async (...files: ReturnType<typeof file>[]) => {
  handlers.status = () => status({ files })
  render(<App />)
  await button('Fetch')
}
const blamed = async (path: string) => {
  fireEvent.contextMenu(within(screen.getByRole('listbox', { name: 'Changed files' })).getByRole('option', { name: new RegExp(path) }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Blame Selected…' }))
}
const rows = () => within(screen.getByRole('listbox', { name: 'Lines of the file' })).getAllByRole('option')
const cells = () => rows().map(r => [...r.children].map(c => c.textContent))
const picked = () => rows().flatMap((r, i) => r.getAttribute('aria-selected') === 'true' ? [i + 1] : [])
const blameFile = async () => {
  await open(file('src/a.txt'))
  await blamed('src/a.txt')
  await dialog('Blame: src/a.txt')
  await waitFor(() => rows())
}

test('mở từ menu của tệp: mỗi dòng có số dòng, người viết, mã bản ghi và nội dung', async () => {
  await blameFile()
  expect(called('blame').map(c => c.args)).toEqual([{ repo: 'C:/a', path: 'src/a.txt', id: null }])
  expect(screen.getAllByText(/^(Line|Author|Commit|Content)$/, { selector: '[role=dialog] *' }).map(e => e.textContent)).toEqual(['Line', 'Author', 'Commit', 'Content'])
  expect(cells()).toEqual([['1', 'Tôi', 'aaaa111', 'một'], ['2', 'Uncommitted changes', '', 'hai'], ['3', 'Người Khác', 'bbbb222', '\tba  bốn']])
})

test('Shift+Alt+B mở cho tệp đang chọn', async () => {
  await open(file('a.txt'))
  press('Shift+Alt+B')
  await dialog('Blame: a.txt')
})

test('không có gì để xem thì mục Blame mờ', async () => {
  const off = async (...files: ReturnType<typeof file>[]) => {
    await open(...files)
    const list = within(screen.getByRole('listbox', { name: 'Changed files' })).getAllByRole('option')
    fireEvent.click(list[0])
    if (list[1]) fireEvent.click(list[1], { ctrlKey: true })
    fireEvent.contextMenu(list[0])
    const item = await screen.findByRole('menuitem', { name: 'Blame Selected…' })
    const disabled = item.getAttribute('aria-disabled') === 'true'
    cleanup()
    return disabled
  }
  expect(await off(file('a'))).toBe(false)
  expect(await off(file('a', { index: 'A', worktree: ' ' }))).toBe(false)
  expect(await off(file('a'), file('b'))).toBe(true)
  expect(await off(file('a', { worktree: '?', untracked: true }))).toBe(true)
  expect(await off(file('a', { worktree: 'D' }))).toBe(true)
  expect(await off(file('phu', { nested: true }))).toBe(true)
})

test('xem tệp ở một bản ghi trong History, tệp đã bị xóa thì không', async () => {
  await open()
  press('Ctrl+2')
  const row = async (path: string) => (await screen.findAllByRole('option')).find(r => r.textContent!.startsWith(path))!
  await waitFor(async () => expect(await row('mất.txt')).toBeTruthy())
  fireEvent.contextMenu(await row('mất.txt'))
  expect((await screen.findByRole('menuitem', { name: 'Blame Selected…' })).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  fireEvent.contextMenu(await row('a.txt'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Blame Selected…' }))
  await dialog('Blame: a.txt')
  expect(called('blame').map(c => c.args)).toEqual([{ repo: 'C:/a', path: 'a.txt', id: 'aaaa1111' }])
  fireEvent.click(await button('Close'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  press('Shift+Alt+B')
  await dialog('Blame: a.txt')
})

test('chọn một hay nhiều dòng rồi chép, bằng phím hoặc chuột phải', async () => {
  await blameFile()
  fireEvent.click(rows()[1])
  expect(picked()).toEqual([2])
  fireEvent.click(rows()[2], { shiftKey: true })
  expect(picked()).toEqual([2, 3])
  fireEvent.keyDown(screen.getByRole('listbox', { name: 'Lines of the file' }), { key: 'c', ctrlKey: true })
  expect(copied).toEqual(['hai\r\n\tba  bốn'])
  fireEvent.contextMenu(rows()[0])
  expect(picked()).toEqual([1])
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }))
  await waitFor(() => expect(copied).toEqual(['hai\r\n\tba  bốn', 'một']))
  expect(screen.queryByRole('dialog')).not.toBeNull()
})

test('vừa mở là dùng được mũi tên và Ctrl+C, kể cả khi đọc lâu', async () => {
  handlers.blame = async () => { await new Promise(r => setTimeout(r, 60)); return { lines: LINES, cut: false } }
  await blameFile()
  const list = screen.getByRole('listbox', { name: 'Lines of the file' })
  await waitFor(() => expect(document.activeElement).toBe(list))
  fireEvent.keyDown(list, { key: 'ArrowDown' })
  fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true })
  expect(picked()).toEqual([2, 3])
  fireEvent.keyDown(list, { key: 'c', ctrlKey: true })
  expect(copied).toEqual(['hai\r\n\tba  bốn'])
})

test('từ một dòng sang bản ghi của nó trong History: bấm đúp hoặc View In Full Log', async () => {
  await blameFile()
  fireEvent.doubleClick(rows()[1])
  expect(screen.queryByRole('dialog')).not.toBeNull()
  fireEvent.contextMenu(rows()[1])
  expect((await screen.findByRole('menuitem', { name: 'View In Full Log' })).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  fireEvent.contextMenu(rows()[2])
  fireEvent.click(await screen.findByRole('menuitem', { name: 'View In Full Log' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.querySelector('[data-id=bbbb2222]')!.getAttribute('aria-selected')).toBe('true'))
})

test('tệp dài chỉ vẽ phần đang thấy', async () => {
  handlers.blame = () => ({ lines: Array.from({ length: 20_000 }, (_, i) => line('aaaa1111', 'Tôi', `dòng ${i + 1}`)), cut: false })
  await blameFile()
  expect(rows().length).toBeLessThan(500)
  const list = screen.getByRole('listbox', { name: 'Lines of the file' })
  Object.defineProperty(list, 'scrollTop', { configurable: true, value: 18 * 10_000 })
  fireEvent.scroll(list)
  await waitFor(() => expect(cells().map(c => c[0])).toContain('10001'))
  expect(rows().length).toBeLessThan(500)
})

test.each([
  ['tệp trống', { lines: [], cut: false }, 'This file has no lines of text.'],
  ['tệp nhị phân', { lines: [line('aaaa1111', 'Tôi', 'PNG\0\u0001')], cut: false }, 'This file has no lines of text.'],
  ['tệp quá dài', { lines: LINES, cut: true }, /^This file is too long/],
])('%s thì nói rõ', async (_, blame, says) => {
  handlers.blame = () => blame
  await open(file('src/a.txt'))
  await blamed('src/a.txt')
  await screen.findByText(says)
})

test('không xem được thì nói lý do ngay trong hộp', async () => {
  handlers.blame = () => { throw 'GONE\tsrc/a.txt' }
  await open(file('src/a.txt'))
  await blamed('src/a.txt')
  await (await dialog('Blame: src/a.txt')).findByText(/src\/a.txt is no longer on the disk/)
})
