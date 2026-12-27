import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { branch, button, called, file, handlers, press, status } from './App.test.helpers'

/** Phần Rust báo kho đang mở đổi lúc `at`; `git` là false nếu chỉ có tệp với index đổi. */
let tell: (at?: number, git?: boolean) => void
const loads = () => called('status').length
/** Số lần đọc phần theo tệp, rồi tới phần còn lại. */
const reads = () => [loads(), called('log').length, called('settings').length]
const settle = () => act(() => new Promise(r => setTimeout(r, 40)))
const hidden = (on: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(on)
  fireEvent(document, new Event('visibilitychange'))
}

beforeEach(() => {
  vi.restoreAllMocks()
  handlers.watch = ({ changed }) => { tell = (at = Date.now(), git = true) => changed.onmessage([at, git]) }
})
const open = async () => {
  render(<App />)
  await waitFor(() => expect(called('watch').length).toBe(1))
  await settle()
}

test('tệp đổi thì tự làm mới, thay đổi có từ trước lần đọc gần nhất thì thôi', async () => {
  await open()
  expect(called('watch')[0].args.repo).toBe('C:/a')
  const before = loads()
  handlers.status = () => status({ files: [file('mới.txt')] })
  tell()
  await screen.findByRole('option', { name: /mới.txt/ })
  await settle()
  expect(loads()).toBe(before + 1)
  tell(Date.now() - 1000)
  await settle()
  expect(loads()).toBe(before + 1)
})

test('đang đọc mà tệp đổi liên tục thì đọc xong mới đọc lại, một lần cho tất cả', async () => {
  await open()
  const before = loads(), done: (() => void)[] = []
  handlers.status = () => new Promise(r => done.push(() => r(status({ files: [file(`lần ${done.length}.txt`)] }))))
  tell()
  await settle()
  for (let i = 0; i < 5; i++) tell()
  await settle()
  expect(loads()).toBe(before + 1)
  done[0]()
  await waitFor(() => expect(loads()).toBe(before + 2))
  await screen.findByRole('option', { name: /lần 1.txt/ })
  done[1]()
  await screen.findByRole('option', { name: /lần 2.txt/ })
  await settle()
  expect(loads()).toBe(before + 2)
})

test('đang làm việc khác thì để xong mới làm mới, việc đó đã đọc lại rồi thì thôi', async () => {
  handlers.status = () => status({ files: [file('a')] })
  // Git thật không bao giờ trả lời trong cùng một mili giây.
  handlers.submodules = () => new Promise(r => setTimeout(() => r([]), 5))
  let done = () => {}
  handlers.stage = () => new Promise<void>(r => { done = r })
  await open()
  const before = loads()
  fireEvent.click(await button('Stage All'))
  await waitFor(() => expect(called('stage').length).toBe(1))
  tell(Date.now())
  await settle()
  expect(loads()).toBe(before)
  await new Promise(r => setTimeout(r, 5))
  done()
  await settle()
  expect(loads()).toBe(before + 1)
  // Lần này tệp đổi trong lúc đọc lại sau khi làm xong.
  handlers.status = () => { if (loads() === before + 2) tell(Date.now() + 1); return status({ files: [file('a')] }) }
  fireEvent.click(await button('Stage All'))
  await waitFor(() => expect(called('stage').length).toBe(2))
  done()
  await waitFor(() => expect(loads()).toBe(before + 3))
  await settle()
  expect(loads()).toBe(before + 3)
})

test('chỉ tệp đổi thì chỉ đọc lại thay đổi, thứ khác cũng đổi thì đọc lại hết', async () => {
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  await open()
  tell(Date.now(), false)
  await settle()
  const [files, rest] = reads()
  handlers.status = () => status({ files: [file('mới.txt')] })
  tell(Date.now(), false)
  await screen.findByRole('option', { name: /mới.txt/ })
  await button('feat')
  expect(reads()).toEqual([files + 1, rest, rest])
  await settle()
  handlers.branches = () => [branch('main', 'aaaa', { current: true })]
  tell()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'feat' })).toBeNull())
  expect(reads()).toEqual([files + 2, rest + 1, rest + 1])
  await settle()
  // Đang đọc lại tệp mà nhánh đổi, sau đó tệp lại đổi: đọc xong thì đọc lại hết, một lần.
  const done: (() => void)[] = []
  handlers.status = () => new Promise(r => done.push(() => r(status())))
  tell(Date.now(), false)
  await settle()
  tell()
  tell(Date.now(), false)
  done[0]()
  await waitFor(() => expect(done.length).toBe(2))
  done[1]()
  await settle()
  expect(reads()).toEqual([files + 4, rest + 2, rest + 2])
})

