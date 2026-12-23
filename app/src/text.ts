import type { HunkOp, ResetMode, StashOp, Status, Step } from './api'

/** Toàn bộ chữ của app, mỗi thứ tiếng một bộ trọn vẹn. Bản tiếng Việt dịch cả thuật ngữ Git. */

type State = NonNullable<Status['state']>
/** Ba câu của một việc: đang làm, làm xong, và không làm được. */
export interface Job { doing: string; done: string; failed: string }

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const job = (base: string, ing: string, ed: string, rest = ''): Job =>
  ({ doing: `${ing}${rest}…`, done: `${ed}${rest}`, failed: `Could not ${base}${rest}` })

const en = {
  // cửa sổ và thanh trên cùng
  minimize: 'Minimize', maximize: 'Maximize', restore: 'Restore', closeWindow: 'Close',
  noRepo: 'No repo', here: 'Current branch', detached: 'Detached HEAD',
  fetch: 'Fetch', fetchTitle: 'See what is new on the remote without touching your branch',
  pull: 'Pull', pullTitle: 'Bring new commits into the current branch',
  push: 'Push', pushTitle: 'Send your commits to the remote',
  morePush: 'Other ways to push', forcePush: 'Force push…',
  stash: 'Stash', stashTitle: 'Put your changes aside',
  chooseAccount: 'Choose account', accountTitle: 'GitHub account for this repo',
  addRepo: 'Add existing repo…', cloneRepo: 'Clone repo…',
  removeRepo: (name: string) => `Remove ${name} from the list (keeps the files)`,
  language: 'Language', pickRepo: 'Choose a repo folder',
  theme: 'Appearance', themeSystem: 'Follow Windows', themeLight: 'Light', themeDark: 'Dark',

  // màn hình khi chưa có gì để hiện
  noGit: 'Git was not found on this computer', noGitHelp: 'Install Git for Windows from git-scm.com, then open the app again.',
  opening: 'Opening repo…', notOpened: (name: string) => `Could not open ${name}`,
  firstRepo: 'Add your first repo', firstRepoHelp: 'Choose a repo folder that is already on this computer, or clone one.',

  // lỗi
  gitError: 'Git reported an error', repoNotOpened: 'Could not open the repo',
  switchAccount: 'Switch account', dismiss: 'Dismiss', details: 'What Git said', loading: 'Loading', notices: 'Notifications',

  // thanh bên
  workspace: 'Workspace',
  changes: 'Changes', history: 'History', branches: 'Branches', remote: 'Remote', tags: 'Tags', stashes: 'Stashes',
  commitNav: 'Commit', mergeBtn: 'Merge', mergeTitle: (here: string) => `Merge another branch into ${here}`, newTag: 'Tag',
  openFolder: 'Explorer', openFolderTitle: 'Open the repo folder in File Explorer',
  openTerminal: 'Terminal', openTerminalTitle: 'Open a terminal in the repo folder',
  syncWith: 'Sync', switchBranch: 'Switch branch',
  newBranch: 'New branch', actionsFor: (name: string) => `Actions for ${name}`, actions: 'Actions',
  currentBranchTag: 'current', switchTo: (name: string) => `Switch to ${name}`,
  branchHelp: 'Click to show it in the history, double-click to check it out', tagHelp: 'Click to show it in the history',
  unnamedStash: (branch: string | null) => branch ? `Unnamed, from ${branch}` : 'Unnamed',

  // thay đổi
  step1: 'Step 1 · Pick changes', step2: 'Step 2 · Write & commit',
  changedFiles: 'Changed files', conflicts: 'Conflicts', staged: 'Staged', unstaged: 'Unstaged',
  stagedHint: 'Check files below to include them in the next commit.',
  stageAll: 'Stage all', unstageAll: 'Unstage all', discard: 'Discard…', discardOne: (path: string) => `Discard changes in ${path}`,
  stageOne: (path: string) => `Stage ${path}`, unstageOne: (path: string) => `Unstage ${path}`,
  openFile: 'Open file', resolved: 'Mark resolved', stageFile: 'Stage file', unstageFile: 'Unstage file',
  stagePart: (lines: number) => lines ? `Stage ${count(lines, 'line')}` : 'Stage hunk',
  unstagePart: (lines: number) => lines ? `Unstage ${count(lines, 'line')}` : 'Unstage hunk',
  discardPart: (lines: number) => lines ? `Discard ${count(lines, 'line')}…` : 'Discard hunk…',
  lineHelp: 'Click or drag over changed lines to work with only those lines',
  lineTip: 'Tip: click or drag line numbers to pick individual changed lines.',
  pickedLines: (lines: number) => `${count(lines, 'line')} selected`, clearPicked: 'Clear selection',
  noChanges: 'No changes', noChangesHelp: 'Edit files in the repo, then come back here to commit.',
  nested: 'This folder is another repo inside this one.',
  message: 'Commit message', messagePlaceholder: 'Describe what changed (Ctrl+Enter to commit)…',
  amend: 'Amend', amendTitle: 'Change the last commit instead of making a new one',
  amendPushed: 'This commit is already pushed. After amending it you will have to force push.',
  readyToCommit: (files: number) => `Ready to commit ${count(files, 'file')}`,
  needStaged: 'Stage at least 1 file above to commit',
  commitTo: (branch: string | null) => branch ? `Commit to ${branch}` : 'Commit',

  // việc đang dở
  inProgress: (state: State, branch: string | null, step: [number, number] | null) => state === 'rebase'
    ? `Rebasing${branch ? ` ${branch}` : ''}${step ? ` (step ${step[0]} of ${step[1]})` : ''}.`
    : `${{ merge: 'Merge', 'cherry-pick': 'Cherry-pick', revert: 'Revert' }[state]} in progress.`,
  conflictsLeft: (n: number) => `${count(n, 'conflicted file')} left: open ${n === 1 ? 'it' : 'each one'} to fix it, then click Mark resolved.`,
  mergeReady: 'All conflicts are resolved. Commit to finish.', resumeReady: 'All conflicts are resolved. Click Continue.',
  nothingToAdd: 'This commit has nothing left to add. Click Skip this commit.',
  abort: (state: State) => `Abort ${state}…`, skip: 'Skip this commit', resume: 'Continue',

  // lịch sử
  commitList: 'Commit history', commitFiles: 'Files in this commit', loadMore: 'Load older commits', headHere: 'HEAD',
  colGraph: 'Graph', colDescription: 'Description', colAuthor: 'Author', colDate: 'Date', colCommit: 'ID',
  searchCommits: 'Filter commits by message, author, or ID…', clearSearch: 'Clear filter', noSearchResults: 'No matching commits found.',
  copyId: 'Copy commit ID', copiedId: 'Copied commit ID',
  noCommits: 'No commits yet', noCommitsHelp: 'Stage some files under Changes, then make the first commit.',
  yesterday: 'Yesterday', stashedAt: (date: string) => `Stashed ${date}`,
  apply: 'Apply', applyTitle: 'Bring the changes back and keep the stash',
  pop: 'Pop', popTitle: 'Bring the changes back, then delete the stash', deleteStash: 'Delete…',
  fromPath: (path: string) => `from ${path}`,
  /** Chữ ở cuối dòng và lời giải thích khi rê chuột. */
  kinds: {
    A: ['New', 'Added'], '?': ['New', 'Untracked'], M: ['Modified', 'Modified'], T: ['Type', 'Type changed'],
    D: ['Deleted', 'Deleted'], R: ['Renamed', 'Renamed'], C: ['Copied', 'Copied'], U: ['Conflict', 'Conflict'],
  } as Record<string, [string, string]>,

  // nội dung thay đổi
  lines: (from: number, to: number) => to > from ? `Lines ${from}–${to}` : `Line ${from}`,
  noNewline: 'No newline at end of file', cut: 'This change is too long, so only part of it is shown.',
  binary: 'Binary file, its changes cannot be shown.', newEmpty: 'New file, still empty.', deletedEmpty: 'An empty file was deleted.',
  modeOnly: (from: string, to: string) => `Only the file mode changed, from ${from} to ${to}.`,
  renameOnly: 'Only renamed, the content is the same.', same: 'No difference in content.',

  // menu
  checkout: 'Check out', mergeInto: (here: string) => `Merge into ${here}`, rebaseOnto: (here: string) => `Rebase ${here} onto this…`,
  branchHere: 'Create branch here…', tagHere: 'Create tag here…', deleteBranch: 'Delete branch…', deleteRemoteBranch: 'Delete branch on the remote…',
  pushTag: 'Push tag', deleteTag: 'Delete tag…', revert: 'Revert this commit', cherryPick: (here: string) => `Cherry-pick onto ${here}`,
  rearrange: 'Interactive rebase from here…', rearrangeBlocked: 'Interactive rebase (blocked by a merge commit)',
  resetHere: (here: string) => `Reset ${here} to here…`,
  applyKeep: 'Apply (keep the stash)', popDelete: 'Pop (then delete the stash)', dropStash: 'Delete stash…',
  cutText: 'Cut', copyText: 'Copy', pasteText: 'Paste',

  // hộp thoại
  cancel: 'Cancel', stop: 'Cancel',
  whichAccount: 'Which GitHub account does this repo use?',
  whichAccountHelp: 'The app tests the connection first and saves the account only if it works. The terminal will use it for this repo too.',
  accounts: 'GitHub accounts', inUse: 'in use', loadingAccounts: 'Loading accounts…',
  testing: (name: string) => `Testing the connection as ${name}…`,
  noAccess: (name: string) => `${name} cannot access this repo. Choose another account.`,
  noAccounts: 'No accounts yet. Sign in to GitHub, or take an account that Windows already has.',
  signIn: 'Sign in using the browser window that just opened…', useAccount: 'Use this account',
  signInGitHub: 'Sign in to GitHub…', fromWindows: 'Take from Windows…', signedOut: 'signed out',
  inWindows: 'Accounts Windows already has', noneInWindows: 'Windows has no other GitHub accounts.',
  addNamed: (name: string) => `Add ${name}`, removeNamed: (name: string) => `Remove ${name} from the list`,
  cloneTitle: 'Clone repo', repoUrl: 'Repo URL', intoFolder: 'Put it in folder', browse: 'Browse…', clone: 'Clone', cloning: 'Cloning…',
  branchTitle: 'Create branch', branchFrom: (from: string) => `Starts at ${from}. You will be switched to the new branch.`, branchName: 'Branch name',
  tagTitle: 'Create tag', tagOn: (on: string) => `Marks ${on}.`, tagName: 'Tag name', tagNote: 'Message (optional)', tagPush: 'Push this tag to the remote too',
  stashDialog: 'Stash changes', stashHelp: 'Your files go back to the last commit. Get the changes back with Apply or Pop.',
  stashName: 'Name (optional)', stashUntracked: 'Include untracked files',
  resetTitle: (branch: string) => `Reset ${branch} to this commit?`,
  resetHelp: (commit: string, branch: string) => `${commit}. Newer commits will no longer be on ${branch}.`,
  resetModes: 'What to do with the changes',
  /** Tên, giải thích, chữ trên nút. */
  reset: {
    soft: ['Soft', 'Keep all changes, staged.', 'Soft reset'],
    mixed: ['Mixed', 'Keep all changes, unstaged.', 'Mixed reset'],
    hard: ['Hard', 'Reset files to this commit and delete all later and uncommitted changes. This cannot be undone.', 'Hard reset'],
  } as Record<ResetMode, [string, string, string]>,
  rearrangeTitle: (branch: string) => `Interactive rebase of ${branch}`,
  rearrangeHelp: 'Newest on top. Drag a commit, or press Alt+↑ and Alt+↓, to move it. Click one to edit its message.',
  move: 'Drag to move', squash: 'Squash', squashTitle: 'Combine it with the commit below', drop: 'Drop', dropTitle: 'Remove this commit from the branch',
  dropped: 'This commit will be removed together with its changes.',
  rearrangePushed: 'Some of these commits are already pushed. You will have to force push afterwards.', rearrangeRun: 'Rebase',

  // xác nhận
  rebaseTitle: (here: string, onto: string) => `Rebase ${here} onto ${onto}?`,
  rebaseHelp: (here: string, onto: string, pushed: boolean) =>
    `The commits that are only on ${here} will be rewritten on top of ${onto}.${pushed ? ' If they are already pushed, you will have to force push afterwards.' : ''}`,
  rebase: 'Rebase',
  deleteBranchTitle: (name: string, remote: boolean) => `Delete branch ${name}${remote ? ' on the remote' : ''}?`,
  deleteBranchHelp: (lost: number, remote: boolean) =>
    (lost ? `${count(lost, 'commit')} ${lost === 1 ? 'exists' : 'exist'} only on this branch and will be lost.` : 'No commits will be lost: they are all on other branches.')
      + (remote ? ' Nobody who shares this repo will see this branch any more.' : ''),
  deleteBranchRun: 'Delete branch',
  deleteTagTitle: (name: string) => `Delete tag ${name}?`, deleteTagHelp: 'Only on this computer. If the tag was pushed, it stays on the remote.', deleteTagRun: 'Delete tag',
  dropStashTitle: 'Delete this stash?', dropStashHelp: 'The changes in it will be lost.', dropStashRun: 'Delete stash',
  discardTitle: (files: number) => files > 1 ? `Discard changes in ${files} files?` : 'Discard changes in this file?',
  discardUntracked: (path: string) => `${path} (the file is deleted)`,
  discardHelp: (gone: number) => gone ? `This cannot be undone. ${count(gone, 'untracked file')} will be deleted from the disk.` : 'This cannot be undone.',
  discardRun: 'Discard',
  discardPartTitle: (lines: number) => lines ? `Discard ${lines === 1 ? 'this line' : `these ${lines} lines`}?` : 'Discard this hunk?',
  discardPartHelp: 'This cannot be undone.',
  abortTitle: (state: State) => `Abort the ${state}?`,
  abortHelp: (state: State) => `Everything goes back to how it was before the ${state}. Conflicts you already fixed will be lost.`,
  abortRun: (state: State) => `Abort ${state}`,
  skipTitle: 'Skip this commit?',
  skipHelp: (state: State): string => state === 'rebase' ? 'The commit will no longer be on the branch when the rebase is done.' : 'What you fixed for this commit will be lost.',
  skipRun: 'Skip',
  forceTitle: (branch: string) => `Force push ${branch}?`,
  forceHelp: (lost: number, target: string) => lost
    ? `The ${lost === 1 ? 'commit' : `${lost} commits`} below on ${target} will be replaced by your local branch. Git will refuse if there are commits there that you never fetched.`
    : `No commits on ${target} will be lost.`,
  forceRun: 'Force push',

  // từng việc
  fetched: (behind: number) => behind ? `Fetched, ${count(behind, 'new commit')} to pull` : 'Fetched, nothing new to pull',
  jobs: {
    fetch: job('fetch', 'Fetching', 'Fetched'),
    pull: job('pull', 'Pulling', 'Pulled'),
    push: (branch: string | null) => job('push', 'Pushing', 'Pushed', branch ? ` ${branch}` : ''),
    forcePush: (branch: string) => job('force push', 'Force pushing', 'Force pushed', ` ${branch}`),
    commit: (branch: string | null) => job('commit', 'Committing', 'Committed', branch ? ` to ${branch}` : ''),
    amend: job('amend', 'Amending', 'Amended', ' the last commit'),
    stage: job('stage', 'Staging', 'Staged'),
    unstage: job('unstage', 'Unstaging', 'Unstaged'),
    discard: job('discard', 'Discarding', 'Discarded', ' changes'),
    part: (op: HunkOp, lines: number) => {
      const what = lines ? ` ${count(lines, 'line')}` : ' the hunk'
      return { stage: job('stage', 'Staging', 'Staged', what), unstage: job('unstage', 'Unstaging', 'Unstaged', what), discard: job('discard', 'Discarding', 'Discarded', what) }[op]
    },
    checkout: (name: string) => job('switch', 'Switching', 'Switched', ` to ${name}`),
    merge: (from: string, into: string) => job('merge', 'Merging', 'Merged', ` ${from} into ${into}`),
    rebase: (branch: string, onto: string) => job('rebase', 'Rebasing', 'Rebased', ` ${branch} onto ${onto}`),
    rearrange: (branch: string) => job('rebase', 'Rebasing', 'Rebased', ` ${branch}`),
    cherryPick: (id: string, onto: string) => job('cherry-pick', 'Cherry-picking', 'Cherry-picked', ` ${id} onto ${onto}`),
    revert: (id: string) => job('revert', 'Reverting', 'Reverted', ` ${id}`),
    reset: (branch: string, id: string) => job('reset', 'Resetting', 'Reset', ` ${branch} to ${id}`),
    resume: (step: Step, state: State): Job => ({
      continue: { doing: `Continuing the ${state}…`, done: `Finished the ${state}`, failed: `Could not continue the ${state}` },
      skip: job('skip', 'Skipping', 'Skipped', ' this commit'),
      abort: job('abort', 'Aborting', 'Aborted', ` the ${state}`),
    })[step],
    createBranch: (name: string) => job('create', 'Creating', 'Created', ` branch ${name}`),
    deleteBranch: (name: string, remote: boolean) => job('delete', 'Deleting', 'Deleted', ` branch ${name}${remote ? ' on the remote' : ''}`),
    createTag: (name: string) => job('create', 'Creating', 'Created', ` tag ${name}`),
    pushTag: (name: string) => job('push', 'Pushing', 'Pushed', ` tag ${name}`),
    deleteTag: (name: string) => job('delete', 'Deleting', 'Deleted', ` tag ${name}`),
    stash: job('stash', 'Stashing', 'Stashed', ' the changes'),
    stashOp: (op: StashOp) => ({
      apply: job('apply', 'Applying', 'Applied', ' the stash'), pop: job('pop', 'Popping', 'Popped', ' the stash'), drop: job('delete', 'Deleting', 'Deleted', ' the stash'),
    })[op],
  },

  /** Mã lỗi do phần Rust trả về, có thể kèm một tham số. */
  errors: {
    BUSY: () => 'Another operation is still running.',
    BAD_NAME: (name: string) => `Invalid name: ${name}`,
    BAD_ID: () => 'Invalid commit ID.',
    BAD_ACCOUNT: () => 'Invalid account name.',
    SIGNED_OUT: (name: string) => `${name} is no longer signed in on this computer. Sign in again or choose another account.`,
    EXIT: (code: string) => `Git stopped with exit code ${code}.`,
    NESTED: (path: string) => `${path} is another repo, so the app will not delete it.`,
    CANT_DISCARD: (path: string) => `Could not discard ${path}. Press F5 and try again.`,
    CHANGED: (path: string) => `${path} has changed. Look at it again, then retry.`,
    NO_STATE: () => 'Nothing is in progress any more.',
    STASH_CHANGED: () => 'The stash list has changed. Look at it again, then retry.',
    BRANCH_CHANGED: () => 'The branch has changed. Open the interactive rebase again.',
    DIRTY: () => 'You have uncommitted changes. Commit or stash them first.',
    NO_REMOTE: () => 'This repo has no remote yet.',
    DETACHED: () => 'You are not on a branch. Check out a branch before pushing.',
    UNKNOWN_REMOTE: (name: string) => `Cannot tell which remote ${name} belongs to.`,
    NO_REPO_NAME: (url: string) => `Could not work out a repo name from ${url}`,
    NOT_GITHUB: () => 'This repo has no remote on https://github.com.',
    BROKEN_LIST: (why: string) => `The list of repos is damaged: ${why}`,
    RESOLVED: (path: string) => `${path} has no conflicts any more.`,
  },

  /** Giải thích các câu lỗi hay gặp của Git. */
  hints: {
    account: 'The account in use cannot access this repo, or its sign-in has expired.',
    pullFirst: 'The remote has commits that you do not have yet. Pull first, then push again.',
    tagTaken: 'The remote already has a tag with this name on another commit. Delete it there first, or use another name.',
    unseen: 'The remote has commits that you never fetched, so nothing was overwritten. Fetch and check them first.',
    overwrite: 'Files you are editing would be overwritten. Commit, stash or move them away first.',
    dirty: 'You have uncommitted changes. Commit or stash them first.',
    unmerged: 'Some files still have conflicts. Fix them under Changes first.',
    conflict: 'There are conflicts. Fix the files under Changes, then mark them resolved.',
    unfinished: 'Another operation is still in progress. Finish or abort it under Changes first.',
    nothing: 'Nothing would change, so no commit was made.',
    offline: 'Could not reach the server. Check the network and try again.',
    nameTaken: 'That name is already in use.',
    nameClash: 'That name clashes with an existing branch: a and a/b cannot both exist.',
    badName: 'Git does not accept that name. Do not use spaces or any of ~ ^ : ? * [ \\',
    whoAreYou: 'Git does not know your name and email yet. Open a terminal and run once: git config --global user.name "…" and git config --global user.email "…"',
    locked: 'Another Git program is working in this repo. Wait for it to finish, then try again.',
    noUpstream: 'This branch is not on the remote yet, so there is nothing to pull. Push it first.',
    diverged: 'This branch and the remote both have new commits, and Git was not told how to combine them. To merge, open a terminal and run once: git config --global pull.rebase false',
    otherFolder: 'That branch is open in another folder.',
    protected: 'This branch is protected on the server, so it cannot be pushed to directly.',
    defaultBranch: 'This is the default branch on the server. Choose another default branch there before deleting it.',
    privateEmail: 'GitHub refused because a commit contains your private email address. Allow it, or use the address GitHub gives you, under Settings, Emails on GitHub.',
    tooBig: 'GitHub does not accept files larger than 100 MB.',
    gone: 'That folder no longer exists. If you moved or deleted it, remove the repo from the list in the menu at the top left.',
    notRepo: 'That folder is not a Git repo.',
    notYours: 'That folder belongs to another Windows user, so Git will not open it.',
    folderTaken: 'There is already a folder with that name, and it is not empty.',
  },
}

