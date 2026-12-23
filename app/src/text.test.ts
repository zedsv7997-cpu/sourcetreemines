import { afterEach, expect, test } from 'vitest'
import { known, speak, t, type Lang } from './text'

afterEach(() => speak('vi'))

const VALUES = [0, 1, 2, true, false, null, 'merge', 'rebase', 'cherry-pick', 'revert', 'stage', 'unstage', 'discard', 'apply', 'pop', 'drop', 'continue', 'skip', 'abort']

/** Mọi câu của một bộ chữ. Câu có tham số thì gọi thử với nhiều giá trị, rồi bỏ chính giá trị đó khỏi kết quả. */
function sentences(x: unknown): string[] {
  if (typeof x === 'string') return [x]
  if (typeof x === 'function') return VALUES.flatMap(v => {
    try { return sentences(x(v, v, v)).map(s => s.replaceAll(String(v), '')) } catch { return [] }
  })
  return x && typeof x === 'object' ? Object.values(x).flatMap(sentences) : []
}
const all = (lang: Lang) => {
  speak(lang)
  // Lệnh để người dùng gõ thì phải giữ nguyên.
  return sentences(t).map(s => s.replace(/git config --global \S+/g, ''))
}

test('bản tiếng Anh không lẫn tiếng Việt', () => {
  expect(all('en').filter(s => /[À-ỹ]/.test(s))).toEqual([])
})

test('bản tiếng Việt không lẫn từ tiếng Anh của Git', () => {
  const english = /\b(commit|branch|merge|rebase|push|pull|fetch|stash|stage|unstage|checkout|tag|remote|repo|clone|reset|revert|cherry|hunk|file|amend|force|upstream|head|terminal|app|discard|apply|pop|drop|abort|skip)(s|ed|ing)?\b/i
  expect(all('vi').filter(s => english.test(s))).toEqual([])
})

test('chữ hiện ra chỉ nằm trong text.ts', () => {
  const files = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./text.ts', '!./**/*.test.*'], { query: '?raw', import: 'default', eager: true })
  expect(Object.keys(files).length).toBeGreaterThan(20)
  const code = Object.entries(files).map(([name, text]) => [name, text.replace(/\/\*[^]*?\*\/|(?<=^|\s)\/\/.*/g, '')])
  expect(code.filter(([, text]) => /[À-ỹ]/.test(text)).map(([name]) => name)).toEqual([])
})

test('nhận ra các lỗi hay gặp của Git', () => {
  const cases: [string, ReturnType<typeof known>][] = [
    ["remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found", 'account'],
    ["remote: Permission to a/b.git denied to c.\nfatal: unable to access '...': The requested URL returned error: 403", 'account'],
    ["fatal: Authentication failed for 'https://github.com/a/b.git/'", 'account'],
    ["fatal: unable to access '...': Could not resolve host: github.com", 'offline'],
    [' ! [rejected]        main -> main (fetch first)', 'pullFirst'],
    [' ! [rejected]        main -> main (non-fast-forward)', 'pullFirst'],
    [' ! [rejected]        main -> main (stale info)', 'unseen'],
    [' ! [remote rejected] main -> main (push declined due to email privacy restrictions)\nremote: error: GH007: Your push would publish a private email address.', 'privateEmail'],
    ['remote: error: GH001: Large files detected.', 'tooBig'],
    ['remote: error: GH006: Protected branch update failed for refs/heads/main.', 'protected'],
    ['error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt\nPlease commit your changes or stash them before you switch branches.', 'overwrite'],
    ['error: The following untracked working tree files would be overwritten by merge:', 'overwrite'],
    ['error: cannot rebase: You have unstaged changes.', 'dirty'],
    ['CONFLICT (content): Merge conflict in a.txt', 'conflict'],
    ["fatal: a branch named 'x' already exists", 'nameTaken'],
    ["fatal: 'a b' is not a valid branch name", 'badName'],
    ["fatal: cannot change to 'C:/b': No such file or directory", 'gone'],
    ['fatal: not a git repository (or any of the parent directories): .git', 'notRepo'],
    ['error: lint hỏng', undefined],
  ]
  for (const [error, hint] of cases) expect([error, known(error)]).toEqual([error, hint])
})
