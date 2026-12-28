import { expect, test } from 'vitest'
import { known, t } from './text'

const VALUES = [0, 1, 2, true, false, null, 'merge', 'rebase', 'cherry-pick', 'revert', 'stage', 'unstage', 'discard', 'apply', 'pop', 'drop', 'continue', 'skip', 'abort']

/** Mọi câu của app. Câu có tham số thì gọi thử với nhiều giá trị, rồi bỏ chính giá trị đó khỏi kết quả. */
function sentences(x: unknown): string[] {
  if (typeof x === 'string') return [x]
  if (typeof x === 'function') return VALUES.flatMap(v => {
    try { return sentences(x(v, v, v)).map(s => s.replaceAll(String(v), '')) } catch { return [] }
  })
  return x && typeof x === 'object' ? Object.values(x).flatMap(sentences) : []
}

test('câu chữ không lẫn tiếng Việt', () => {
  expect(sentences(t).length).toBeGreaterThan(500)
  expect(sentences(t).filter(s => /[À-ỹ]/.test(s))).toEqual([])
})

test('mã lỗi nào của phần Rust cũng có câu giải thích', () => {
  const rust = Object.values(import.meta.glob<string>('../../src-tauri/src/*.rs', { query: '?raw', import: 'default', eager: true })).join('')
  const codes = [...rust.matchAll(/(?:Err|ok_or|ok_or_else|map_err)\((?:\|\w*\| )?(?:format!\()?"([A-Z_]{3,})/g)].map(m => m[1])
  expect(codes.length).toBeGreaterThan(20)
  expect(codes.filter(code => !Object.hasOwn(t.errors, code))).toEqual([])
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
    ["fatal: Cannot prompt because user interactivity has been disabled.\nfatal: could not read Password for 'https://toi@github.com': terminal prompts disabled", 'account'],
    ["fatal: unable to access '...': Could not resolve host: github.com", 'offline'],
    [' ! [rejected]        main -> main (fetch first)', 'pullFirst'],
    [' ! [rejected]        main -> main (non-fast-forward)', 'pullFirst'],
    [' ! [rejected]        main -> main (stale info)', 'unseen'],
    ['error: could not lock config file .git/config: File exists', 'locked'],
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
    [' ! [rejected]        v1 -> v1 (already exists)\nhint: Updates were rejected because the tag already exists in the remote.', 'tagTaken'],
    ['mới.txt already exists, no checkout\nerror: could not restore untracked files from stash', 'overwrite'],
    ['fatal: cannot switch branch while merging\nConsider "git merge --quit" or "git worktree add".', 'unfinished'],
    ['fatal: cannot switch branch while cherry-picking', 'unfinished'],
    ['error: You have not concluded your merge (MERGE_HEAD exists).\nhint: Please, commit your changes before merging.', 'unfinished'],
    ['fatal: Cannot do a soft reset in the middle of a merge.', 'unfinished'],
    ['fatal: It seems that there is already a rebase-merge directory, and\nI wonder if you are in the middle of another rebase.', 'unfinished'],
    ['On branch main\nnothing to commit, working tree clean', 'nothing'],
    ['On branch main\nChanges not staged for commit:\n\tmodified:   a.txt\nno changes added to commit (use "git add" and/or "git commit -a")', 'nothing'],
    [' ! [remote rejected] main (refusing to delete the current branch: refs/heads/main)', 'defaultBranch'],
    ['error: remote origin already exists.', 'nameTaken'],
    ["fatal: 'a b' is not a valid remote name", 'badName'],
    [' ! [rejected]        v1         -> v1  (would clobber existing tag)', 'tagDiffers'],
    ['fatal: refusing to merge unrelated histories', 'unrelated'],
    ["fatal: invalid refspec 'refs/heads/main:refs/heads/a b'", 'badName'],
    ["fatal: couldn't find remote ref refs/heads/cu", 'branchGone'],
    ["Your configuration specifies to merge with the ref 'refs/heads/cu'\nfrom the remote, but no such ref was fetched.", 'branchGone'],
    ['error: the following file has staged content different from both the\nfile and the HEAD:\n    a.txt\n(use -f to force removal)', 'stagedOnly'],
    ['error: patch failed: a.txt:1\nerror: a.txt: patch does not apply', 'misfit'],
    ['error: b.txt: already exists in working directory', 'misfit'],
    ['error: git diff header lacks filename information when removing 3 leading pathname components (line 5)', 'misfit'],
    ['error: xa/a.txt: No such file or directory', 'misfit'],
    ['fatal: Dirty index: cannot apply patches (dirty: b.txt)', 'dirty'],
    ["fatal: transport 'file' not allowed\nfatal: clone of 'C:/x' into submodule path 'C:/a/phu' failed", 'localSub'],
    ['fatal: remote error: upload-pack: not our ref 1234', 'lostSub'],
    ['error: Server does not allow request for unadvertised object 1234', 'lostSub'],
    ['error: the following file has local modifications:\n    phu\n(use --cached to keep the file, or -f to force removal)', 'dirtySub'],
    ['fatal: please stage your changes to .gitmodules or stash them to proceed', 'gitmodules'],
    ["fatal: 'phu' does not have a commit checked out", 'emptySub'],
    ['fatal: Remote branch x not found in upstream origin', 'noBranch'],
    ["git: 'lfs' is not a git command. See 'git --help'.", 'noLfs'],
    ['Hook already exists: pre-push\n\n\t#!/bin/sh', 'hookTaken'],
    ['batch response: This repository exceeded its LFS budget. The account responsible for the budget should increase it to restore access.', 'lfsQuota'],
    ['batch response: This repository is over its data quota.', 'lfsQuota'],
    ['Error downloading object: a.png (1234): Smudge error: Error downloading a.png: [1234] Object does not exist on the server', 'lfsGone'],
    ['These objects to be pruned are missing on remote:\n * 1234', 'lfsUnsent'],
    ['error: lint hỏng', undefined],
  ]
  for (const [error, hint] of cases) expect([error, known(error)]).toEqual([error, hint])
})
