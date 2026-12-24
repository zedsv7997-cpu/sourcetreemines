import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, called, commit, dialog, file, handlers, menu, status } from './App.test.helpers'

const args = (cmd: string) => called(cmd).map(c => c.args)
type Box = Awaited<ReturnType<typeof dialog>>
const click = (box: Box, name: string) => fireEvent.click(box.getByRole('button', { name }))
const tick = (box: Box, name: string | RegExp) => fireEvent.click(box.getByRole('checkbox', { name }))
const checked = (box: Box) => box.getAllByRole('checkbox').filter(c => c.getAttribute('aria-checked') === 'true').map(c => c.closest('label')!.textContent)
const off = (box: Box, role: string, name: string | RegExp) => {
  const e = box.getByRole(role, { name })
  return e.matches(':disabled') || e.getAttribute('aria-disabled') === 'true'
}
/** Bấm Browse… và chọn `path` trong hộp của Windows. */
const browse = async (box: Box, path: string) => {
  handlers['plugin:dialog|save'] = handlers['plugin:dialog|open'] = () => path
  click(box, 'Browse…')
  await waitFor(() => expect(box.getByRole<HTMLInputElement>('textbox', { name: /Patch file|Filename/ }).value).toBe(path))
}

// ---- Create Patch

test('tạo bản vá từ các tệp đang thay đổi: chọn sẵn mọi tệp, chọn nơi ghi rồi mới tạo được', async () => {
  handlers.status = () => status({ files: [file('a.txt'), file('b.txt', { worktree: '?', untracked: true }), file('c.txt'), file('kho/', { worktree: '?', untracked: true, nested: true })] })
  render(<App />)
  await bar('Actions', 'Create Patch…')
  const box = await dialog('Tạo bản vá')
  // Kho khác nằm bên trong mà chưa được theo dõi thì không đưa vào bản vá được.
  expect(checked(box)).toEqual(['a.txt', 'b.txt', 'c.txt'])
  tick(box, 'c.txt')
  expect(off(box, 'button', 'Create Patch')).toBe(true)
  await browse(box, 'C:/x.patch')
  click(box, 'Create Patch')
  await waitFor(() => expect(args('create_patch')).toEqual([{ repo: 'C:/a', file: 'C:/x.patch', source: { from: 'files', what: ['a.txt', 'b.txt'] }, each: false }]))
  await screen.findByText('Đã tạo bản vá')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('tạo bản vá từ bản ghi: chuột phải là chọn sẵn, gửi đi thì cũ nhất đứng trước, bản ghi gộp không chọn được', async () => {
  handlers.log = () => [commit('dddd', ['cccc', 'eeee']), commit('cccc', ['bbbb']), commit('bbbb', ['aaaa']), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  await menu('tiêu đề dddd')
  expect((await screen.findByRole('menuitem', { name: 'Create Patch…' })).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await menu('tiêu đề cccc', 'Create Patch…')
  const box = await dialog('Tạo bản vá')
  expect(box.getByRole('tab', { name: 'Log / History' }).getAttribute('aria-selected')).toBe('true')
  expect(checked(box)).toEqual([expect.stringContaining('tiêu đề cccc')])
  expect(off(box, 'checkbox', /dddd/)).toBe(true)
  tick(box, /aaaa/)
  tick(box, 'Create a separate patch file per commit')
  await browse(box, 'C:/x.patch')
  click(box, 'Create Patch')
  await waitFor(() => expect(args('create_patch')).toEqual([{ repo: 'C:/a', file: 'C:/x.patch', source: { from: 'commits', what: ['aaaa', 'cccc'] }, each: true }]))
})

test('chưa chọn gì thì không tạo được; tạo hỏng thì hộp còn nguyên', async () => {
  handlers.status = () => status({ files: [file('a.txt')] })
  handlers.log = () => [commit('aaaa')]
  handlers.create_patch = () => { throw 'EXISTS\tx-1.patch' }
  render(<App />)
  await bar('Actions', 'Create Patch…')
  const box = await dialog('Tạo bản vá')
  await browse(box, 'C:/x.patch')
  fireEvent.click(box.getByRole('tab', { name: 'Log / History' }))
  expect(off(box, 'button', 'Create Patch')).toBe(true)
  fireEvent.click(box.getByRole('tab', { name: 'Working Copy Changes' }))
  click(box, 'Create Patch')
  await box.findByText('Ở đó đã có x-1.patch nên chưa ghi gì. Hãy chọn tên khác.')
  expect(checked(box)).toEqual(['a.txt'])
})

// ---- Apply Patch

const applied = (over = {}) => ({ repo: 'C:/a', file: 'C:/x.patch', how: { mode: 'files', dry: false, strip: 1, base: '', ...over } })

test('áp dụng bản vá: xem đó là loại gì, chọn cách làm, xong thì tải lại', async () => {
  handlers.patch_has_commit = () => true
  render(<App />)
  await bar('Actions', 'Apply Patch…')
  const box = await dialog('Áp dụng bản vá')
  expect(off(box, 'button', 'OK')).toBe(true)
  await browse(box, 'C:/x.patch')
  await box.findByText('Bản vá này có cả bản ghi.')
  expect(args('patch_has_commit')).toEqual([{ repo: 'C:/a', file: 'C:/x.patch' }])
  fireEvent.change(box.getByRole('combobox', { name: 'Mode' }), { target: { value: 'Import as full commit' } })
  // Nhập như bản ghi thì Git không có cách nào chỉ thử.
  expect(off(box, 'checkbox', 'Dry run')).toBe(true)
  fireEvent.change(box.getByRole('textbox', { name: 'Base Path' }), { target: { value: ' app ' } })
  fireEvent.change(box.getByRole('spinbutton', { name: 'Strip' }), { target: { value: '2' } })
  const before = called('status').length
  click(box, 'OK')
  await waitFor(() => expect(args('apply_patch')).toEqual([applied({ mode: 'commit', strip: 2, base: 'app' })]))
  await screen.findByText('Đã áp dụng bản vá')
  expect(called('status').length).toBeGreaterThan(before)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Dry run chỉ thử: báo kết quả ngay trong hộp, bỏ đánh dấu rồi bấm lại mới làm thật', async () => {
  handlers.patch_has_commit = () => false
  render(<App />)
  await bar('Actions', 'Apply Patch…')
  const box = await dialog('Áp dụng bản vá')
  await browse(box, 'C:/x.patch')
  await box.findByText('Bản vá này chỉ có thay đổi, không có bản ghi.')
  expect([...box.getByRole<HTMLSelectElement>('combobox', { name: 'Mode' }).options].map(o => o.value)).toEqual(['Modify working copy files', 'Modify files in staging area (index)'])
  tick(box, 'Dry run')
  click(box, 'OK')
  const fits = 'Bản vá khớp. Chưa có gì thay đổi, hãy bỏ đánh dấu Dry run rồi bấm OK để áp dụng thật.'
  await box.findByText(fits)
  tick(box, 'Dry run')
  expect(box.queryByText(fits)).toBeNull()
  click(box, 'OK')
  await waitFor(() => expect(args('apply_patch')).toEqual([applied({ dry: true }), applied()]))
})

test('không phải bản vá, hoặc không khớp, thì nói rõ ngay trong hộp', async () => {
  handlers.patch_has_commit = () => { throw 'NOT_A_PATCH' }
  render(<App />)
  await bar('Actions', 'Apply Patch…')
  const box = await dialog('Áp dụng bản vá')
  await browse(box, 'C:/y.txt')
  await box.findByText('Tệp này không phải là bản vá.')
  expect(off(box, 'button', 'OK')).toBe(true)
  handlers.patch_has_commit = () => false
  handlers.apply_patch = () => { throw 'error: patch failed: a.txt:1\nerror: a.txt: patch does not apply' }
  await browse(box, 'C:/x.patch')
  await box.findByText('Bản vá này chỉ có thay đổi, không có bản ghi.')
  expect(box.queryByText('Tệp này không phải là bản vá.')).toBeNull()
  click(box, 'OK')
  await box.findByText('Bản vá không khớp với các tệp ở đây nên chưa có gì thay đổi. Có thể các tệp đã khác đi, hoặc cần sửa Base Path và Strip.')
  expect(off(box, 'button', 'OK')).toBe(false)
})