export type Text = typeof en

const viec = (name: string): Job => ({ doing: `Đang ${name}…`, done: `Đã ${name}`, failed: `Không ${name} được` })
const DO: Record<State, string> = { merge: 'gộp', rebase: 'viết lại nhánh', 'cherry-pick': 'chép', revert: 'hoàn tác' }

/** `server` là tên nơi chứa repo: GitHub, hoặc "máy chủ" khi repo nằm ở chỗ khác. */
const vi = (server: string): Text => ({
  minimize: 'Thu nhỏ', maximize: 'Phóng to', restore: 'Thu về', closeWindow: 'Đóng',
  noRepo: 'Chưa có kho', here: 'Nhánh đang đứng', detached: 'Không ở nhánh nào',
  fetch: 'Kiểm tra', fetchTitle: `Xem ${server} có gì mới, chưa đụng tới nhánh đang đứng`,
  pull: `Lấy từ ${server}`, pullTitle: `Lấy bản ghi mới trên ${server} về nhánh đang đứng`,
  push: `Gửi lên ${server}`, pushTitle: `Gửi bản ghi trên máy này lên ${server}`,
  morePush: 'Cách gửi khác', forcePush: 'Gửi đè…',
  stash: 'Cất tạm', stashTitle: 'Cất các thay đổi sang một bên',
  chooseAccount: 'Chọn tài khoản', accountTitle: 'Tài khoản GitHub của kho này',
  addRepo: 'Thêm kho có sẵn…', cloneRepo: 'Sao chép kho về máy…',
  removeRepo: name => `Gỡ ${name} khỏi danh sách (không xóa tệp)`,
  language: 'Ngôn ngữ', pickRepo: 'Chọn thư mục kho',
  theme: 'Giao diện', themeSystem: 'Theo Windows', themeLight: 'Sáng', themeDark: 'Tối',

  noGit: 'Không tìm thấy Git trên máy', noGitHelp: 'Cài Git cho Windows từ git-scm.com rồi mở lại ứng dụng.',
  opening: 'Đang mở kho…', notOpened: name => `Không mở được ${name}`,
  firstRepo: 'Thêm kho đầu tiên', firstRepoHelp: 'Chọn thư mục kho đang có trên máy, hoặc sao chép một kho về.',

  gitError: 'Git báo lỗi', repoNotOpened: 'Không mở được kho',
  switchAccount: 'Đổi tài khoản', dismiss: 'Đóng', details: 'Nguyên văn của Git', loading: 'Đang tải', notices: 'Thông báo',

  workspace: 'Làm việc',
  changes: 'Thay đổi', history: 'Lịch sử', branches: 'Nhánh', remote: `Trên ${server}`, tags: 'Thẻ', stashes: 'Cất tạm',
  commitNav: 'Ghi', mergeBtn: 'Gộp', mergeTitle: here => `Gộp nhánh khác vào ${here}`, newTag: 'Thẻ mới',
  openFolder: 'Thư mục', openFolderTitle: 'Mở thư mục kho trên máy',
  openTerminal: 'Cửa sổ lệnh', openTerminalTitle: 'Mở cửa sổ lệnh tại thư mục kho',
  syncWith: `Đồng bộ ${server}`, switchBranch: 'Chuyển nhánh nhanh',
  newBranch: 'Nhánh mới', actionsFor: name => `Thao tác với ${name}`, actions: 'Thao tác',
  currentBranchTag: 'đang đứng', switchTo: name => `Chuyển sang ${name}`,
  branchHelp: 'Bấm để xem trong lịch sử, bấm đúp để chuyển sang', tagHelp: 'Bấm để xem trong lịch sử',
  unnamedStash: branch => branch ? `Chưa đặt tên, từ ${branch}` : 'Chưa đặt tên',

  step1: 'Bước 1 · Chọn thay đổi', step2: 'Bước 2 · Ghi bản ghi',
  changedFiles: 'Tệp thay đổi', conflicts: 'Xung đột', staged: 'Đã chọn', unstaged: 'Chưa chọn',
  stagedHint: 'Đánh dấu tệp bên dưới để đưa vào bản ghi tiếp theo.',
  stageAll: 'Chọn hết', unstageAll: 'Bỏ chọn hết', discard: 'Bỏ thay đổi…', discardOne: path => `Bỏ thay đổi ở ${path}`,
  stageOne: path => `Chọn ${path}`, unstageOne: path => `Bỏ chọn ${path}`,
  openFile: 'Mở tệp', resolved: 'Đã xử lý', stageFile: 'Chọn tệp', unstageFile: 'Bỏ chọn tệp',
  stagePart: lines => lines ? `Chọn ${lines} dòng` : 'Chọn đoạn',
  unstagePart: lines => lines ? `Bỏ chọn ${lines} dòng` : 'Bỏ chọn đoạn',
  discardPart: lines => lines ? `Bỏ ${lines} dòng…` : 'Bỏ đoạn…',
  lineHelp: 'Bấm hoặc kéo qua các dòng thay đổi để chỉ làm với các dòng đó',
  lineTip: 'Mẹo: bấm hoặc kéo trên cột số dòng để chọn riêng từng dòng thay đổi.',
  pickedLines: lines => `Đang chọn ${lines} dòng`, clearPicked: 'Bỏ chọn',
  noChanges: 'Không có thay đổi nào', noChangesHelp: 'Sửa tệp trong kho rồi quay lại đây để ghi.',
  nested: 'Thư mục này là một kho khác nằm trong kho này.',
  message: 'Nội dung bản ghi', messagePlaceholder: 'Ghi ngắn gọn bạn vừa sửa gì (Ctrl+Enter để ghi)…',
  amend: 'Sửa bản ghi cuối', amendTitle: 'Sửa bản ghi cuối thay vì tạo bản ghi mới',
  amendPushed: `Bản ghi này đã có trên ${server}. Sửa xong thì phải gửi đè.`,
  readyToCommit: files => `Sẽ ghi ${files} tệp đã chọn`,
  needStaged: 'Chọn ít nhất 1 tệp ở trên để ghi',
  commitTo: branch => branch ? `Ghi vào ${branch}` : 'Ghi',

  inProgress: (state, branch, step) => `Đang ${DO[state]}${state === 'rebase' && branch ? ` ${branch}` : ''} dở${step ? ` (bước ${step[0]}/${step[1]})` : ''}.`,
  conflictsLeft: n => `Còn ${n} tệp xung đột: mở tệp để sửa, xong thì bấm Đã xử lý.`,
  mergeReady: 'Đã hết xung đột, ghi để kết thúc.', resumeReady: 'Đã hết xung đột, bấm Tiếp tục.',
  nothingToAdd: 'Bản ghi này không còn thay đổi nào để thêm, bấm Bỏ qua bản ghi này.',
  abort: state => `Hủy ${DO[state]}…`, skip: 'Bỏ qua bản ghi này', resume: 'Tiếp tục',

  commitList: 'Lịch sử bản ghi', commitFiles: 'Tệp trong bản ghi', loadMore: 'Tải thêm bản ghi cũ hơn', headHere: 'Đang đứng ở đây',
  colGraph: 'Sơ đồ', colDescription: 'Nội dung bản ghi', colAuthor: 'Tác giả', colDate: 'Ngày', colCommit: 'Mã',
  searchCommits: 'Tìm bản ghi theo nội dung, tác giả hoặc mã…', clearSearch: 'Xóa từ tìm kiếm', noSearchResults: 'Không tìm thấy bản ghi nào khớp.',
  copyId: 'Sao chép mã bản ghi', copiedId: 'Đã sao chép mã bản ghi',
  noCommits: 'Kho chưa có bản ghi nào', noCommitsHelp: 'Chọn vài tệp ở phần Thay đổi rồi ghi lần đầu.',
  yesterday: 'Hôm qua', stashedAt: date => `Cất lúc ${date}`,
  apply: 'Lấy ra', applyTitle: 'Lấy thay đổi ra và giữ lại bản cất',
  pop: 'Lấy ra và xóa', popTitle: 'Lấy thay đổi ra rồi xóa bản cất', deleteStash: 'Xóa…',
  fromPath: path => `từ ${path}`,
  kinds: {
    A: ['Mới', 'Thêm mới'], '?': ['Mới', 'Chưa được theo dõi'], M: ['Sửa', 'Đã sửa'], T: ['Đổi kiểu', 'Đổi kiểu tệp'],
    D: ['Xóa', 'Đã xóa'], R: ['Đổi tên', 'Đổi tên'], C: ['Chép', 'Bản chép'], U: ['Xung đột', 'Xung đột'],
  },

  lines: (from, to) => to > from ? `Dòng ${from}–${to}` : `Dòng ${from}`,
  noNewline: 'Cuối tệp không có dấu xuống dòng', cut: 'Thay đổi quá dài nên chỉ hiện một phần.',
  binary: 'Tệp nhị phân, không xem được thay đổi.', newEmpty: 'Tệp mới, chưa có nội dung.', deletedEmpty: 'Tệp trống đã bị xóa.',
  modeOnly: (from, to) => `Chỉ đổi quyền của tệp, từ ${from} sang ${to}.`,
  renameOnly: 'Chỉ đổi tên, nội dung giữ nguyên.', same: 'Không có khác biệt về nội dung.',

  checkout: 'Chuyển sang nhánh này', mergeInto: here => `Gộp vào ${here}`, rebaseOnto: here => `Dời ${here} lên nhánh này…`,
  branchHere: 'Tạo nhánh từ đây…', tagHere: 'Tạo thẻ tại đây…', deleteBranch: 'Xóa nhánh…', deleteRemoteBranch: `Xóa nhánh trên ${server}…`,
  pushTag: `Gửi thẻ lên ${server}`, deleteTag: 'Xóa thẻ…', revert: 'Hoàn tác bản ghi này', cherryPick: here => `Chép vào ${here}`,
  rearrange: 'Sắp xếp lại từ đây…', rearrangeBlocked: 'Sắp xếp lại (vướng một bản ghi gộp)',
  resetHere: here => `Đưa ${here} về đây…`,
  applyKeep: 'Lấy ra, giữ bản cất', popDelete: 'Lấy ra rồi xóa bản cất', dropStash: 'Xóa bản cất…',
  cutText: 'Cắt', copyText: 'Sao chép', pasteText: 'Dán',

  cancel: 'Đóng', stop: 'Hủy',
  whichAccount: 'Kho này dùng tài khoản GitHub nào?',
  whichAccountHelp: 'Ứng dụng thử kết nối trước, được mới lưu. Cửa sổ lệnh cũng sẽ dùng tài khoản này cho kho.',
  accounts: 'Tài khoản GitHub', inUse: 'đang dùng', loadingAccounts: 'Đang lấy danh sách tài khoản…',
  testing: name => `Đang thử kết nối bằng ${name}…`,
  noAccess: name => `${name} không có quyền vào kho này, hãy chọn tài khoản khác.`,
  noAccounts: 'Chưa có tài khoản nào. Hãy đăng nhập GitHub, hoặc lấy tài khoản có sẵn trong Windows.',
  signIn: 'Hãy đăng nhập trên trình duyệt vừa mở…', useAccount: 'Dùng tài khoản này',
  signInGitHub: 'Đăng nhập GitHub…', fromWindows: 'Lấy từ Windows…', signedOut: 'đã hết đăng nhập',
  inWindows: 'Tài khoản có sẵn trong Windows', noneInWindows: 'Windows không có tài khoản GitHub nào khác.',
  addNamed: name => `Thêm ${name}`, removeNamed: name => `Gỡ ${name} khỏi danh sách`,
  cloneTitle: 'Sao chép kho về máy', repoUrl: 'Địa chỉ kho', intoFolder: 'Đặt trong thư mục', browse: 'Chọn…', clone: 'Sao chép', cloning: 'Đang sao chép…',
  branchTitle: 'Tạo nhánh', branchFrom: from => `Bắt đầu từ ${from}. Tạo xong sẽ chuyển sang nhánh mới.`, branchName: 'Tên nhánh',
  tagTitle: 'Tạo thẻ', tagOn: on => `Gắn vào ${on}.`, tagName: 'Tên thẻ', tagNote: 'Ghi chú (không bắt buộc)', tagPush: `Gửi thẻ này lên ${server} luôn`,
  stashDialog: 'Cất tạm các thay đổi', stashHelp: 'Các tệp trở về như bản ghi cuối. Muốn lấy lại thay đổi thì bấm Lấy ra.',
  stashName: 'Tên (không bắt buộc)', stashUntracked: 'Gồm cả tệp chưa được theo dõi',
  resetTitle: branch => `Đưa ${branch} về bản ghi này?`,
  resetHelp: (commit, branch) => `${commit}. Các bản ghi mới hơn sẽ không còn trên ${branch}.`,
  resetModes: 'Làm gì với các thay đổi',
  reset: {
    soft: ['Giữ và chọn sẵn', 'Giữ mọi thay đổi, để ở phần đã chọn.', 'Đưa về'],
    mixed: ['Giữ, để chưa chọn', 'Giữ mọi thay đổi, để ở phần chưa chọn.', 'Đưa về'],
    hard: ['Xóa hết', 'Đưa tệp về đúng lúc bản ghi này, xóa hết mọi thay đổi sau đó (kể cả phần chưa ghi). Không lấy lại được.', 'Đưa về và xóa hết'],
  },
  rearrangeTitle: branch => `Sắp xếp lại bản ghi trên ${branch}`,
  rearrangeHelp: 'Mới nhất ở trên. Kéo một bản ghi, hoặc bấm Alt+↑ và Alt+↓, để đổi thứ tự. Bấm vào bản ghi để sửa nội dung.',
  move: 'Kéo để đổi chỗ', squash: 'Gộp xuống', squashTitle: 'Gộp vào bản ghi ngay bên dưới', drop: 'Bỏ', dropTitle: 'Bỏ bản ghi này khỏi nhánh',
  dropped: 'Bản ghi này sẽ bị bỏ cùng với các thay đổi trong đó.',
  rearrangePushed: `Một số bản ghi ở đây đã có trên ${server}. Làm xong thì phải gửi đè.`, rearrangeRun: 'Viết lại nhánh',

  rebaseTitle: (here, onto) => `Dời ${here} lên ${onto}?`,
  rebaseHelp: (here, onto, pushed) => `Các bản ghi riêng của ${here} được viết lại, đặt sau ${onto}.${pushed ? ` Phần đã có trên ${server} thì sau đó phải gửi đè.` : ''}`,
  rebase: 'Dời nhánh',
  deleteBranchTitle: (name, remote) => `Xóa nhánh ${name}${remote ? ` trên ${server}` : ''}?`,
  deleteBranchHelp: (lost, remote) =>
    (lost ? `${lost} bản ghi chỉ có trên nhánh này và sẽ mất.` : 'Không mất bản ghi nào: chúng đều còn ở nhánh khác.')
      + (remote ? ' Mọi người dùng chung kho sẽ không còn thấy nhánh này.' : ''),
  deleteBranchRun: 'Xóa nhánh',
  deleteTagTitle: name => `Xóa thẻ ${name}?`, deleteTagHelp: `Chỉ xóa trên máy này. Nếu đã gửi lên thì thẻ trên ${server} vẫn còn.`, deleteTagRun: 'Xóa thẻ',
  dropStashTitle: 'Xóa bản cất tạm này?', dropStashHelp: 'Các thay đổi trong đó sẽ mất.', dropStashRun: 'Xóa bản cất',
  discardTitle: files => files > 1 ? `Bỏ thay đổi ở ${files} tệp?` : 'Bỏ thay đổi ở tệp này?',
  discardUntracked: path => `${path} (xóa hẳn tệp)`,
  discardHelp: gone => gone ? `Không lấy lại được. ${gone} tệp chưa được theo dõi sẽ bị xóa khỏi ổ đĩa.` : 'Không lấy lại được các thay đổi này.',
  discardRun: 'Bỏ thay đổi',
  discardPartTitle: lines => lines ? `Bỏ ${lines} dòng thay đổi này?` : 'Bỏ đoạn thay đổi này?',
  discardPartHelp: 'Không lấy lại được.',
  abortTitle: state => `Hủy ${DO[state]} đang dở?`,
  abortHelp: state => `Mọi thứ trở về như trước khi ${DO[state]}. Phần xung đột đã sửa sẽ mất.`,
  abortRun: state => `Hủy ${DO[state]}`,
  skipTitle: 'Bỏ qua bản ghi này?',
  skipHelp: state => state === 'rebase' ? 'Bản ghi này sẽ không còn trên nhánh sau khi viết lại xong.' : 'Phần đã sửa cho bản ghi này sẽ mất.',
  skipRun: 'Bỏ qua',
  forceTitle: branch => `Gửi đè ${branch} lên ${server}?`,
  forceHelp: (lost, target) => lost
    ? `${lost} bản ghi dưới đây trên ${target} sẽ bị thay bằng nhánh trên máy. Git sẽ từ chối nếu ở đó có bản ghi bạn chưa từng lấy về.`
    : `Không có bản ghi nào trên ${target} bị mất.`,
  forceRun: 'Gửi đè',

  fetched: behind => behind ? `Đã kiểm tra, có ${behind} bản ghi mới để lấy về` : 'Đã kiểm tra, không có gì mới',
  jobs: {
    fetch: viec('kiểm tra'),
    pull: viec(`lấy từ ${server} về`),
    push: branch => viec(`gửi ${branch ? `${branch} ` : ''}lên ${server}`),
    forcePush: branch => viec(`gửi đè ${branch} lên ${server}`),
    commit: branch => viec(branch ? `ghi vào ${branch}` : 'ghi'),
    amend: viec('sửa bản ghi cuối'),
    stage: viec('chọn'),
    unstage: viec('bỏ chọn'),
    discard: viec('bỏ thay đổi'),
    part: (op, lines) => viec(`${{ stage: 'chọn', unstage: 'bỏ chọn', discard: 'bỏ' }[op]} ${lines ? `${lines} dòng` : 'đoạn này'}`),
    checkout: name => viec(`chuyển sang ${name}`),
    merge: (from, into) => viec(`gộp ${from} vào ${into}`),
    rebase: (branch, onto) => viec(`dời ${branch} lên ${onto}`),
    rearrange: branch => viec(`viết lại nhánh ${branch}`),
    cherryPick: (id, onto) => viec(`chép ${id} vào ${onto}`),
    revert: id => viec(`hoàn tác ${id}`),
    reset: (branch, id) => viec(`đưa ${branch} về ${id}`),
    resume: (step, state) => ({
      continue: { doing: `Đang tiếp tục ${DO[state]}…`, done: `Đã ${DO[state]} xong`, failed: `Không tiếp tục ${DO[state]} được` },
      skip: viec('bỏ qua bản ghi này'),
      abort: viec(`hủy ${DO[state]}`),
    })[step],
    createBranch: name => viec(`tạo nhánh ${name}`),
    deleteBranch: (name, remote) => viec(`xóa nhánh ${name}${remote ? ` trên ${server}` : ''}`),
    createTag: name => viec(`tạo thẻ ${name}`),
    pushTag: name => viec(`gửi thẻ ${name} lên ${server}`),
    deleteTag: name => viec(`xóa thẻ ${name}`),
    stash: viec('cất tạm các thay đổi'),
    stashOp: op => viec({ apply: 'lấy bản cất ra', pop: 'lấy bản cất ra và xóa nó', drop: 'xóa bản cất' }[op]),
  },

  errors: {
    BUSY: () => 'Đang có việc khác chạy.',
    BAD_NAME: name => `Tên không hợp lệ: ${name}`,
    BAD_ID: () => 'Mã bản ghi không hợp lệ.',
    BAD_ACCOUNT: () => 'Tên tài khoản không hợp lệ.',
    SIGNED_OUT: name => `Tài khoản ${name} không còn đăng nhập trên máy này. Hãy đăng nhập lại hoặc chọn tài khoản khác.`,
    EXIT: code => `Git dừng với mã ${code}.`,
    NESTED: path => `${path} là một kho khác, ứng dụng không xóa.`,
    CANT_DISCARD: path => `Không bỏ thay đổi ở ${path} được. Bấm F5 rồi thử lại.`,
    CHANGED: path => `${path} đã thay đổi. Hãy xem lại rồi thử lại.`,
    NO_STATE: () => 'Không còn việc nào đang dở.',
    STASH_CHANGED: () => 'Danh sách cất tạm đã thay đổi. Hãy xem lại rồi thử lại.',
    BRANCH_CHANGED: () => 'Nhánh đã thay đổi. Hãy mở lại phần sắp xếp.',
    DIRTY: () => 'Còn thay đổi chưa ghi. Ghi hoặc cất tạm trước đã.',
    NO_REMOTE: () => 'Kho này chưa nối với GitHub hay máy chủ nào khác.',
    DETACHED: () => 'Bạn không ở nhánh nào. Hãy chuyển sang một nhánh trước khi gửi lên.',
    UNKNOWN_REMOTE: name => `Không rõ ${name} nằm ở đâu.`,
    NO_REPO_NAME: url => `Không lấy được tên kho từ ${url}`,
    NOT_GITHUB: () => 'Kho này không nối với https://github.com.',
    BROKEN_LIST: why => `Danh sách kho bị hỏng: ${why}`,
    RESOLVED: path => `${path} không còn xung đột.`,
  },

  hints: {
    account: 'Tài khoản đang dùng không có quyền vào kho này, hoặc đã hết hạn đăng nhập.',
    pullFirst: `Trên ${server} có bản ghi mà máy này chưa có. Bấm Lấy từ ${server} trước rồi gửi lại.`,
    tagTaken: `Trên ${server} đã có thẻ cùng tên gắn vào bản ghi khác. Xóa thẻ ở đó trước, hoặc đặt tên khác.`,
    unseen: `Trên ${server} có bản ghi bạn chưa từng lấy về nên không gửi đè. Bấm Kiểm tra rồi xem lại trước.`,
    overwrite: 'Các tệp bạn đang sửa sẽ bị ghi đè. Hãy ghi, cất tạm hoặc chuyển chúng đi chỗ khác trước.',
    dirty: 'Còn thay đổi chưa ghi. Ghi hoặc cất tạm trước đã.',
    unmerged: 'Vẫn còn tệp xung đột. Sửa chúng ở phần Thay đổi trước đã.',
    conflict: 'Có xung đột. Sửa các tệp ở phần Thay đổi rồi bấm Đã xử lý.',
    unfinished: 'Đang có việc dở. Làm tiếp hoặc hủy nó ở phần Thay đổi trước đã.',
    nothing: 'Không có gì thay đổi nên không tạo bản ghi mới.',
    offline: 'Không kết nối được. Kiểm tra mạng rồi thử lại.',
    nameTaken: 'Tên này đã có rồi.',
    nameClash: 'Tên này vướng một nhánh có sẵn: không thể có cả a và a/b.',
    badName: 'Git không nhận tên này. Đừng dùng dấu cách và các ký tự ~ ^ : ? * [ \\',
    whoAreYou: 'Git chưa biết tên và email của bạn. Mở cửa sổ lệnh và chạy một lần: git config --global user.name "…" và git config --global user.email "…"',
    locked: 'Có chương trình Git khác đang chạy trong kho này. Đợi nó xong rồi thử lại.',
    noUpstream: `Nhánh này chưa có trên ${server} nên không có gì để lấy về. Hãy gửi lên trước.`,
    diverged: `Nhánh này và ${server} đều có bản ghi mới, mà Git chưa được dặn cách ghép. Muốn gộp thì mở cửa sổ lệnh và chạy một lần: git config --global pull.rebase false`,
    otherFolder: 'Nhánh này đang được mở ở một thư mục khác.',
    protected: `Nhánh này được bảo vệ trên ${server} nên không gửi thẳng lên được.`,
    defaultBranch: `Đây là nhánh chính của kho trên ${server}. Muốn xóa thì đổi nhánh chính ở đó trước.`,
    privateEmail: 'GitHub từ chối vì có bản ghi chứa email riêng tư của bạn. Hãy cho phép, hoặc dùng địa chỉ GitHub cấp, ở phần cài đặt email trên GitHub.',
    tooBig: 'GitHub không nhận tệp lớn hơn 100 MB.',
    gone: 'Thư mục này không còn nữa. Nếu bạn đã chuyển hoặc xóa nó thì gỡ kho khỏi danh sách, ở menu góc trên bên trái.',
    notRepo: 'Thư mục này không phải là kho Git.',
    notYours: 'Thư mục này thuộc về người dùng Windows khác nên Git không mở.',
    folderTaken: 'Đã có thư mục cùng tên và nó không trống.',
  },
})

