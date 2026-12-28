/** Phần dùng chung của các test giao diện: IPC giả và cách bấm từng chỗ. */
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

type Handler = (args: Record<string, any>) => unknown
/** Trả lời của phần Rust cho từng lệnh, mỗi test tự đổi. */
export let handlers: Record<string, Handler>
export const calls: { cmd: string; args: Record<string, any> }[] = []

/** 23/12/2026 08:00 giờ Việt Nam. */
export const WHEN = Date.parse('2026-12-23T08:00:00+07:00') / 1000
export const file = (path: string, over = {}) => ({ path, orig: null, index: ' ', worktree: 'M', untracked: false, conflict: false, nested: false, ...over })
export const status = (over = {}) => ({
  branch: 'main', oid: 'aaaa', upstream: null, ahead: 0, behind: 0, files: [], state: null, mergeMsg: null, rebasing: null, step: null, ...over,
})
/** `upstream` và `target` là [remote, tên nhánh ở đó]. */
export const branch = (name: string, id: string, over = {}) => ({ name, id, remote: false, current: false, upstream: null, target: null, ...over })
export const remote = (name: string, url = `https://github.com/a/${name}.git`) => ({ name, url, push: [url] })
export const commit = (id: string, parents: string[] = [], over = {}) => ({ id, parents, author: 'Tôi', email: 'toi@example.com', date: WHEN, refs: [], subject: `tiêu đề ${id}`, body: '', ...over })
export const called = (cmd: string) => calls.filter(c => c.cmd === cmd)
export const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>('button', { name })
export const dialog = async (name: string) => within(await screen.findByRole('dialog', { name }))
/** Bấm Push hoặc Pull trên thanh công cụ, rồi bấm luôn nút đó trong hộp hiện ra. */
export const through = async (name: 'Push' | 'Pull') => {
  fireEvent.click(await button(name))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }))
}
/** Menu chuột phải của một dòng. Nhánh nằm dưới một remote chỉ hiện tên ngắn, tên đầy đủ ở aria-label. */
export const menu = async (row: string, ...path: string[]) => {
  fireEvent.contextMenu(await waitFor(() => screen.queryByLabelText(row) ?? screen.getByText(row, { selector: ':not([aria-label]) > span' })))
  for (const item of path) fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

/** Bấm một phím tắt, viết như ở cuối mỗi dòng menu. */
export const press = (keys: string, more = {}) => {
  const key = keys.split('+').at(-1)!, sign = { Plus: ['+', 'Equal'], Minus: ['_', 'Minus'] }[key]
  return fireEvent.keyDown(document.activeElement ?? window, {
    key: sign?.[0] ?? key, code: sign?.[1] ?? (/^\d$/.test(key) ? `Digit${key}` : ''),
    shiftKey: keys.includes('Shift+'), ctrlKey: keys.includes('Ctrl+'), altKey: keys.includes('Alt+'), ...more,
  })
}

/** Bấm một tab của New tab. */
export const page = async (name: string) => { fireEvent.click(await screen.findByRole('tab', { name })) }
export const fill = async (label: string, value: string) => { fireEvent.change(await screen.findByLabelText(label), { target: { value } }) }

/** Chọn một mục trên thanh menu. */
export const bar = async (top: string, item: string) => {
  fireEvent.click(await screen.findByRole('menuitem', { name: top }))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}
export const settings = async (item: string) => {
  fireEvent.click(await button('Settings'))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

beforeEach(() => {
  calls.length = 0
  localStorage.clear()
  // Lần đầu các nhóm này đóng như Sourcetree; phần lớn test cần thấy bên trong.
  for (const id of ['tags', 'remote', 'stashes', 'submodules']) localStorage.setItem(`group-${id}`, 'open')
  handlers = {
    repos: () => ({ repos: ['C:/a', 'C:/b'], closed: [], last: 'C:/a' }),
    open_repo: ({ path }) => path,
    status: () => status(),
    log: () => [], branches: () => [branch('main', 'aaaa', { current: true })], remotes: () => [remote('origin')], tags: () => [], stashes: () => [], submodules: () => [], lfs_ready: () => false, flow: () => null, commit_files: () => [],
    rebases: () => false, orphans: () => 0,
    account: () => ({ needed: true, username: 'toi' }),
    diff_file: () => ({ text: '', cut: false, hunks: [] }),
    diff_commit: () => ({ text: '', cut: false, hunks: [] }),
    list_accounts: () => [{ name: 'toi', signedIn: true, nickname: 'cáo' }, { name: 'khac', signedIn: true, nickname: 'sóc' }],
    missing_account: () => null,
    any_signed_in: () => true,
    risks: () => [], identity: () => 'toi <toi@example.com>',
    // Phần Rust trả bốn thứ này một lượt, test thì đổi riêng từng thứ.
    settings: args => Object.fromEntries(['branches', 'flow', 'account', 'identity'].map(name => [name, handlers[name](args)])),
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
