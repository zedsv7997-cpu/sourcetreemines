import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, branch, button, called, dialog, file, handlers, press, remote, status } from './App.test.helpers'

const args = (cmd: string) => called(cmd).map(c => c.args)
const FLOW = { production: 'main', develop: 'develop', feature: 'feature/', release: 'release/', hotfix: 'hotfix/', tag: 'v' }
const item = (name: string) => screen.findByRole('menuitem', { name })
const off = async (name: string) => (await item(name)).getAttribute('aria-disabled') === 'true'
const choose = async (name: string) => {
  await bar('Repository', 'Git-flow')
  fireEvent.click(await item(name))
}
type Box = Awaited<ReturnType<typeof dialog>>
const type = (box: Box, label: string, value: string) => fireEvent.change(box.getByLabelText(label), { target: { value } })
const value = (box: Box, label: string) => box.getByLabelText<HTMLInputElement>(label).value
const check = (box: Box, name: string) => box.queryByRole('checkbox', { name })
const steps = (box: Box) => box.getAllByRole('listitem').map(li => li.textContent)

/** Kho đã bật Git-flow, đang đứng ở nhánh `here`. */
const on = (here: string, ...others: string[]) => {
  handlers.flow = () => FLOW
  handlers.status = () => status({ branch: here })
  handlers.branches = () => ['main', 'develop', here, ...others].map(name => branch(name, `mã-${name}`, { current: name === here, upstream: name === 'main' ? ['origin', 'main'] : null }))
}

test('chưa bật thì chỉ bật được, tên các nhánh điền sẵn', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('cũ', 'bbbb')]
  handlers.init_flow = () => { handlers.flow = () => FLOW }
  render(<App />)
  await screen.findByText('Stashes')
  await bar('Repository', 'Git-flow')
  for (const name of ['Start New Feature', 'Finish Feature', 'Start New Release', 'Finish Release', 'Start New Hotfix', 'Finish Hotfix']) expect(await off(name)).toBe(true)
  fireEvent.click(await item('Initialise Repository'))
  const box = await dialog('Bật Git-flow cho kho')
  type(box, 'Nhánh phát triển', '')
  expect(box.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(true)
  // Hai nhánh chính phải khác nhau.
  type(box, 'Nhánh phát triển', 'main')
  expect(box.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(true)
  type(box, 'Nhánh chính', 'cũ')
  type(box, 'Nhánh Feature', 'viec/')
  fireEvent.click(box.getByRole('button', { name: 'Use Defaults' }))
  expect(['Nhánh chính', 'Nhánh phát triển', 'Nhánh Feature', 'Nhánh Release', 'Nhánh Hotfix', 'Thẻ'].map(label => value(box, label)))
    .toEqual(['main', 'develop', 'feature/', 'release/', 'hotfix/', ''])
  type(box, 'Thẻ', ' v ')
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(args('init_flow')).toEqual([{ repo: 'C:/a', flow: FLOW }]))
  await screen.findByText('Đã bật Git-flow cho kho')
  // Bật rồi thì vẫn sửa lại được, hộp hiện những tên đang dùng.
  await choose('Initialise Repository')
  expect(value(await dialog('Bật Git-flow cho kho'), 'Thẻ')).toBe('v')
})

test('nhánh chính đã cài mà không còn thì chọn nhánh khác; kho không có nhánh nào thì không bật được', async () => {
  handlers.flow = () => ({ ...FLOW, production: 'đã-xóa', feature: 'viec/' })
  handlers.branches = () => [branch('cũ', 'aaaa'), branch('main', 'bbbb', { current: true })]
  const { unmount } = render(<App />)
  await screen.findByText('Stashes')
  await choose('Initialise Repository')
  const box = await dialog('Bật Git-flow cho kho')
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(args('init_flow')).toEqual([{ repo: 'C:/a', flow: { ...FLOW, feature: 'viec/' } }]))
  unmount()

  handlers.status = () => status({ branch: null })
  handlers.branches = () => []
  for (const [name, title] of [['Initialise Repository', 'Bật Git-flow cho kho'], ['Start New Feature', 'Bắt đầu Feature']]) {
    const { unmount } = render(<App />)
    await screen.findByText('Stashes')
    await choose(name)
    const box = await dialog(title)
    if (name.startsWith('Start')) type(box, 'Tên', 'x')
    expect(box.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(true)
    unmount()
  }
})

