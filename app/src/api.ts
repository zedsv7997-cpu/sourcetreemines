import { getVersion } from '@tauri-apps/api/app'
import { Channel, invoke } from '@tauri-apps/api/core'

/** `nested`: là một kho khác nằm trong kho này. */
export interface FileChange { path: string; orig: string | null; index: string; worktree: string; untracked: boolean; conflict: boolean; nested: boolean }
export interface Status {
  branch: string | null; oid: string | null; upstream: string | null; ahead: number; behind: number
  files: FileChange[]; state: 'merge' | 'rebase' | 'am' | 'cherry-pick' | 'revert' | null; mergeMsg: string | null
  /** Nhánh đang được rebase và bước hiện tại trên tổng số. */
  rebasing: string | null; step: [number, number] | null
}
export interface RefLabel { name: string; kind: 'head' | 'branch' | 'remote' | 'tag' }
/** `date`: số giây từ 1970, ở stash cũng vậy. `cut`: chữ quá dài nên chỉ có một phần, đừng ghi lại vào Git. */
export interface Commit { id: string; parents: string[]; author: string; email: string; date: number; refs: RefLabel[]; subject: string; body: string; cut?: boolean }
/** Tên remote, hoặc thẳng một địa chỉ, và tên nhánh ở đó. */
export type Place = [remote: string, branch: string]
/** `upstream` là nơi nhánh lấy về, `target` là nơi nó gửi lên. */
export interface Branch { name: string; id: string; remote: boolean; current: boolean; upstream: Place | null; target: Place | null }
/** `url` để lấy về, `push` là mọi địa chỉ gửi lên. */
export interface Remote { name: string; url: string; push: string[] }
/** `remote` rỗng là mọi remote. */
export interface Fetch { remote: string | null; prune: boolean; tags: boolean; force: boolean }
export interface Pull { remote: string; branch: string; rebase: boolean; commit: boolean; log: boolean; noFf: boolean }
/** Một nhánh sẽ gửi. `track`: gắn nó với nhánh `to` ở đó. */
export interface Send { local: string; to: string; track: boolean }
export interface Tag { name: string; id: string }
export const FLOW_KINDS = ['feature', 'release', 'hotfix'] as const
export type FlowKind = typeof FLOW_KINDS[number]
/** Tên hai nhánh chính, và chữ đứng đầu tên từng loại nhánh và thẻ của Git-flow. */
export type Flow = Record<'production' | 'develop' | 'tag' | FlowKind, string>
/** Nhánh `branch` của Git-flow đã xong. `production` có khi nó phải gộp cả vào nhánh chính, `tag` là thẻ gắn vào đó. */
export interface Finish { branch: string; production: string | null; develop: string; rebase: boolean; tag: { name: string; message: string } | null; delete: boolean }
/** Việc với các tệp lớn mà Git LFS giữ. */
export type LfsContent = 'pull' | 'fetch' | 'checkout' | 'prune'
/** `url` như trong .gitmodules, `open`: đã có trên máy. */
export interface Submodule { path: string; url: string; open: boolean }
export interface Stash { index: number; id: string; date: number; message: string }
/** `id` là commit chứa thay đổi: file chưa theo dõi trong stash nằm ở commit khác. */
export interface CommitFile { status: string; path: string; orig: string | null; id: string }
/** `hunks`: mã từng đoạn, dùng để stage riêng; rỗng nếu không làm theo đoạn được. */
export interface DiffText { text: string; cut: boolean; hunks: string[] }
/** Một dòng của tệp và bản ghi đã viết ra nó. Dòng chưa ghi thì `id` toàn số 0. */
export interface BlameLine { id: string; author: string; text: string }
export interface Blame { lines: BlameLine[]; cut: boolean }
/** `gitlab`: chỉ cần tài khoản GitLab. */
export interface Account { needed: boolean; username: string | null; gitlab: boolean }
/** Tên của tài khoản GitLab trong danh sách, cả máy chỉ có một. */
export const GITLAB = 'gitlab.com'
/** Tài khoản đã thêm vào app. `signedIn`: Windows còn giữ đăng nhập của nó. */
/** Email thật trong những gì sắp gửi. `refs`: các nhánh và thẻ đang gửi. `mine`: có vẻ là của người dùng. */
export interface Exposed { refs: string[]; emails: { name: string; email: string; count: number; mine: boolean }[] }
/** `nickname`: tên mà commit của tài khoản GitHub mang. Chưa đặt thì chưa dùng được. */
export interface AddedAccount { name: string; signedIn: boolean; nickname: string | null }
/** `closed`: những kho trong `repos` đã đóng tab. */
export interface Repos { repos: string[]; closed: string[]; last: string | null }
export type ResetMode = 'soft' | 'mixed' | 'hard'
export type StashOp = 'apply' | 'pop' | 'drop'
export type HunkOp = 'stage' | 'unstage' | 'discard'
export type Side = 'mine' | 'theirs'
export type Ignore = { by: 'paths' | 'extensions'; what: string[] } | { by: 'pattern'; what: string }
export type Step = 'continue' | 'skip' | 'abort'
/** `files`: những tệp này trên đĩa. `commits`: cũ nhất trước. */
export type PatchSource = { from: 'files' | 'commits'; what: string[] }
/** `commit`: tạo lại cả bản ghi. `strip`: số thư mục bỏ đi ở đầu mỗi tên. `base`: đặt vào thư mục này của kho. */
export interface PatchUse { mode: 'files' | 'index' | 'commit'; dry: boolean; strip: number; base: string }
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
  deleteRepo: (path: string) => invoke<Repos>('delete_repo', { path }),
  /** Những cài đặt cần hỏi khi một lệnh khác báo lỗi UNTRUSTED. */
  risks: (repo: string) => invoke<string[]>('risks', { repo }),
  trustRepo: (repo: string, shown: string[]) => invoke<void>('trust_repo', { repo, shown }),
  /** Kho đổi thì gọi `changed` với lúc đổi, tính bằng mili giây từ 1970; `git` là false nếu chỉ có tệp với index đổi. Mỗi lúc chỉ theo dõi một kho. */
  watch: (repo: string, changed: (at: number, git: boolean) => void) => invoke<void>('watch', { repo, changed: new Channel<[number, boolean]>(told => changed(...told)) }),
  unwatch: (repo: string) => invoke<void>('unwatch', { repo }),

  status: (repo: string) => invoke<Status>('status', { repo }),
  log: (repo: string, count: number, view: LogView) => invoke<Commit[]>('log', { repo, count, view }),
  /** Tìm trong cả lịch sử, lấy `count` kết quả mới nhất. */
  search: (repo: string, view: LogView, text: string, count: number) => invoke<Commit[]>('search', { repo, view, text, count }),
  /** Nhánh trên remote mà gửi đè sẽ đụng tới, và những commit sẽ bị thay ở đó. */
  replaced: (repo: string) => invoke<[string, Commit[]]>('replaced', { repo }),
  /** Đọc từ cài đặt của kho. Chưa bật Git-flow thì `flow` là `null`. */
  settings: (repo: string) => invoke<{ branches: Branch[]; flow: Flow | null; account: Account; identity: string }>('settings', { repo }),
  remotes: (repo: string) => invoke<Remote[]>('remotes', { repo }),
  /** Người dùng đã cài sẵn là lấy về nhánh này thì rebase. */
  rebases: (repo: string, branch: string) => invoke<boolean>('rebases', { repo, branch }),
  /** Số commit ở chỗ đang đứng mà không nhánh hay thẻ nào giữ. */
  orphans: (repo: string) => invoke<number>('orphans', { repo }),
  tags: (repo: string) => invoke<Tag[]>('tags', { repo }),
  onlyOn: (repo: string, name: string, remote: boolean) => invoke<number>('only_on', { repo, name, remote }),
  stashes: (repo: string) => invoke<Stash[]>('stashes', { repo }),
  submodules: (repo: string) => invoke<Submodule[]>('submodules', { repo }),
  commitFiles: (repo: string, id: string) => invoke<CommitFile[]>('commit_files', { repo, id }),
  stashFiles: (repo: string, id: string) => invoke<CommitFile[]>('stash_files', { repo, id }),
  diffFile: (repo: string, file: FileChange, staged: boolean) => invoke<DiffText>('diff_file', { repo, file, staged }),
  diffCommit: (repo: string, file: CommitFile) => invoke<DiffText>('diff_commit', { repo, file }),
  /** Tệp hiện trước khi mở commit này, kèm diff: tệp `path` nếu có, không thì tệp đứng đầu danh sách xếp theo `order`. */
  firstDiff: (repo: string, id: string, path: string | null, order: string) => invoke<[CommitFile, DiffText] | null>('first_diff', { repo, id, path, order }),
  /** Các byte của bản cũ hoặc bản mới, rỗng khi không có bản đó. Tệp xung đột thì là của bên này và của bên kia. */
  imageFile: (repo: string, file: FileChange, staged: boolean, old: boolean) => invoke<ArrayBuffer>('image_file', { repo, file, staged, old }),
  imageCommit: (repo: string, file: CommitFile, old: boolean) => invoke<ArrayBuffer>('image_commit', { repo, file, old }),
  /** `id` rỗng: tệp trên đĩa. */
  blame: (repo: string, path: string, id: string | null) => invoke<Blame>('blame', { repo, path, id }),
  lastCommit: (repo: string) => invoke<{ message: string; pushed: boolean }>('last_commit', { repo }),

  stage: (repo: string, paths: string[]) => invoke<void>('stage', { repo, paths }),
  unstage: (repo: string, paths: string[]) => invoke<void>('unstage', { repo, paths }),
  discard: (repo: string, paths: string[]) => invoke<void>('discard', { repo, paths }),
  resolve: (repo: string, paths: string[], side: Side) => invoke<void>('resolve', { repo, paths, side }),
  ignore: (repo: string, what: Ignore) => invoke<void>('ignore', { repo, what }),
  stopTracking: (repo: string, paths: string[]) => invoke<void>('stop_tracking', { repo, paths }),
  /** `lines`: chỉ làm với các dòng này của đoạn, đếm từ 0. */
  hunk: (repo: string, path: string, id: string, lines: number[] | null, op: HunkOp) => invoke<void>('hunk', { repo, path, id, lines, op }),
  /** `each`: mỗi commit một tệp, đánh số sau tên của `file`. */
  createPatch: (repo: string, file: string, source: PatchSource, each: boolean) => invoke<void>('create_patch', { repo, file, source, each }),
  patchHasCommit: (repo: string, file: string) => invoke<boolean>('patch_has_commit', { repo, file }),
  applyPatch: (repo: string, file: string, how: PatchUse) => invoke<void>('apply_patch', { repo, file, how }),
  commit: (repo: string, message: string, amend: boolean) => invoke<void>('commit', { repo, message, amend }),
  createBranch: (repo: string, name: string, start: string) => invoke<void>('create_branch', { repo, name, start }),
  checkout: (repo: string, name: string, remote: boolean) => invoke<void>('checkout', { repo, name, remote }),
  checkoutCommit: (repo: string, id: string) => invoke<void>('checkout_commit', { repo, id }),
  renameBranch: (repo: string, name: string, to: string) => invoke<void>('rename_branch', { repo, name, to }),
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
  openFile: (repo: string, path: string) => invoke<void>('open_file', { repo, path }),
  showFile: (repo: string, path: string) => invoke<void>('show_file', { repo, path }),
  openFolder: (repo: string) => invoke<void>('open_folder', { repo }),
  openRemote: (repo: string) => invoke<void>('open_remote', { repo }),
  openTerminal: (repo: string) => invoke<void>('open_terminal', { repo }),

  fetch: (repo: string, how: Fetch) => invoke<void>('fetch', { repo, how }),
  pull: (repo: string, how: Pull) => invoke<void>('pull', { repo, how }),
  /** Gửi nhánh đang đứng tới đúng nơi nó gắn với. */
  push: (repo: string, force: boolean) => invoke<void>('push', { repo, force }),
  pushTo: (repo: string, remote: string, branches: Send[], tags: boolean) => invoke<void>('push_to', { repo, remote, branches, tags }),
  addRemote: (repo: string, name: string, url: string) => invoke<void>('add_remote', { repo, name, url }),
  /** `url` rỗng thì giữ địa chỉ cũ. */
  editRemote: (repo: string, name: string, to: string, url: string | null) => invoke<void>('edit_remote', { repo, name, new: to, url }),
  deleteRemote: (repo: string, name: string) => invoke<void>('delete_remote', { repo, name }),
  pushTag: (repo: string, name: string) => invoke<void>('push_tag', { repo, name }),
  hideEmails: (repo: string, refs: string[], hide: string[], keep: string[]) => invoke<void>('hide_emails', { repo, refs, hide, keep }),
  deleteRemoteBranch: (repo: string, name: string) => invoke<void>('delete_remote_branch', { repo, name }),
  clone: (url: string, dest: string, account: string | null) => invoke<void>('clone_repo', { url, dest, account }),
  /** Đưa submodule tới commit mà kho này ghi, chưa có trên máy thì lấy về. `path` rỗng là mọi submodule. */
  updateSubmodule: (repo: string, path: string | null) => invoke<void>('update_submodule', { repo, path }),
  /** `inside`: mở luôn những submodule nằm trong nó. */
  addSubmodule: (repo: string, url: string, path: string, branch: string, inside: boolean) => invoke<void>('add_submodule', { repo, url, path, branch, inside }),
  setSubmoduleUrl: (repo: string, path: string, url: string) => invoke<void>('set_submodule_url', { repo, path, url }),
  removeSubmodule: (repo: string, path: string) => invoke<void>('remove_submodule', { repo, path }),
  /** Kho đã bật Git LFS. */
  lfsReady: (repo: string) => invoke<boolean>('lfs_ready', { repo }),
  lfsInit: (repo: string) => invoke<void>('lfs_init', { repo }),
  /** Các mẫu tên tệp Git LFS giữ. */
  lfsPatterns: (repo: string) => invoke<string[]>('lfs_patterns', { repo }),
  lfsTrack: (repo: string, patterns: string[]) => invoke<void>('lfs_track', { repo, patterns }),
  lfsUntrack: (repo: string, pattern: string) => invoke<void>('lfs_untrack', { repo, pattern }),
  /** `remote` rỗng thì Git LFS tự chọn. */
  lfsContent: (repo: string, what: LfsContent, remote: string | null) => invoke<void>('lfs_content', { repo, what, remote }),
  initFlow: (repo: string, flow: Flow) => invoke<void>('init_flow', { repo, flow }),
  finishFlow: (repo: string, how: Finish) => invoke<void>('finish_flow', { repo, how }),
  /** Nơi repo cần mà chưa đăng nhập được. */
  missingAccount: (repo: string) => invoke<'github' | 'gitlab' | null>('missing_account', { repo }),
  anySignedIn: () => invoke<boolean>('any_signed_in'),
  listAccounts: () => invoke<AddedAccount[]>('list_accounts'),
  windowsAccounts: () => invoke<string[]>('windows_accounts'),
  addAccount: (name: string) => invoke<void>('add_account', { name }),
  removeAccount: (name: string) => invoke<void>('remove_account', { name }),
  setNickname: (name: string, nickname: string) => invoke<void>('set_nickname', { name, nickname }),
  login: () => invoke<string[]>('login'),
  loginGitlab: () => invoke<void>('login_gitlab'),
  setAccount: (repo: string, username: string) => invoke<void>('set_account', { repo, username }),
  cancel: () => invoke<void>('cancel'),
  version: getVersion,
  /** Bản mới hơn bản đang chạy, không có thì `null`. */
  newVersion: () => invoke<string | null>('new_version'),
  /** Tải và cài bản mới. Cài được thì app tự tắt rồi mở lại, nên chỉ trả lời khi lỗi. */
  updateApp: () => invoke<void>('update_app'),
}
