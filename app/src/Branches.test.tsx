import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { branch, button, called, commit, dialog, handlers, menu, status } from './App.test.helpers'

const args = (cmd: string) => called(cmd).map(c => c.args)
const asked = async (name: string) => within(await screen.findByRole('alertdialog', { name }))
const HERE = branch('main', 'aaaa', { current: true, upstream: ['origin', 'main'], target: ['origin', 'main'] })
/** Đang đứng ở một bản ghi, không ở nhánh nào; `lost` bản ghi ở đó không nhánh nào giữ. */
const detached = (lost: number) => {
  handlers.status = () => status({ branch: null, oid: 'cccc' })
  handlers.branches = () => [branch('main', 'aaaa'), branch('origin/main', 'aaaa', { remote: true })]
  handlers.orphans = () => lost
}

test('chuyển sang một bản ghi: báo trước là sẽ không ở nhánh nào', async () => {
  handlers.log = () => [commit('bbbb', ['aaaa']), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByText('History'))
  await menu('tiêu đề bbbb', 'Checkout…')
  const box = await asked('Check out bbbb tiêu đề bbbb?')
  box.getByText('You will not be on any branch. To commit from there, first create a branch with Branch.')
  expect(called('checkout_commit')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Checkout' }))
  await waitFor(() => expect(args('checkout_commit')).toEqual([{ repo: 'C:/a', id: 'bbbb' }]))
  await screen.findByText('Switched to bbbb')
  // Đang ở một nhánh thì không bỏ lại bản ghi nào.
  expect(called('orphans')).toEqual([])
})

test('chuyển nhánh: dòng của nhánh sẽ tới có vòng xoay ngay, xong thì thôi', async () => {
  let done = () => {}
  handlers.branches = () => [HERE, branch('feat', 'bbbb'), branch('origin/feat', 'bbbb', { remote: true })]
  handlers.checkout = () => new Promise<void>(r => { done = r })
  render(<App />)
  const row = await screen.findByRole('button', { name: 'feat' })
  expect(screen.queryByRole('status')).toBeNull()
  fireEvent.doubleClick(row)
  expect((await screen.findByRole('status')).closest('.row')).toBe(row.closest('.row'))
  await waitFor(() => expect(called('checkout').length).toBe(1))
  handlers.branches = () => [branch('main', 'aaaa'), branch('feat', 'bbbb', { current: true })]
  done()
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  expect(screen.getByRole('button', { name: 'feat' }).closest('[aria-current=location]')).not.toBeNull()
})

test('chuyển sang một thẻ', async () => {
  handlers.tags = () => [{ name: 'v1', id: 'bbbb' }]
  render(<App />)
  await menu('v1', 'Checkout…')
  fireEvent.click((await asked('Check out v1?')).getByRole('button', { name: 'Checkout' }))
  await waitFor(() => expect(args('checkout_commit')).toEqual([{ repo: 'C:/a', id: 'bbbb' }]))
})

test('rời chỗ không thuộc nhánh nào mà bỏ lại bản ghi thì hỏi, không bỏ lại gì thì đi luôn', async () => {
  detached(2)
  render(<App />)
  fireEvent.doubleClick(await screen.findByRole('button', { name: 'main' }))
  const box = await asked('Leave commits behind?')
  box.getByText(/^2 commits here are not on any branch/)
  expect(called('checkout')).toEqual([])
  fireEvent.click(box.getByRole('button', { name: 'Checkout' }))
  await waitFor(() => expect(args('checkout')).toEqual([{ repo: 'C:/a', name: 'main', remote: false }]))
  handlers.orphans = () => 0
  await waitFor(async () => expect((await button('Fetch')).matches(':disabled')).toBe(false))
  await menu('main', 'Checkout')
  await waitFor(() => expect(called('checkout').length).toBe(2))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('từ chỗ không thuộc nhánh nào sang bản ghi khác thì báo cả hai điều', async () => {
  detached(1)
  handlers.tags = () => [{ name: 'v1', id: 'bbbb' }]
  render(<App />)
  await menu('v1', 'Checkout…')
  const box = await asked('Check out v1?')
  box.getByText(/^You will not be on any branch\..* 1 commit here is not on any branch/)
})

test('tạo nhánh ngay tại chỗ thì giữ được các bản ghi đó, tạo ở chỗ khác thì hỏi', async () => {
  detached(1)
  render(<App />)
  const create = async (name: string) => {
    fireEvent.change((await dialog('Create branch')).getByRole('textbox'), { target: { value: name } })
    fireEvent.click(await button('Create branch'))
  }
  fireEvent.click(await button('Branch'))
  await create('giữ')
  await waitFor(() => expect(args('create_branch')).toEqual([{ repo: 'C:/a', name: 'giữ', start: 'cccc' }]))
  await waitFor(async () => expect((await button('Fetch')).matches(':disabled')).toBe(false))
  await menu('main', 'Create branch here…')
  await create('khác')
  const box = await asked('Leave commits behind?')
  expect(called('create_branch').length).toBe(1)
  fireEvent.click(box.getByRole('button', { name: 'Create branch' }))
  await waitFor(() => expect(args('create_branch')[1]).toEqual({ repo: 'C:/a', name: 'khác', start: 'aaaa' }))
})

test('đổi tên nhánh: điền sẵn tên cũ, dấu cách thành gạch, nói rõ nhánh trên remote giữ tên cũ', async () => {
  handlers.branches = () => [HERE, branch('feat', 'bbbb')]
  render(<App />)
  await menu('main', 'Rename…')
  let box = await dialog('Rename branch main')
  box.getByText('Only on this computer. origin/main keeps its name.')
  const name = box.getByRole<HTMLInputElement>('textbox')
  expect([name.value, box.getByRole<HTMLButtonElement>('button', { name: 'Rename' }).disabled]).toEqual(['main', true])
  fireEvent.change(name, { target: { value: 'nhánh chính' } })
  box.getByText('nhánh-chính')
  fireEvent.click(box.getByRole('button', { name: 'Rename' }))
  await waitFor(() => expect(args('rename_branch')).toEqual([{ repo: 'C:/a', name: 'main', to: 'nhánh-chính' }]))
  await screen.findByText('Renamed main to nhánh-chính')
  await waitFor(async () => expect((await button('Push')).matches(':disabled')).toBe(false))
  await menu('feat', 'Rename…')
  box = await dialog('Rename branch feat')
  box.getByText('Only on this computer.')
})

test('nhánh trên remote không đổi tên hay gửi từ máy này được', async () => {
  handlers.branches = () => [HERE, branch('origin/main', 'aaaa', { remote: true })]
  render(<App />)
  await menu('origin/main')
  await screen.findByRole('menuitem', { name: 'Checkout' })
  expect(['Rename…', 'Push…'].map(name => screen.queryByRole('menuitem', { name }))).toEqual([null, null])
})
