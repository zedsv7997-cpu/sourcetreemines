import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { button, called, file, handlers, press, status } from './App.test.helpers'

/** Phần Rust báo tệp của kho đang mở đổi lúc `at`. */
let tell: (at?: number) => void
const loads = () => called('status').length
const settle = () => act(() => new Promise(r => setTimeout(r, 40)))
const hidden = (on: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(on)
  fireEvent(document, new Event('visibilitychange'))
}

beforeEach(() => {
  vi.restoreAllMocks()
  handlers.watch = ({ changed }) => { tell = (at = Date.now()) => changed.onmessage(at) }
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
  handlers.log = () => new Promise(r => setTimeout(() => r([]), 5))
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

test('đổi tab thì theo dõi kho mới, sang New tab thì thôi theo dõi', async () => {
  await open()
  press('Ctrl+Tab')
  await waitFor(() => expect(called('watch').map(c => c.args.repo)).toEqual(['C:/a', 'C:/b']))
  expect(called('unwatch').map(c => c.args.repo)).toEqual(['C:/a'])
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
