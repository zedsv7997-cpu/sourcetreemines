import { invoke } from '@tauri-apps/api/core'

export interface FileChange { path: string; orig: string | null; index: string; worktree: string; untracked: boolean; conflict: boolean }
export interface Status {
  branch: string | null; oid: string | null; upstream: string | null; ahead: number; behind: number
  files: FileChange[]; state: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | null; mergeMsg: string | null
}
export interface RefLabel { name: string; kind: 'head' | 'branch' | 'remote' | 'tag' }
export interface Commit { id: string; parents: string[]; author: string; date: string; refs: RefLabel[]; subject: string; body: string }
export interface Branch { name: string; remote: boolean; current: boolean }
export interface Stash { index: number; id: string; date: string; message: string }
export interface CommitFile { status: string; path: string; orig: string | null }
export interface DiffText { text: string; cut: boolean }
export interface Account { needed: boolean; username: string | null }
export interface Repos { repos: string[]; last: string | null }
export type ResetMode = 'soft' | 'mixed' | 'hard'
export type StashOp = 'apply' | 'pop' | 'drop'

/** Số commit mỗi trang, khớp với PAGE trong read.rs. */
export const PAGE = 500

export const api = {
  repos: () => invoke<Repos>('repos'),
  openRepo: (path: string) => invoke<string>('open_repo', { path }),
  removeRepo: (path: string) => invoke<Repos>('remove_repo', { path }),

  status: (repo: string) => invoke<Status>('status', { repo }),
  log: (repo: string, skip: number) => invoke<Commit[]>('log', { repo, skip }),
  branches: (repo: string) => invoke<Branch[]>('branches', { repo }),
  stashes: (repo: string) => invoke<Stash[]>('stashes', { repo }),
  commitFiles: (repo: string, id: string) => invoke<CommitFile[]>('commit_files', { repo, id }),
  diffFile: (repo: string, path: string, staged: boolean) => invoke<DiffText>('diff_file', { repo, path, staged }),
  diffCommit: (repo: string, id: string, path: string) => invoke<DiffText>('diff_commit', { repo, id, path }),
  lastCommit: (repo: string) => invoke<{ message: string; pushed: boolean }>('last_commit', { repo }),

  stage: (repo: string, paths: string[]) => invoke<void>('stage', { repo, paths }),
  unstage: (repo: string, paths: string[]) => invoke<void>('unstage', { repo, paths }),
  discard: (repo: string, paths: string[]) => invoke<void>('discard', { repo, paths }),
  commit: (repo: string, message: string, amend: boolean) => invoke<void>('commit', { repo, message, amend }),
  createBranch: (repo: string, name: string, start: string) => invoke<void>('create_branch', { repo, name, start }),
  checkout: (repo: string, name: string, remote: boolean) => invoke<void>('checkout', { repo, name, remote }),
  merge: (repo: string, branch: string) => invoke<void>('merge', { repo, branch }),
  mergeAbort: (repo: string) => invoke<void>('merge_abort', { repo }),
  reset: (repo: string, id: string, mode: ResetMode) => invoke<void>('reset', { repo, id, mode }),
  stashPush: (repo: string, message: string, untracked: boolean) => invoke<void>('stash_push', { repo, message, untracked }),
  stashOp: (repo: string, s: Stash, op: StashOp) => invoke<void>('stash_op', { repo, index: s.index, id: s.id, op }),
  editConflict: (repo: string, path: string) => invoke<void>('edit_conflict', { repo, path }),

  fetch: (repo: string) => invoke<void>('fetch', { repo }),
  pull: (repo: string) => invoke<void>('pull', { repo }),
  push: (repo: string) => invoke<void>('push', { repo }),
  clone: (url: string, parent: string, account: string | null) => invoke<string>('clone_repo', { url, parent, account }),
  account: (repo: string) => invoke<Account>('account', { repo }),
  listAccounts: () => invoke<string[]>('list_accounts'),
  login: () => invoke<void>('login'),
  setAccount: (repo: string, username: string) => invoke<void>('set_account', { repo, username }),
  accountHint: (error: string) => invoke<boolean>('account_hint', { error }),
  cancel: () => invoke<void>('cancel'),
}