test('nút Git-flow chỉ việc nên làm tiếp', async () => {
  const { unmount } = render(<App />)
  fireEvent.click(await button('Git-flow'))
  await dialog('Bật Git-flow cho kho')
  unmount()

  on('feature/giỏ-hàng')
  render(<App />)
  await screen.findByText('Stashes')
  press('Shift+Alt+F')
  let box = await dialog('Bước tiếp theo của Git-flow')
  box.getByText('Đang làm Feature: giỏ-hàng')
  fireEvent.click(box.getByRole('button', { name: 'Other Action…' }))
  await item('Finish Feature')
  await waitFor(() => expect(document.activeElement?.closest('[role=menu]')).toBeTruthy())
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  fireEvent.click(box.getByRole('button', { name: 'Finish Feature' }))
  box = await dialog('Kết thúc Feature')
  expect(value(box, 'Tên')).toBe('giỏ-hàng')
})

test('không đứng ở nhánh của Git-flow thì chỉ mời bắt đầu việc mới', async () => {
  on('khac')
  render(<App />)
  fireEvent.click(await button('Git-flow'))
  const box = await dialog('Bước tiếp theo của Git-flow')
  expect(box.queryByText(/^Đang làm/)).toBeNull()
  expect(box.queryByRole('button', { name: /^Finish/ })).toBeNull()
  fireEvent.click(box.getByRole('button', { name: 'Start New Hotfix' }))
  await dialog('Bắt đầu Hotfix')
})

test('bắt đầu một việc: Feature và Release tách từ nhánh phát triển, Hotfix từ nhánh chính', async () => {
  on('khac')
  render(<App />)
  await screen.findByText('Stashes')
  for (const [name, title, from] of [['Start New Feature', 'Bắt đầu Feature', 'develop'], ['Start New Release', 'Bắt đầu Release', 'develop'], ['Start New Hotfix', 'Bắt đầu Hotfix', 'main']]) {
    await choose(name)
    const box = await dialog(title)
    expect(value(box, 'Tách từ')).toBe(from)
    fireEvent.click(box.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  await choose('Start New Feature')
  const box = await dialog('Bắt đầu Feature')
  expect(box.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(true)
  type(box, 'Tên', ' giỏ  hàng ')
  box.getByText('feature/giỏ-hàng')
  type(box, 'Tách từ', 'khac')
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(args('create_branch')).toEqual([{ repo: 'C:/a', name: 'feature/giỏ-hàng', start: 'mã-khac' }]))
})

test('kết thúc Feature: gộp vào nhánh phát triển', async () => {
  on('khac', 'feature/a', 'feature/b')
  render(<App />)
  await screen.findByText('Stashes')
  await bar('Repository', 'Git-flow')
  expect([await off('Finish Feature'), await off('Finish Release')]).toEqual([false, true])
  fireEvent.click(await item('Finish Feature'))
  const box = await dialog('Kết thúc Feature')
  type(box, 'Tên', 'b')
  expect(steps(box)).toEqual(['Gộp feature/b vào develop', 'Xóa nhánh feature/b'])
  fireEvent.click(check(box, 'Rebase on development branch')!)
  fireEvent.click(check(box, 'Delete branch')!)
  expect(steps(box)).toEqual(['Đặt feature/b lên trên develop', 'Gộp feature/b vào develop'])
  expect([check(box, 'Tag with this message:'), check(box, 'Push changes to remote')]).toEqual([null, null])
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(args('finish_flow')).toEqual([{ repo: 'C:/a', how: { branch: 'feature/b', production: null, develop: 'develop', rebase: true, tag: null, delete: false } }]))
  await screen.findByText('Đã kết thúc nhánh feature/b')
})

test('kết thúc Release: gộp vào cả hai nhánh, gắn thẻ rồi gửi lên', async () => {
  on('release/1.0')
  render(<App />)
  await screen.findByText('Stashes')
  await choose('Finish Release')
  const box = await dialog('Kết thúc Release')
  expect(check(box, 'Rebase on development branch')).toBeNull()
  type(box, 'Ghi chú (không bắt buộc)', 'bản đầu')
  fireEvent.click(check(box, 'Push changes to remote')!)
  expect(steps(box)).toEqual(['Gộp release/1.0 vào main', 'Gắn thẻ v1.0 vào main', 'Gộp main vào develop', 'Xóa nhánh release/1.0', 'Gửi main, develop, v1.0 lên GitHub'])
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(called('push_tag')).toHaveLength(1))
  expect(args('finish_flow')).toEqual([{ repo: 'C:/a', how: { branch: 'release/1.0', production: 'main', develop: 'develop', rebase: false, tag: { name: 'v1.0', message: 'bản đầu' }, delete: true } }])
  expect(args('push_to')).toEqual([{ repo: 'C:/a', remote: 'origin', tags: false, branches: [{ local: 'main', to: 'main', track: false }, { local: 'develop', to: 'develop', track: true }] }])
  expect(args('push_tag')).toEqual([{ repo: 'C:/a', name: 'v1.0' }])
})