const texts = { vi, en: () => en }
export type Lang = keyof typeof texts
export const LANGS: [Lang, string][] = [['vi', 'Tiếng Việt'], ['en', 'English']]

/** Thứ tiếng đang dùng. Đổi bằng `speak`, sau đó phải vẽ lại cả app. */
export let lang: Lang = 'vi'
export let t: Text
export function speak(to: Lang, github = false) {
  lang = to
  t = texts[to](github ? 'GitHub' : 'máy chủ')
  document.documentElement.lang = to
  localStorage.setItem('lang', to)
}
speak(localStorage.getItem('lang') === 'en' ? 'en' : 'vi')

/** Câu của Git và lời giải thích ứng với nó, câu cụ thể đứng trước. */
const KNOWN: [RegExp, keyof Text['hints']][] = [
  [/GH007|publish a private email/i, 'privateEmail'],
  [/GH001|exceeds GitHub's file size limit/i, 'tooBig'],
  [/GH006|GH013|protected branch|rule violations/i, 'protected'],
  [/repository not found|error: 403|permission to .* denied|could not read (username|password)|authentication failed/i, 'account'],
  [/stale info|remote ref updated since checkout/i, 'unseen'],
  [/tag already exists in the remote/i, 'tagTaken'],
  [/non-fast-forward|fetch first|updates were rejected/i, 'pullFirst'],
  [/would be overwritten by|would be removed by|already exists, no checkout/i, 'overwrite'],
  [/^CONFLICT/m, 'conflict'],
  [/unmerged files|unresolved conflict|needs merge/i, 'unmerged'],
  [/you have unstaged changes|contains uncommitted changes|please commit or stash/i, 'dirty'],
  [/cannot switch branch while (merging|rebasing|cherry-picking|reverting)|you have not concluded your|in the middle of a(nother)? (merge|rebase)/i, 'unfinished'],
  [/nothing (added )?to commit|no changes added to commit/i, 'nothing'],
  [/refusing to delete the current branch/i, 'defaultBranch'],
  [/could not resolve host|failed to connect|couldn't connect|connection (was reset|timed out|refused|failed)|operation timed out/i, 'offline'],
  [/please tell me who you are|unable to auto-detect email|empty ident name/i, 'whoAreYou'],
  [/index\.lock|another git process/i, 'locked'],
  [/no tracking information/i, 'noUpstream'],
  [/need to specify how to reconcile/i, 'diverged'],
  [/(used by worktree|checked out) at/i, 'otherFolder'],
  [/is not a valid (branch|tag) name/i, 'badName'],
  [/already exists and is not an empty directory/i, 'folderTaken'],
  [/(branch named|tag) '.*' already exists/i, 'nameTaken'],
  [/exists; cannot create/i, 'nameClash'],
  [/cannot change to '.*': no such file/i, 'gone'],
  [/not a git repository/i, 'notRepo'],
  [/dubious ownership/i, 'notYours'],
]
export const known = (error: string) => KNOWN.find(([says]) => says.test(error))?.[1]
