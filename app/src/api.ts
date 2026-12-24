import { invoke } from '@tauri-apps/api/core'

/** `nested`: là một kho khác nằm trong kho này. */
export interface FileChange { path: string; orig: string | null; index: string; worktree: string; untracked: boolean; conflict: boolean; nested: boolean }
export interface Status {
  branch: string | null; oid: string | null; upstream: string | null; ahead: number; behind: number
  files: FileChange[]; state: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | null; mergeMsg: string | null
  /** Nhánh đang được rebase và bước hiện tại trên tổng số. */
  rebasing: string | null; step: [number, number] | null
}
export interface RefLabel { name: string; kind: 'head' | 'branch' | 'remote' | 'tag' }
/** `date`: số giây từ 1970, ở stash cũng vậy. */
export interface Commit { id: string; parents: string[]; author: string; email: string; date: number; refs: RefLabel[]; subject: string; body: string }
export interface Branch { name: string; id: string; remote: boolean; current: boolean }
export interface Tag { name: string; id: string }
export interface Stash { index: number; id: string; date: number; message: string }
/** `id` là commit chứa thay đổi: file chưa theo dõi trong stash nằm ở commit khác. */
export interface CommitFile { status: string; path: string; orig: string | null; id: string }
/** `hunks`: mã từng đoạn, dùng để stage riêng; rỗng nếu không làm theo đoạn được. */
export interface DiffText { text: string; cut: boolean; hunks: string[] }
/** `gitlab`: chỉ cần tài khoản GitLab. */
export interface Account { needed: boolean; username: string | null; github: boolean; gitlab: boolean }
/** Tên của tài khoản GitLab trong danh sách, cả máy chỉ có một. */
export const GITLAB = 'gitlab.com'
/** Tài khoản đã thêm vào app. `signedIn`: Windows còn giữ đăng nhập của nó. */
export interface AddedAccount { name: string; signedIn: boolean }
/** `closed`: những kho trong `repos` đã đóng tab. */
export interface Repos { repos: string[]; closed: string[]; last: string | null }
export type ResetMode = 'soft' | 'mixed' | 'hard'
export type StashOp = 'apply' | 'pop' | 'drop'
export type HunkOp = 'stage' | 'unstage' | 'discard'
export type Step = 'continue' | 'skip' | 'abort'
/** Một dòng của danh sách rebase. Có `message` thì làm xong dòng này sẽ đặt lại nội dung commit. */
export interface Todo { id: string; action: 'pick' | 'fixup' | 'drop'; message: string | null }

/** Phần lịch sử cần xem: mọi nhánh hay chỉ nhánh đang đứng, có kèm nhánh trên remote không, xếp theo ngày hay theo nhánh. */
export interface LogView { all: boolean; remotes: boolean; date: boolean }

/** Số commit tải thêm mỗi lần. */
export const PAGE = 500

