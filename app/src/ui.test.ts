import { afterEach, expect, test } from 'vitest'
import { speak } from './text'
import { formatWhen } from './ui'

afterEach(() => speak('vi'))

test('giờ của bản ghi: càng cũ càng ghi rút gọn theo ngày', () => {
  const now = new Date(2026, 11, 23, 9, 30)
  const at = (...d: [number, number, number, number, number]) => formatWhen(new Date(...d).toISOString(), now)
  expect(at(2026, 11, 23, 0, 5)).toBe('00:05')
  expect(at(2026, 11, 22, 23, 59)).toBe('Hôm qua')
  expect(at(2026, 11, 21, 23, 59)).toBe('Thứ Hai')
  expect(at(2026, 11, 17, 0, 0)).toBe('Thứ Năm')
  expect(at(2026, 11, 16, 23, 59)).toBe('16/12')
  expect(at(2026, 0, 2, 8, 0)).toBe('02/01')
  expect(at(2025, 11, 31, 8, 0)).toBe('31/12/2025')
  // Máy khác chạy nhanh giờ hơn thì bản ghi có thể nằm ở ngày mai.
  expect(at(2026, 11, 24, 8, 0)).toBe('24/12')
  speak('en')
  expect([at(2026, 11, 23, 14, 20), at(2026, 11, 22, 8, 0), at(2026, 11, 21, 8, 0), at(2026, 11, 2, 8, 0), at(2025, 11, 31, 8, 0)]).toEqual(['14:20', 'Yesterday', 'Mon', '02 Dec', '31 Dec 2025'])
})
