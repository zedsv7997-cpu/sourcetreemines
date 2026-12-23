import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { App } from './App'

type Handler = (args: Record<string, any>) => unknown
let handlers: Record<string, Handler>
let calls: { cmd: string; args: Record<string, any> }[]

const file = (path: string, over = {}) => ({ path, orig: null, index: ' ', worktree: 'M', untracked: false, conflict: false, ...over })
const status = (over = {}) => ({ branch: 'main', oid: 'aaaa', upstream: null, ahead: 0, behind: 0, files: [], state: null, mergeMsg: null, ...over })
const called = (cmd: string) => calls.filter(c => c.cmd === cmd)

beforeEach(() => {
  calls = []
  handlers = {
    repos: () => ({ repos: ['C:/a', 'C:/b'], last: 'C:/a' }),
    open_repo: ({ path }) => path,
    status: () => status(),
    log: () => [], branches: () => [], stashes: () => [],
    account: () => ({ needed: true, username: 'toi' }),
    account_hint: () => false,
    diff_file: () => ({ text: '', cut: false }),
    list_accounts: () => ['toi', 'khac'],
  }
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: args as Record<string, any> })
    return handlers[cmd]?.(args as Record<string, any>) ?? null
  })
})
afterEach(() => { cleanup(); clearMocks() })

test('đổi repo nhanh không hiện dữ liệu cũ', async () => {
  let release = () => {}
  handlers.status = ({ repo }) => repo === 'C:/a'
    ? new Promise(r => { release = () => r(status({ files: [file('của-a.txt')] })) })
    : status({ files: [file('của-b.txt')] })
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Repo'), { target: { value: 'C:/b' } })
  await screen.findByText('của-b.txt')
  release()
  await new Promise(r => setTimeout(r, 50))
  expect(screen.queryByText('của-a.txt')).toBeNull()
  expect(screen.getByText('của-b.txt')).toBeTruthy()
})

test('commit lỗi giữ nội dung, commit được thì xóa', async () => {
  handlers.status = () => status({ files: [file('x.txt', { index: 'M', worktree: ' ' })] })
  handlers.commit = () => { throw 'lint hỏng' }
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung commit')
  fireEvent.change(box, { target: { value: 'sửa x' } })
  fireEvent.click(screen.getByText('Commit vào main'))
  await screen.findByText('lint hỏng')
  expect(box.value).toBe('sửa x')
  handlers.commit = () => null
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  fireEvent.click(screen.getByText('Commit vào main'))
  await waitFor(() => expect(box.value).toBe(''))
  expect(called('commit')[1].args).toEqual({ repo: 'C:/a', message: 'sửa x', amend: false })
})

test('push khi chưa có tài khoản mở hộp chọn, chọn xong mới push', async () => {
  handlers.account = () => ({ needed: true, username: null })
  render(<App />)
  fireEvent.click(await screen.findByText('Push'))
  fireEvent.click(await screen.findByText('khac'))
  await waitFor(() => expect(called('push').length).toBe(1))
  expect(called('set_account')[0].args).toEqual({ repo: 'C:/a', username: 'khac' })
  expect(calls.findIndex(c => c.cmd === 'set_account')).toBeLessThan(calls.findIndex(c => c.cmd === 'push'))
})

test('chọn nhầm tài khoản: báo lỗi trong hộp, không push', async () => {
  handlers.account = () => ({ needed: true, username: null })
  handlers.set_account = () => { throw 'remote: Repository not found.' }
  render(<App />)
  fireEvent.click(await screen.findByText('Push'))
  fireEvent.click(await screen.findByText('khac'))
  await within(screen.getByRole('dialog')).findByText('remote: Repository not found.')
  expect(called('push')).toEqual([])
})

test('lỗi do sai tài khoản có nút đổi tài khoản', async () => {
  handlers.push = () => { throw 'error: 403' }
  handlers.account_hint = () => true
  render(<App />)
  fireEvent.click(await screen.findByText('Push'))
  fireEvent.click(await screen.findByText('Đổi tài khoản'))
  await screen.findByText('khac')
})

test('bỏ thay đổi phải xác nhận', async () => {
  handlers.status = () => status({ files: [file('sửa.txt'), file('mới.txt', { worktree: '?', untracked: true })] })
  render(<App />)
  fireEvent.click(await screen.findByText('Bỏ thay đổi…'))
  const dialog = within(screen.getByRole('dialog'))
  dialog.getByText('mới.txt (xóa hẳn file)')
  expect(document.activeElement?.textContent).toBe('Đóng')
  fireEvent.click(dialog.getByText('Đóng'))
  expect(called('discard')).toEqual([])
  fireEvent.click(screen.getByText('Bỏ thay đổi…'))
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Bỏ thay đổi'))
  await waitFor(() => expect(called('discard')[0].args.paths).toEqual(['sửa.txt', 'mới.txt']))
})

test('amend commit đã push có cảnh báo', async () => {
  handlers.last_commit = () => ({ message: 'cũ', pushed: true })
  render(<App />)
  fireEvent.click(await screen.findByLabelText(/Amend/))
  await screen.findByText(/đã được push/)
  expect(screen.getByLabelText<HTMLTextAreaElement>('Nội dung commit').value).toBe('cũ')
})

test('đang merge dở: điền sẵn nội dung, còn xung đột thì chưa commit được', async () => {
  handlers.status = () => status({ state: 'merge', mergeMsg: "Merge branch 'b'", files: [file('x.txt', { conflict: true })] })
  render(<App />)
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung commit')
  expect(box.value).toBe("Merge branch 'b'")
  expect(screen.getByText<HTMLButtonElement>('Commit vào main').disabled).toBe(true)
  screen.getByText('Hủy merge')
})

test('làm mới khi cửa sổ được chọn lại', async () => {
  render(<App />)
  await screen.findByText('Push')
  const before = called('status').length
  fireEvent.focus(window)
  await waitFor(() => expect(called('status').length).toBe(before + 1))
})

test('không có Git thì hiện hướng dẫn', async () => {
  handlers.status = () => { throw 'GIT_NOT_FOUND' }
  render(<App />)
  await screen.findByText('Không tìm thấy Git trên máy')
})