test('nhánh đổi lúc chưa kịp theo dõi thì lần báo đầu tiên lấy lại, dù chỉ báo tệp đổi', async () => {
  await open()
  handlers.branches = () => [branch('main', 'aaaa', { current: true }), branch('feat', 'bbbb')]
  await settle()
  tell(Date.now(), false)
  await button('feat')
})

test('stage xong chỉ đọc lại thay đổi; chưa nghe được kho, hoặc nhánh cũng đổi trong lúc đó, thì đọc lại hết', async () => {
  handlers.status = () => status({ files: [file('a')] })
  let done = () => {}
  handlers.stage = () => new Promise<void>(r => { done = r })
  await open()
  const stage = async (meanwhile = () => {}) => {
    const before = reads(), times = called('stage').length
    fireEvent.click(await button('Stage All'))
    await waitFor(() => expect(called('stage').length).toBe(times + 1))
    meanwhile()
    await settle()
    done()
    await settle()
    return reads().map((n, i) => n - before[i])
  }
  expect(await stage()).toEqual([1, 1, 1])
  tell(Date.now(), false)
  await settle()
  expect(await stage()).toEqual([1, 0, 0])
  expect(await stage(() => tell())).toEqual([1, 1, 1])
  // Nhánh đổi trước lúc stage mà sau đó mới được báo: lần đọc vừa rồi chưa lấy nhánh.
  await settle()
  const early = Date.now()
  await settle()
  expect(await stage()).toEqual([1, 0, 0])
  const before = reads()
  tell(early)
  await settle()
  expect(reads()).toEqual(before.map(n => n + 1))
})

test('đọc lại hết mà hỏng thì không lặp lại mãi, lần tệp đổi kế tiếp vẫn đọc lại hết', async () => {
  await open()
  const [files, rest] = reads()
  handlers.log = () => { throw 'hỏng' }
  tell()
  await screen.findByText('hỏng')
  await settle()
  expect(reads()).toEqual([files + 1, rest + 1, rest + 1])
  handlers.log = () => []
  tell(Date.now(), false)
  await settle()
  expect(reads()).toEqual([files + 2, rest + 2, rest + 2])
})

test('cửa sổ đang thu nhỏ thì chờ tới lúc mở lại', async () => {
  await open()
  const before = loads()
  hidden(true)
  tell()
  await settle()
  expect(loads()).toBe(before)
  hidden(false)
  await settle()
  expect(loads()).toBe(before + 1)
  hidden(true)
  hidden(false)
  await settle()
  expect(loads()).toBe(before + 1)
})

test('quay lại cửa sổ thì đọc lại cả kho, dù kho không báo gì: cài đặt chung của máy nằm ngoài kho', async () => {
  await open()
  tell()
  await settle()
  const before = reads()
  handlers.identity = () => 'mới <moi@example.com>'
  fireEvent.focus(window)
  await screen.findByText('mới <moi@example.com>')
  expect(reads()).toEqual(before.map(n => n + 1))
})

test('quay lại cửa sổ lúc đang stage dở thì stage xong mới đọc lại cả kho, một lần', async () => {
  handlers.status = () => status({ files: [file('a')] })
  let done = () => {}
  handlers.stage = () => new Promise<void>(r => { done = r })
  await open()
  tell()
  await settle()
  const before = reads()
  fireEvent.click(await button('Stage All'))
  await waitFor(() => expect(called('stage').length).toBe(1))
  handlers.identity = () => 'mới <moi@example.com>'
  fireEvent.focus(window)
  await settle()
  expect(reads()).toEqual(before)
  done()
  await screen.findByText('mới <moi@example.com>')
  await settle()
  expect(reads()).toEqual(before.map(n => n + 1))
})

test('đổi tab thì theo dõi kho mới, sang New tab thì thôi theo dõi', async () => {
  await open()
  const late = tell
  press('Ctrl+Tab')
  await waitFor(() => expect(called('watch').map(c => c.args.repo)).toEqual(['C:/a', 'C:/b']))
  expect(called('unwatch').map(c => c.args.repo)).toEqual(['C:/a'])
  // Tin của kho cũ tới muộn thì không phải của kho này.
  await settle()
  const before = loads()
  late()
  await settle()
  expect(loads()).toBe(before)
  press('Ctrl+T')
  await waitFor(() => expect(called('unwatch').map(c => c.args.repo)).toEqual(['C:/a', 'C:/b']))
  expect(called('watch').length).toBe(2)
})

test('không theo dõi được thì app vẫn dùng bình thường', async () => {
  handlers.watch = () => { throw 'Access is denied. (os error 5)' }
  await open()
  expect(screen.queryByRole('alert')).toBeNull()
  const before = loads()
  press('F5')
  await waitFor(() => expect(loads()).toBe(before + 1))
})
