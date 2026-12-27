import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'
import { bar, called, commit, dialog, file, handlers, menu, status } from './App.test.helpers'
import { CreatePatchDialog } from './Patch'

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
  const box = await dialog('Create patch')
  // Kho khác nằm bên trong mà chưa được theo dõi thì không đưa vào bản vá được.
  expect(checked(box)).toEqual(['a.txt', 'b.txt', 'c.txt'])
  tick(box, 'c.txt')
  expect(off(box, 'button', 'Create Patch')).toBe(true)
  await browse(box, 'C:/x.patch')
  click(box, 'Create Patch')
  await waitFor(() => expect(args('create_patch')).toEqual([{ repo: 'C:/a', file: 'C:/x.patch', source: { from: 'files', what: ['a.txt', 'b.txt'] }, each: false }]))
  await screen.findByText('Created the patch')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('tạo bản vá khi có hàng nghìn tệp: chỉ vẽ phần đang thấy mà vẫn gồm mọi tệp đã chọn', async () => {
  const all = Array.from({ length: 1000 }, (_, i) => `f${i}`)
  render(<CreatePatchDialog repo="C:/a" files={all.map(path => file(path))} commits={[]} onDone={() => {}} onClose={() => {}} />)
  const boxes = document.querySelectorAll('[role=checkbox]')
  // Nhiều dòng thì tìm theo vai trò rất chậm.
  const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: 'button' }))
  expect(boxes.length).toBeLessThan(500)
  fireEvent.click(boxes[0])
  handlers['plugin:dialog|save'] = () => 'C:/x.patch'
  press('Browse…')
  await screen.findByTitle('C:/x.patch')
  press('Create Patch')
  await waitFor(() => expect(args('create_patch')[0].source).toEqual({ from: 'files', what: all.slice(1) }))
})

test('tạo bản vá từ bản ghi: chuột phải là chọn sẵn, gửi đi thì cũ nhất đứng trước, bản ghi gộp không chọn được', async () => {
  handlers.log = () => [commit('dddd', ['cccc', 'eeee']), commit('cccc', ['bbbb']), commit('bbbb', ['aaaa']), commit('aaaa')]
  render(<App />)
  fireEvent.click(await screen.findByRole('tab', { name: 'History' }))
  await menu('tiêu đề dddd')
  expect((await screen.findByRole('menuitem', { name: 'Create Patch…' })).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await menu('tiêu đề cccc', 'Create Patch…')
  const box = await dialog('Create patch')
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
  const box = await dialog('Create patch')
  await browse(box, 'C:/x.patch')
  fireEvent.click(box.getByRole('tab', { name: 'Log / History' }))
  expect(off(box, 'button', 'Create Patch')).toBe(true)
  fireEvent.click(box.getByRole('tab', { name: 'Working Copy Changes' }))
  click(box, 'Create Patch')
  await box.findByText('x-1.patch is already there, so nothing was written. Choose another name.')
  expect(checked(box)).toEqual(['a.txt'])
})

// ---- Apply Patch

const applied = (over = {}) => ({ repo: 'C:/a', file: 'C:/x.patch', how: { mode: 'files', dry: false, strip: 1, base: '', ...over } })

test('áp dụng bản vá: xem đó là loại gì, chọn cách làm, xong thì tải lại', async () => {
  handlers.patch_has_commit = () => true
  render(<App />)
  await bar('Actions', 'Apply Patch…')
  const box = await dialog('Apply patch')
  expect(off(box, 'button', 'OK')).toBe(true)
  await browse(box, 'C:/x.patch')
  await box.findByText('This patch contains commits.')
  expect(args('patch_has_commit')).toEqual([{ repo: 'C:/a', file: 'C:/x.patch' }])
  fireEvent.change(box.getByRole('combobox', { name: 'Mode' }), { target: { value: 'Import as full commit' } })
  // Nhập như bản ghi thì Git không có cách nào chỉ thử.
  expect(off(box, 'checkbox', 'Dry run')).toBe(true)
  fireEvent.change(box.getByRole('textbox', { name: 'Base Path' }), { target: { value: ' app ' } })
  fireEvent.change(box.getByRole('spinbutton', { name: 'Strip' }), { target: { value: '2' } })
  const before = called('status').length
  click(box, 'OK')
  await waitFor(() => expect(args('apply_patch')).toEqual([applied({ mode: 'commit', strip: 2, base: 'app' })]))
  await screen.findByText('Applied the patch')
  expect(called('status').length).toBeGreaterThan(before)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Dry run chỉ thử: báo kết quả ngay trong hộp, bỏ đánh dấu rồi bấm lại mới làm thật', async () => {
  handlers.patch_has_commit = () => false
  render(<App />)
  await bar('Actions', 'Apply Patch…')
  const box = await dialog('Apply patch')
  await browse(box, 'C:/x.patch')
  await box.findByText('This patch contains only changes, no commits.')
  expect([...box.getByRole<HTMLSelectElement>('combobox', { name: 'Mode' }).options].map(o => o.value)).toEqual(['Modify working copy files', 'Modify files in staging area (index)'])
  tick(box, 'Dry run')
  click(box, 'OK')
  const fits = 'The patch fits. Nothing has changed yet: untick Dry run and click OK to apply it for real.'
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
  const box = await dialog('Apply patch')
  await browse(box, 'C:/y.txt')
  await box.findByText('This is not a valid patch file.')
  expect(off(box, 'button', 'OK')).toBe(true)
  handlers.patch_has_commit = () => false
  handlers.apply_patch = () => { throw 'error: patch failed: a.txt:1\nerror: a.txt: patch does not apply' }
  await browse(box, 'C:/x.patch')
  await box.findByText('This patch contains only changes, no commits.')
  expect(box.queryByText('This is not a valid patch file.')).toBeNull()
  click(box, 'OK')
  await box.findByText('The patch does not fit the files here, so nothing has changed. The files may be different by now, or Base Path and Strip need changing.')
  expect(off(box, 'button', 'OK')).toBe(false)
})