test('kết thúc Hotfix không gắn thẻ; kho chưa nối đi đâu thì không gửi được', async () => {
  on('hotfix/1.1')
  handlers.remotes = () => []
  render(<App />)
  await screen.findByText('Stashes')
  await choose('Finish Hotfix')
  const box = await dialog('Kết thúc Hotfix')
  expect(check(box, 'Push changes to remote')!.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(check(box, 'Tag with this message:')!)
  expect(steps(box)).toEqual(['Gộp hotfix/1.1 vào main', 'Gộp main vào develop', 'Xóa nhánh hotfix/1.1'])
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await screen.findByText('Đã kết thúc nhánh hotfix/1.1')
  expect(args('finish_flow')[0].how.tag).toBeNull()
  expect(called('push_to')).toEqual([])
})

test('hai nhánh chính không bao giờ là việc cần kết thúc, dù tên giống', async () => {
  on('release/prod', 'release/1.0')
  handlers.flow = () => ({ ...FLOW, production: 'release/prod' })
  const { unmount } = render(<App />)
  fireEvent.click(await button('Git-flow'))
  expect((await dialog('Bước tiếp theo của Git-flow')).queryByText(/^Đang làm/)).toBeNull()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await choose('Finish Release')
  expect((await dialog('Kết thúc Release')).getAllByRole('option').map(o => o.textContent)).toEqual(['1.0'])
  unmount()

  on('release/prod')
  handlers.flow = () => ({ ...FLOW, production: 'release/prod' })
  render(<App />)
  await screen.findByText('Stashes')
  await bar('Repository', 'Git-flow')
  expect(await off('Finish Release')).toBe(true)
})

test('kho con đang để khác đi thì vẫn kết thúc được, đã chọn để ghi thì chưa', async () => {
  for (const [index, title] of [[' ', 'Kết thúc Hotfix'], ['M', null]] as const) {
    on('hotfix/1')
    handlers.status = () => status({ branch: 'hotfix/1', files: [file('phu', { nested: true, index, worktree: index === 'M' ? ' ' : 'M' }), file('mới.txt', { untracked: true, worktree: '?' })] })
    const { unmount } = render(<App />)
    await screen.findByText('Stashes')
    await choose('Finish Hotfix')
    if (title) await dialog(title)
    else await screen.findByText(/^Còn thay đổi chưa ghi/)
    unmount()
  }
})

test('còn thay đổi chưa ghi thì chưa kết thúc; dừng vì xung đột thì chỉ cách làm tiếp', async () => {
  on('release/1.0')
  handlers.status = () => status({ branch: 'release/1.0', files: [file('a.txt')] })
  const { unmount } = render(<App />)
  await screen.findByText('Stashes')
  await choose('Finish Release')
  await screen.findByText(/^Còn thay đổi chưa ghi/)
  screen.getByText('Không kết thúc nhánh Release được')
  expect(screen.queryByRole('dialog')).toBeNull()
  unmount()

  on('release/1.0')
  handlers.remotes = () => [remote('origin')]
  handlers.finish_flow = () => {
    handlers.status = () => status({ branch: 'main', state: 'merge', files: [file('a.txt', { conflict: true })] })
    throw 'FLOW_STOPPED\trelease/1.0'
  }
  render(<App />)
  await screen.findByText('Stashes')
  await choose('Finish Release')
  const box = await dialog('Kết thúc Release')
  fireEvent.click(check(box, 'Push changes to remote')!)
  fireEvent.click(box.getByRole('button', { name: 'OK' }))
  await screen.findByText(/kết thúc release\/1\.0 lần nữa/)
  screen.getByText('Không kết thúc nhánh release/1.0 được')
  expect(called('push_to')).toEqual([])
})