export const api = {
  repos: () => invoke<Repos>('repos'),
  openRepo: (path: string) => invoke<string>('open_repo', { path }),
  createRepo: (path: string) => invoke<void>('create_repo', { path }),
  closeRepo: (path: string) => invoke<void>('close_repo', { path }),
  removeRepo: (path: string) => invoke<Repos>('remove_repo', { path }),
  /** Những cài đặt cần hỏi khi một lệnh khác báo lỗi UNTRUSTED. */
  risks: (repo: string) => invoke<string[]>('risks', { repo }),
  trustRepo: (repo: string, shown: string[]) => invoke<void>('trust_repo', { repo, shown }),

  status: (repo: string) => invoke<Status>('status', { repo }),
  log: (repo: string, count: number, view: LogView) => invoke<Commit[]>('log', { repo, count, view }),
  /** Tìm trong cả lịch sử, lấy `count` kết quả mới nhất. */
  search: (repo: string, view: LogView, text: string, count: number) => invoke<Commit[]>('search', { repo, view, text, count }),
  /** Nhánh trên remote mà gửi đè sẽ đụng tới, và những commit sẽ bị thay ở đó. */
  replaced: (repo: string) => invoke<[string, Commit[]]>('replaced', { repo }),
  identity: (repo: string) => invoke<string>('identity', { repo }),
  branches: (repo: string) => invoke<Branch[]>('branches', { repo }),
  tags: (repo: string) => invoke<Tag[]>('tags', { repo }),
  onlyOn: (repo: string, name: string, remote: boolean) => invoke<number>('only_on', { repo, name, remote }),
  stashes: (repo: string) => invoke<Stash[]>('stashes', { repo }),
  commitFiles: (repo: string, id: string) => invoke<CommitFile[]>('commit_files', { repo, id }),
  stashFiles: (repo: string, id: string) => invoke<CommitFile[]>('stash_files', { repo, id }),
  diffFile: (repo: string, file: FileChange, staged: boolean) => invoke<DiffText>('diff_file', { repo, file, staged }),
  diffCommit: (repo: string, file: CommitFile) => invoke<DiffText>('diff_commit', { repo, file }),
  lastCommit: (repo: string) => invoke<{ message: string; pushed: boolean }>('last_commit', { repo }),

  stage: (repo: string, paths: string[]) => invoke<void>('stage', { repo, paths }),
  unstage: (repo: string, paths: string[]) => invoke<void>('unstage', { repo, paths }),
  discard: (repo: string, paths: string[]) => invoke<void>('discard', { repo, paths }),
  /** `lines`: chỉ làm với các dòng này của đoạn, đếm từ 0. */
  hunk: (repo: string, path: string, id: string, lines: number[] | null, op: HunkOp) => invoke<void>('hunk', { repo, path, id, lines, op }),
  commit: (repo: string, message: string, amend: boolean) => invoke<void>('commit', { repo, message, amend }),
  createBranch: (repo: string, name: string, start: string) => invoke<void>('create_branch', { repo, name, start }),
  checkout: (repo: string, name: string, remote: boolean) => invoke<void>('checkout', { repo, name, remote }),
  merge: (repo: string, branch: string) => invoke<void>('merge', { repo, branch }),
  rebase: (repo: string, onto: string) => invoke<void>('rebase', { repo, onto }),
  /** `todo` xếp từ commit cũ tới mới. */
  rearrange: (repo: string, todo: Todo[]) => invoke<void>('rearrange', { repo, todo }),
  cherryPick: (repo: string, id: string) => invoke<void>('cherry_pick', { repo, id }),
  revert: (repo: string, id: string) => invoke<void>('revert', { repo, id }),
  resume: (repo: string, step: Step) => invoke<void>('resume', { repo, step }),
  deleteBranch: (repo: string, name: string) => invoke<void>('delete_branch', { repo, name }),
  createTag: (repo: string, name: string, id: string, message: string) => invoke<void>('create_tag', { repo, name, id, message }),
  deleteTag: (repo: string, name: string) => invoke<void>('delete_tag', { repo, name }),
  reset: (repo: string, id: string, mode: ResetMode) => invoke<void>('reset', { repo, id, mode }),
  stashPush: (repo: string, message: string, untracked: boolean) => invoke<void>('stash_push', { repo, message, untracked }),
  stashOp: (repo: string, s: Stash, op: StashOp) => invoke<void>('stash_op', { repo, index: s.index, id: s.id, op }),
  editConflict: (repo: string, path: string) => invoke<void>('edit_conflict', { repo, path }),
  openFolder: (repo: string) => invoke<void>('open_folder', { repo }),
  openRemote: (repo: string) => invoke<void>('open_remote', { repo }),
  openTerminal: (repo: string) => invoke<void>('open_terminal', { repo }),

  fetch: (repo: string) => invoke<void>('fetch', { repo }),
  pull: (repo: string) => invoke<void>('pull', { repo }),
  push: (repo: string, force: boolean) => invoke<void>('push', { repo, force }),
  pushTag: (repo: string, name: string) => invoke<void>('push_tag', { repo, name }),
  deleteRemoteBranch: (repo: string, name: string) => invoke<void>('delete_remote_branch', { repo, name }),
  clone: (url: string, parent: string, account: string | null) => invoke<string>('clone_repo', { url, parent, account }),
  account: (repo: string) => invoke<Account>('account', { repo }),
  /** Nơi repo cần mà chưa đăng nhập được. */
  missingAccount: (repo: string) => invoke<'github' | 'gitlab' | null>('missing_account', { repo }),
  anySignedIn: () => invoke<boolean>('any_signed_in'),
  listAccounts: () => invoke<AddedAccount[]>('list_accounts'),
  windowsAccounts: () => invoke<string[]>('windows_accounts'),
  addAccount: (name: string) => invoke<void>('add_account', { name }),
  removeAccount: (name: string) => invoke<void>('remove_account', { name }),
  login: () => invoke<string[]>('login'),
  loginGitlab: () => invoke<void>('login_gitlab'),
  setAccount: (repo: string, username: string) => invoke<void>('set_account', { repo, username }),
  cancel: () => invoke<void>('cancel'),
}
