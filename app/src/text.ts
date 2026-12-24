import type { HunkOp, ResetMode, StashOp, Status, Step } from './api'

/** Toàn bộ chữ của app, mỗi thứ tiếng một bộ trọn vẹn. Tên nút thì chung (`names`), còn câu chữ trong bản tiếng Việt dịch cả thuật ngữ Git. */

type State = NonNullable<Status['state']>
/** Ba câu của một việc: đang làm, làm xong, và không làm được. */
export interface Job { doing: string; done: string; failed: string }

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const job = (base: string, ing: string, ed: string, rest = ''): Job =>
  ({ doing: `${ing}${rest}…`, done: `${ed}${rest}`, failed: `Could not ${base}${rest}` })

/** Tên của mọi chỗ bấm được, đặt như Sourcetree và giữ nguyên trong bản tiếng Việt. Bảng Hướng dẫn giải thích từng nút. */
export const names = {
  // cửa sổ và thanh trên cùng
  minimize: 'Minimize', maximize: 'Maximize', restore: 'Restore', closeWindow: 'Close',
  commitNav: 'Commit', pull: 'Pull', push: 'Push', forcePush: 'Force push…', fetch: 'Fetch',
  newBranch: 'Branch', mergeBtn: 'Merge', stash: 'Stash', newTag: 'Tag', openFolder: 'Explorer', openTerminal: 'Terminal', openRemote: 'Remote',
  menuFile: 'File', menuEdit: 'Edit', menuView: 'View', menuRepo: 'Repository', menuActions: 'Actions', menuTools: 'Tools', menuHelp: 'Help',
  refresh: 'Refresh', exit: 'Exit', settings: 'Settings',
  addRepo: 'Add existing repo…', cloneRepo: 'Clone repo…', createRepo: 'Create repo…', add: 'Add', create: 'Create',
  newTab: 'New tab', openTab: 'Open a new tab', repoList: 'Repositories', local: 'Local', localRepos: 'Local repositories', viewRemote: 'View Remote', terminalHere: 'Open in Terminal',
  removeRepo: (name: string) => `Remove ${name} from the list (keeps the files)`, closeTab: (name: string) => `Close tab ${name}`,
  language: 'Language', theme: 'Appearance', themeSystem: 'Follow Windows', themeLight: 'Light', themeDark: 'Dark',
  trustRepo: 'I trust this repo', dropRepo: 'Remove from the list', switchAccount: 'Switch account', dismiss: 'Dismiss', details: 'What Git said',

  // cột trái
  workspace: 'Workspace', changes: 'File Status', history: 'History', search: 'Search', branches: 'Branches', remote: 'Remotes', tags: 'Tags', stashes: 'Stashes',
  actionsFor: (name: string) => `Actions for ${name}`, actions: 'Actions', switchTo: (name: string) => `Checkout ${name}`, chooseAccount: 'Choose account', account: 'Account…',

  // File Status
  conflicts: 'Conflicts', staged: 'Staged files', unstaged: 'Unstaged files',
  files: (n: number) => `(${count(n, 'file')})`, byStatus: 'Pending files, sorted by file status', byPath: 'Pending files, sorted by path', sortedStatus: 'Sorted by file status', sortedPath: 'Sorted by path',
  stageAll: 'Stage All', unstageAll: 'Unstage All', stageSelected: 'Stage Selected', unstageSelected: 'Unstage Selected', discard: 'Discard…',
  stageOne: (path: string) => `Stage ${path}`, unstageOne: (path: string) => `Unstage ${path}`,
  openFile: 'Open file', resolved: 'Mark resolved', stageFile: 'Stage file', unstageFile: 'Unstage file',
  stagePart: (lines: number) => lines ? `Stage ${count(lines, 'line')}` : 'Stage hunk',
  unstagePart: (lines: number) => lines ? `Unstage ${count(lines, 'line')}` : 'Unstage hunk',
  discardPart: (lines: number) => lines ? `Discard ${count(lines, 'line')}…` : 'Discard hunk…',
  clearPicked: 'Clear selection', amend: 'Amend latest commit', pushNow: (target: string) => `Push changes immediately to ${target}`, recent: 'Recent commit messages',
  commitTo: (branch: string | null) => branch ? `Commit to ${branch}` : 'Commit',
  abort: (state: State) => `Abort ${state}…`, skip: 'Skip this commit', resume: 'Continue',

  // History và Stashes
  allBranches: 'All Branches', currentBranch: 'Current Branch', showRemotes: 'Show Remote Branches', dateOrder: 'Date Order', ancestorOrder: 'Ancestor Order',
  colGraph: 'Graph', colDescription: 'Description', colDate: 'Date', colAuthor: 'Author', colCommit: 'Commit', parents: 'Parents', labels: 'Labels',
  uncommitted: 'Uncommitted changes', hunk: (n: number, from: number, to: number) => `Hunk ${n} : Lines ${from}-${to}`,
  loadMore: 'Load older commits', clearSearch: 'Clear filter', copyId: 'Copy commit ID', apply: 'Apply', pop: 'Pop', deleteStash: 'Delete…',

  // menu
  checkout: 'Checkout', mergeInto: (here: string) => `Merge into ${here}`, rebaseOnto: (here: string) => `Rebase ${here} onto this…`,
  branchHere: 'Create branch here…', tagHere: 'Create tag here…', deleteBranch: 'Delete branch…', deleteRemoteBranch: 'Delete branch on the remote…',
  pushTag: 'Push tag', deleteTag: 'Delete tag…', revert: 'Revert this commit', cherryPick: (here: string) => `Cherry-pick onto ${here}`,
  rearrange: 'Interactive rebase from here…', rearrangeBlocked: 'Interactive rebase (blocked by a merge commit)',
  resetHere: (here: string) => `Reset ${here} to here…`,
  applyKeep: 'Apply (keep the stash)', popDelete: 'Pop (then delete the stash)', dropStash: 'Delete stash…',
  cutText: 'Cut', copyText: 'Copy', pasteText: 'Paste', selectAll: 'Select All',

  // hộp thoại
  cancel: 'Cancel', stop: 'Cancel', useAccount: 'Use this account',
  signInGitHub: 'Sign in to GitHub…', signInGitLab: 'Sign in to GitLab…', fromWindows: 'Take from Windows…',
  addNamed: (name: string) => `Add ${name}`, removeNamed: (name: string) => `Remove ${name} from the list`,
  browse: 'Browse…', clone: 'Clone', branchRun: 'Create branch', tagRun: 'Create tag',
  softRun: 'Soft reset', mixedRun: 'Mixed reset', hardRun: 'Hard reset',
  squash: 'Squash', drop: 'Drop', rearrangeRun: 'Rebase', rebase: 'Rebase',
  deleteBranchRun: 'Delete branch', deleteTagRun: 'Delete tag', dropStashRun: 'Delete stash', discardRun: 'Discard',
  abortRun: (state: State) => `Abort ${state}`, skipRun: 'Skip', forceRun: 'Force push',
}

const en = {
  ...names,

  // cửa sổ và thanh trên cùng
  detached: 'Detached HEAD', pickRepo: 'Choose a repo folder', pickNew: 'Choose a folder for the new repo', guideBtn: 'Guide',

  // màn hình khi chưa có gì để hiện
  noGit: 'Git was not found on this computer', noGitHelp: 'Install Git for Windows from git-scm.com, then open the app again.',
  opening: 'Opening repo…', notOpened: (name: string) => `Could not open ${name}`,
  firstRepo: 'Add your first repo', firstRepoHelp: 'Click Add for a folder already on this computer, Clone to download one, or Create to start a new one.',

  // lỗi
  gitError: 'Git reported an error', repoNotOpened: 'Could not open the repo', partBroken: 'This part could not be shown',
  askTrust: (name: string) => `Do you trust ${name}?`,
  askTrustHelp: 'This repo has settings that can run programs on your computer, send your code somewhere else or expose your sign-in, so it is not open. Trust it only if you made these settings or know who did.',
  loading: 'Loading', notices: 'Notifications',

  // thanh bên
  syncWith: 'Sync', switchBranch: 'Switch branch',
  unnamedStash: (branch: string | null) => branch ? `Unnamed, from ${branch}` : 'Unnamed',

  // thay đổi
  step1: 'Step 1 · Pick changes', step2: 'Step 2 · Write & commit',
  changedFiles: 'Changed files',
  noChanges: 'No changes', noChangesHelp: 'Edit files in the repo, then come back here to commit.',
  nested: 'This folder is another repo inside this one.',
  message: 'Commit message', messagePlaceholder: 'Describe what changed (Ctrl+Enter to commit)…',
  amendPushed: 'This commit is already pushed. After amending it you will have to force push.',

  // việc đang dở
  inProgress: (state: State, branch: string | null, step: [number, number] | null) => state === 'rebase'
    ? `Rebasing${branch ? ` ${branch}` : ''}${step ? ` (step ${step[0]} of ${step[1]})` : ''}.`
    : `${{ merge: 'Merge', 'cherry-pick': 'Cherry-pick', revert: 'Revert' }[state]} in progress.`,
  conflictsLeft: (n: number) => `${count(n, 'conflicted file')} left: open ${n === 1 ? 'it' : 'each one'} to fix it, then click Mark resolved.`,
  mergeReady: 'All conflicts are resolved. Commit to finish.', resumeReady: 'All conflicts are resolved. Click Continue.',
  nothingToAdd: 'This commit has nothing left to add. Click Skip this commit.',

  // lịch sử
  commitList: 'Commit history', commitFiles: 'Files in this commit', headHere: 'HEAD',
  searchCommits: 'Filter commits by message, author, or ID…', noSearchResults: 'No matching commits found.',
  copiedId: 'Copied commit ID',
  noCommits: 'No commits yet', noCommitsHelp: 'Stage some files under File Status, then make the first commit.',
  stashedAt: (date: string) => `Stashed ${date}`,
  fromPath: (path: string) => `from ${path}`,
  /** Tên của biểu tượng đầu dòng. */
  kinds: {
    A: 'Added', '?': 'Untracked', M: 'Modified', T: 'Type changed', D: 'Deleted', R: 'Renamed', C: 'Copied', U: 'Conflict',
  } as Record<string, string>,

  // nội dung thay đổi
  noNewline: 'No newline at end of file', cut: 'This change is too long, so only part of it is shown.',
  binary: 'Binary file, its changes cannot be shown.', newEmpty: 'New file, still empty.', deletedEmpty: 'An empty file was deleted.',
  modeOnly: (from: string, to: string) => `Only the file mode changed, from ${from} to ${to}.`,
  renameOnly: 'Only renamed, the content is the same.', same: 'No difference in content.',

  // hộp thoại
  whichAccount: 'Which GitHub account does this repo use?',
  whichAccountHelp: 'The app tests the connection first and saves the account only if it works. The terminal will use it for this repo too.',
  accounts: 'GitHub accounts', inUse: 'in use', loadingAccounts: 'Loading accounts…',
  testing: (name: string) => `Testing the connection as ${name}…`,
  noAccess: (name: string) => `${name} cannot access this repo. Choose another account.`,
  signInFirst: 'Sign in before adding a repo', signInFirstHelp: 'One account is enough, and you only sign in once. Repos you add later will not ask again.',
  signInForGitLab: 'This repo needs a GitLab account', signInForGitLabHelp: 'Sign in once. Every GitLab repo on this computer shares the account.',
  forGitLab: 'for GitLab repos',
  noAccounts: 'No accounts yet. Sign in, or take a GitHub account that Windows already has.',
  signIn: 'Sign in using the browser window that just opened…', signedOut: 'signed out',
  inWindows: 'Accounts Windows already has', noneInWindows: 'Windows has no other GitHub accounts.',
  cloneTitle: 'Clone repo', repoUrl: 'Repo URL', intoFolder: 'Put it in folder', cloning: 'Cloning…',
  branchTitle: 'Create branch', branchFrom: (from: string) => `Starts at ${from}. You will be switched to the new branch.`, branchName: 'Branch name',
  tagTitle: 'Create tag', tagOn: (on: string) => `Marks ${on}.`, tagName: 'Tag name', tagNote: 'Message (optional)', tagPush: 'Push this tag to the remote too',
  stashDialog: 'Stash changes', stashHelp: 'Your files go back to the last commit. Get the changes back with Apply or Pop.',
  stashName: 'Name (optional)', stashUntracked: 'Include untracked files',
  resetTitle: (branch: string) => `Reset ${branch} to this commit?`,
  resetHelp: (commit: string, branch: string) => `${commit}. Newer commits will no longer be on ${branch}.`,
  resetModes: 'What to do with the changes',
  /** Tên, giải thích, chữ trên nút. */
  reset: {
    soft: ['Soft', 'Keep all changes, staged.', names.softRun],
    mixed: ['Mixed', 'Keep all changes, unstaged.', names.mixedRun],
    hard: ['Hard', 'Reset files to this commit and delete all later and uncommitted changes. This cannot be undone.', names.hardRun],
  } as Record<ResetMode, [string, string, string]>,
  rearrangeTitle: (branch: string) => `Interactive rebase of ${branch}`,
  rearrangeHelp: 'Newest on top. Drag a commit, or press Alt+↑ and Alt+↓, to move it. Click one to edit its message.',
  dropped: 'This commit will be removed together with its changes.',
  rearrangePushed: 'Some of these commits are already pushed. You will have to force push afterwards.',

  // xác nhận
  rebaseTitle: (here: string, onto: string) => `Rebase ${here} onto ${onto}?`,
  rebaseHelp: (here: string, onto: string, pushed: boolean) =>
    `The commits that are only on ${here} will be rewritten on top of ${onto}.${pushed ? ' If they are already pushed, you will have to force push afterwards.' : ''}`,
  deleteBranchTitle: (name: string, remote: boolean) => `Delete branch ${name}${remote ? ' on the remote' : ''}?`,
  deleteBranchHelp: (lost: number, remote: boolean) =>
    (lost ? `${count(lost, 'commit')} ${lost === 1 ? 'exists' : 'exist'} only on this branch and will be lost.` : 'No commits will be lost: they are all on other branches.')
      + (remote ? ' Nobody who shares this repo will see this branch any more.' : ''),
  deleteTagTitle: (name: string) => `Delete tag ${name}?`, deleteTagHelp: 'Only on this computer. If the tag was pushed, it stays on the remote.',
  dropStashTitle: 'Delete this stash?', dropStashHelp: 'The changes in it will be lost.',
  discardTitle: (files: number) => files > 1 ? `Discard changes in ${files} files?` : 'Discard changes in this file?',
  discardUntracked: (path: string) => `${path} (the file is deleted)`,
  discardHelp: (gone: number) => gone ? `This cannot be undone. ${count(gone, 'untracked file')} will be deleted from the disk.` : 'This cannot be undone.',
  discardPartTitle: (lines: number) => lines ? `Discard ${lines === 1 ? 'this line' : `these ${lines} lines`}?` : 'Discard this hunk?',
  discardPartHelp: 'This cannot be undone.',
  abortTitle: (state: State) => `Abort the ${state}?`,
  abortHelp: (state: State) => `Everything goes back to how it was before the ${state}. Conflicts you already fixed will be lost.`,
  skipTitle: 'Skip this commit?',
  skipHelp: (state: State): string => state === 'rebase' ? 'The commit will no longer be on the branch when the rebase is done.' : 'What you fixed for this commit will be lost.',
  pushTitle: (branch: string, target: string) => `Push ${branch} to ${target}?`,
  pushHelp: (branch: string, target: string) => `${branch} is linked to ${target}, so its commits go straight into that branch. To push it as a branch of its own, create a new one with Branch and push that.`,
  forceTitle: (branch: string) => `Force push ${branch}?`,
  forceHelp: (lost: number, target: string) => lost
    ? `The ${lost === 1 ? 'commit' : `${lost} commits`} below on ${target} will be replaced by your local branch. Git will refuse if there are commits there that you never fetched.`
    : `No commits on ${target} will be lost.`,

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
    POINTS_AWAY: (path: string) => `${path} is another repo that points to another computer. Opening this repo would send your Windows sign-in there, so it was not added. Delete ${path}/.git, then add it again.`,
    UNTRUSTED: () => 'The settings of this repo have just changed, so nothing was done. Review them first.',
    UNKNOWN_REPO: () => 'This repo is no longer in the list. Add it again.',
    BAD_NAME: (name: string) => `Invalid name: ${name}`,
    BAD_ID: () => 'Invalid commit ID.',
    BAD_ACCOUNT: () => 'Invalid account name.',
    LOGIN_FAILED: (why: string) => `Could not sign in to GitLab, please try again. ${why}`,
    SIGNED_OUT: (name: string) => `${name} is no longer signed in on this computer. Sign in again or choose another account.`,
    EXIT: (code: string) => `Git stopped with exit code ${code}.`,
    NESTED: (path: string) => `${path} is another repo, so the app leaves it alone. To discard changes inside it, open that repo.`,
    LINKED: (path: string) => `${path} is in a folder that links to another place on the disk, so the app leaves it alone.`,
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
    NO_WEB: () => 'The remote of this repo has no web page.',
    NOT_GITHUB: () => 'This repo has no remote on https://github.com.',
    URL_SECRET: () => 'This URL contains a password or token, which Git would save on disk as plain text. Remove the part before the @, then sign in with an account instead.',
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
    unmerged: 'Some files still have conflicts. Fix them under File Status first.',
    conflict: 'There are conflicts. Fix the files under File Status, then mark them resolved.',
    unfinished: 'Another operation is still in progress. Finish or abort it under File Status first.',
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
    gone: 'That folder no longer exists. If you moved or deleted it, right-click its tab to remove the repo from the list.',
    notRepo: 'That folder is not a Git repo.',
    notYours: 'That folder belongs to another Windows user, so Git will not open it.',
    folderTaken: 'There is already a folder with that name, and it is not empty.',
  },

  /** Bảng Hướng dẫn: từng phần, mỗi dòng là tên nút và cách dùng. */
  guideTitle: 'User guide',
  guide: [
    ['Toolbar', [
      [names.commitNav, 'Opens File Status: click + on the files, describe the change, then click Commit at the bottom. The number counts changed files.'],
      [names.pull, 'Brings new commits into the current branch. The number counts commits waiting to be pulled.'],
      [names.push, 'Sends your commits to the remote. The number counts commits not pushed yet.'],
      [names.forcePush, 'In the Repository menu. Replaces the branch on the remote with your local one, after you rewrote commits that were already pushed.'],
      [names.fetch, 'Shows what is new on the remote without touching your branch.'],
      [names.newBranch, 'Creates a branch from where you are and switches to it.'],
      [names.mergeBtn, 'Merges another branch into the current one.'],
      [names.stash, 'Puts your changes aside. Get them back with Apply or Pop.'],
      [names.discardRun, 'Throws away every change that is not staged. This cannot be undone, so you are asked first.'],
      [names.newTag, 'Marks the current commit, for example as v1.0.'],
      [names.openTerminal, 'Opens a terminal in the repo folder.'],
      [names.openFolder, 'Opens the repo folder in File Explorer.'],
      [names.openRemote, 'Opens the web page of the repo.'],
      [names.settings, 'Light or dark, and the language.'],
    ]],
    ['Left column', [
      [names.changes, 'The files you changed. Pick files and commit here.'],
      [names.history, 'Every commit and the branch graph. Right-click a commit for more actions.'],
      [names.search, 'Finds commits in the whole history by message, author or ID. The box below it filters branches, tags and stashes.'],
      [names.branches, 'Branches on this computer. Click to show one in History, double-click to check it out, right-click for more actions.'],
      [names.remote, 'Branches on the remote, as of the last fetch.'],
      [names.tags, 'Click to show a tag in History.'],
      [names.stashes, 'Changes you put aside. Click one to look inside.'],
    ]],
    [names.changes, [
      [`${names.stageAll}, ${names.stageSelected}`, 'Puts the changes into the next commit. The + at the end of a file does the same.'],
      [`${names.unstageAll}, ${names.unstageSelected}`, 'Takes the changes out of the next commit. They are not lost. The − at the end of a file does the same.'],
      [`${names.stagePart(0)}, ${names.unstagePart(0)}`, 'Works on one part of a file. Click or drag over changed lines to work with only those lines, press Esc to clear them.'],
      [names.discard, 'In the right-click menu of a file. Throws its changes away. This cannot be undone, so you are asked first.'],
      [names.amend, 'Changes the last commit instead of making a new one.'],
      [`${names.openFile}, ${names.resolved}`, 'For conflicts: open the file to fix it, then mark it resolved.'],
      [`${names.resume}, ${names.skip}, Abort`, 'When a rebase, cherry-pick or revert has stopped: go on, leave this commit out, or go back to how it was before.'],
    ]],
    ['Right-click a branch or tag', [
      [names.checkout, 'Switches to the branch.'],
      [names.mergeInto('…'), 'Merges this branch into the current one.'],
      [names.rebaseOnto('…'), 'Rewrites the commits that are only on the current branch on top of this branch.'],
      [names.pushTag, 'Sends the tag to the remote.'],
      [`${names.deleteBranch}, ${names.deleteTag}`, 'You are told first if any commits would be lost.'],
    ]],
    ['Right-click a commit', [
      [`${names.branchHere}, ${names.tagHere}`, 'Creates a branch or a tag at this commit.'],
      [names.cherryPick('…'), 'Copies a commit from another branch onto the current one.'],
      [names.revert, 'Makes a new commit that undoes this one.'],
      [names.rearrange, 'Reorders the commits from here on, edits their messages, combines one with the commit below (Squash) or removes it (Drop).'],
      [names.resetHere('…'), 'Moves the current branch back to this commit. You choose what happens to the later changes.'],
    ]],
    [names.stashes, [
      [names.apply, 'Brings the changes back and keeps the stash.'],
      [names.pop, 'Brings the changes back, then deletes the stash.'],
    ]],
    ['Tabs and shortcuts', [
      ['+', 'Opens a new tab with the repos on this computer. Double-click one to open it, right-click to remove it from the list.'],
      ['Ctrl+W', 'Closes the current tab, like the X or a middle click. The repo stays in the list.'],
      ['Ctrl+Enter', 'Commits, while you are typing the message.'],
      ['F5', 'Refreshes.'],
    ]],
  ] as [string, [string, string][]][],
}

export type Text = typeof en

const viec = (name: string): Job => ({ doing: `Đang ${name}…`, done: `Đã ${name}`, failed: `Không ${name} được` })
const DO: Record<State, string> = { merge: 'gộp', rebase: 'viết lại nhánh', 'cherry-pick': 'chép', revert: 'hoàn tác' }

/** `server` là tên nơi chứa repo: GitHub, hoặc "máy chủ" khi repo nằm ở chỗ khác. */
const vi = (server: string): Text => ({
  ...names,

  detached: 'Không ở nhánh nào', pickRepo: 'Chọn thư mục kho', pickNew: 'Chọn thư mục để tạo kho mới', guideBtn: 'Hướng dẫn',

  noGit: 'Không tìm thấy Git trên máy', noGitHelp: 'Cài Git cho Windows từ git-scm.com rồi mở lại ứng dụng.',
  opening: 'Đang mở kho…', notOpened: name => `Không mở được ${name}`,
  firstRepo: 'Thêm kho đầu tiên', firstRepoHelp: 'Bấm Add để chọn thư mục kho đang có trên máy, Clone để sao chép một kho về, hoặc Create để tạo kho mới.',

  gitError: 'Git báo lỗi', repoNotOpened: 'Không mở được kho', partBroken: 'Không hiện được phần này',
  askTrust: name => `Bạn có tin kho ${name} không?`,
  askTrustHelp: 'Kho này có cài đặt có thể chạy chương trình trên máy bạn, gửi code sang nơi khác hoặc làm lộ đăng nhập, nên chưa được mở. Chỉ tin nếu bạn tự đặt các cài đặt này hoặc biết rõ ai đặt.',
  loading: 'Đang tải', notices: 'Thông báo',

  syncWith: `Đồng bộ ${server}`, switchBranch: 'Chuyển nhánh nhanh',
  unnamedStash: branch => branch ? `Chưa đặt tên, từ ${branch}` : 'Chưa đặt tên',

  step1: 'Bước 1 · Chọn thay đổi', step2: 'Bước 2 · Ghi bản ghi',
  changedFiles: 'Tệp thay đổi',
  noChanges: 'Không có thay đổi nào', noChangesHelp: 'Sửa tệp trong kho rồi quay lại đây để ghi.',
  nested: 'Thư mục này là một kho khác nằm trong kho này.',
  message: 'Nội dung bản ghi', messagePlaceholder: 'Ghi ngắn gọn bạn vừa sửa gì (Ctrl+Enter để ghi)…',
  amendPushed: `Bản ghi này đã có trên ${server}. Sửa xong thì phải gửi đè (Force push).`,

  inProgress: (state, branch, step) => `Đang ${DO[state]}${state === 'rebase' && branch ? ` ${branch}` : ''} dở${step ? ` (bước ${step[0]}/${step[1]})` : ''}.`,
  conflictsLeft: n => `Còn ${n} tệp xung đột: mở tệp để sửa, xong thì bấm Mark resolved.`,
  mergeReady: 'Đã hết xung đột, bấm Commit để kết thúc.', resumeReady: 'Đã hết xung đột, bấm Continue.',
  nothingToAdd: 'Bản ghi này không còn thay đổi nào để thêm, bấm Skip this commit.',

  commitList: 'Lịch sử bản ghi', commitFiles: 'Tệp trong bản ghi', headHere: 'Đang đứng ở đây',
  searchCommits: 'Tìm bản ghi theo nội dung, tác giả hoặc mã…', noSearchResults: 'Không tìm thấy bản ghi nào khớp.',
  copiedId: 'Đã sao chép mã bản ghi',
  noCommits: 'Kho chưa có bản ghi nào', noCommitsHelp: 'Chọn vài tệp ở File Status rồi bấm Commit.',
  stashedAt: date => `Cất lúc ${date}`,
  fromPath: path => `từ ${path}`,
  kinds: {
    A: 'Thêm mới', '?': 'Chưa được theo dõi', M: 'Đã sửa', T: 'Đổi kiểu tệp', D: 'Đã xóa', R: 'Đổi tên', C: 'Bản chép', U: 'Xung đột',
  },

  noNewline: 'Cuối tệp không có dấu xuống dòng', cut: 'Thay đổi quá dài nên chỉ hiện một phần.',
  binary: 'Tệp nhị phân, không xem được thay đổi.', newEmpty: 'Tệp mới, chưa có nội dung.', deletedEmpty: 'Tệp trống đã bị xóa.',
  modeOnly: (from, to) => `Chỉ đổi quyền của tệp, từ ${from} sang ${to}.`,
  renameOnly: 'Chỉ đổi tên, nội dung giữ nguyên.', same: 'Không có khác biệt về nội dung.',

  whichAccount: 'Kho này dùng tài khoản GitHub nào?',
  whichAccountHelp: 'Ứng dụng thử kết nối trước, được mới lưu. Cửa sổ lệnh cũng sẽ dùng tài khoản này cho kho.',
  accounts: 'Tài khoản GitHub', inUse: 'đang dùng', loadingAccounts: 'Đang lấy danh sách tài khoản…',
  testing: name => `Đang thử kết nối bằng ${name}…`,
  noAccess: name => `${name} không có quyền vào kho này, hãy chọn tài khoản khác.`,
  signInFirst: 'Đăng nhập trước khi thêm kho', signInFirstHelp: 'Chỉ cần một tài khoản và đăng nhập một lần. Những kho thêm sau không hỏi lại.',
  signInForGitLab: 'Kho này cần tài khoản GitLab', signInForGitLabHelp: 'Đăng nhập một lần, mọi kho GitLab trên máy này dùng chung.',
  forGitLab: 'dùng cho kho GitLab',
  noAccounts: 'Chưa có tài khoản nào. Hãy đăng nhập, hoặc lấy tài khoản GitHub có sẵn trong Windows.',
  signIn: 'Hãy đăng nhập trên trình duyệt vừa mở…', signedOut: 'đã hết đăng nhập',
  inWindows: 'Tài khoản có sẵn trong Windows', noneInWindows: 'Windows không có tài khoản GitHub nào khác.',
  cloneTitle: 'Sao chép kho về máy', repoUrl: 'Địa chỉ kho', intoFolder: 'Đặt trong thư mục', cloning: 'Đang sao chép…',
  branchTitle: 'Tạo nhánh', branchFrom: from => `Bắt đầu từ ${from}. Tạo xong sẽ chuyển sang nhánh mới.`, branchName: 'Tên nhánh',
  tagTitle: 'Tạo thẻ', tagOn: on => `Gắn vào ${on}.`, tagName: 'Tên thẻ', tagNote: 'Ghi chú (không bắt buộc)', tagPush: `Gửi thẻ này lên ${server} luôn`,
  stashDialog: 'Cất tạm các thay đổi', stashHelp: 'Các tệp trở về như bản ghi cuối. Muốn lấy lại thay đổi thì bấm Apply hoặc Pop.',
  stashName: 'Tên (không bắt buộc)', stashUntracked: 'Gồm cả tệp chưa được theo dõi',
  resetTitle: branch => `Đưa ${branch} về bản ghi này?`,
  resetHelp: (commit, branch) => `${commit}. Các bản ghi mới hơn sẽ không còn trên ${branch}.`,
  resetModes: 'Làm gì với các thay đổi',
  reset: {
    soft: ['Soft', 'Giữ mọi thay đổi, để ở Staged files.', names.softRun],
    mixed: ['Mixed', 'Giữ mọi thay đổi, để ở Unstaged files.', names.mixedRun],
    hard: ['Hard', 'Đưa tệp về đúng lúc bản ghi này, xóa hết mọi thay đổi sau đó (kể cả phần chưa ghi). Không lấy lại được.', names.hardRun],
  },
  rearrangeTitle: branch => `Sắp xếp lại bản ghi trên ${branch}`,
  rearrangeHelp: 'Mới nhất ở trên. Kéo một bản ghi, hoặc bấm Alt+↑ và Alt+↓, để đổi thứ tự. Bấm vào bản ghi để sửa nội dung.',
  dropped: 'Bản ghi này sẽ bị bỏ cùng với các thay đổi trong đó.',
  rearrangePushed: `Một số bản ghi ở đây đã có trên ${server}. Làm xong thì phải gửi đè (Force push).`,

  rebaseTitle: (here, onto) => `Dời ${here} lên ${onto}?`,
  rebaseHelp: (here, onto, pushed) => `Các bản ghi riêng của ${here} được viết lại, đặt sau ${onto}.${pushed ? ` Phần đã có trên ${server} thì sau đó phải gửi đè (Force push).` : ''}`,
  deleteBranchTitle: (name, remote) => `Xóa nhánh ${name}${remote ? ` trên ${server}` : ''}?`,
  deleteBranchHelp: (lost, remote) =>
    (lost ? `${lost} bản ghi chỉ có trên nhánh này và sẽ mất.` : 'Không mất bản ghi nào: chúng đều còn ở nhánh khác.')
      + (remote ? ' Mọi người dùng chung kho sẽ không còn thấy nhánh này.' : ''),
  deleteTagTitle: name => `Xóa thẻ ${name}?`, deleteTagHelp: `Chỉ xóa trên máy này. Nếu đã gửi lên thì thẻ trên ${server} vẫn còn.`,
  dropStashTitle: 'Xóa bản cất tạm này?', dropStashHelp: 'Các thay đổi trong đó sẽ mất.',
  discardTitle: files => files > 1 ? `Bỏ thay đổi ở ${files} tệp?` : 'Bỏ thay đổi ở tệp này?',
  discardUntracked: path => `${path} (xóa hẳn tệp)`,
  discardHelp: gone => gone ? `Không lấy lại được. ${gone} tệp chưa được theo dõi sẽ bị xóa khỏi ổ đĩa.` : 'Không lấy lại được các thay đổi này.',
  discardPartTitle: lines => lines ? `Bỏ ${lines} dòng thay đổi này?` : 'Bỏ đoạn thay đổi này?',
  discardPartHelp: 'Không lấy lại được.',
  abortTitle: state => `Hủy ${DO[state]} đang dở?`,
  abortHelp: state => `Mọi thứ trở về như trước khi ${DO[state]}. Phần xung đột đã sửa sẽ mất.`,
  skipTitle: 'Bỏ qua bản ghi này?',
  skipHelp: state => state === 'rebase' ? 'Bản ghi này sẽ không còn trên nhánh sau khi viết lại xong.' : 'Phần đã sửa cho bản ghi này sẽ mất.',
  pushTitle: (branch, target) => `Gửi ${branch} lên ${target}?`,
  pushHelp: (branch, target) => `${branch} đang gắn với ${target} nên các bản ghi sẽ vào thẳng nhánh đó. Muốn gửi thành nhánh riêng thì tạo nhánh mới bằng nút Branch rồi Push nhánh mới.`,
  forceTitle: branch => `Gửi đè ${branch} lên ${server}?`,
  forceHelp: (lost, target) => lost
    ? `${lost} bản ghi dưới đây trên ${target} sẽ bị thay bằng nhánh trên máy. Git sẽ từ chối nếu ở đó có bản ghi bạn chưa từng lấy về.`
    : `Không có bản ghi nào trên ${target} bị mất.`,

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
    POINTS_AWAY: path => `${path} là một kho khác và dẫn sang máy khác. Mở kho này thì Windows gửi thông tin đăng nhập tới máy đó, nên ứng dụng chưa thêm vào. Hãy xóa ${path}/.git rồi thêm lại.`,
    UNTRUSTED: () => 'Cài đặt của kho vừa thay đổi nên chưa làm gì cả. Hãy xem lại các cài đặt đó trước.',
    UNKNOWN_REPO: () => 'Kho này không còn trong danh sách. Hãy thêm lại.',
    BAD_NAME: name => `Tên không hợp lệ: ${name}`,
    BAD_ID: () => 'Mã bản ghi không hợp lệ.',
    BAD_ACCOUNT: () => 'Tên tài khoản không hợp lệ.',
    LOGIN_FAILED: why => `Chưa đăng nhập được GitLab, hãy thử lại. ${why}`,
    SIGNED_OUT: name => `Tài khoản ${name} không còn đăng nhập trên máy này. Hãy đăng nhập lại hoặc chọn tài khoản khác.`,
    EXIT: code => `Git dừng với mã ${code}.`,
    NESTED: path => `${path} là một kho khác nên ứng dụng không đụng tới. Muốn bỏ thay đổi bên trong thì mở kho đó.`,
    LINKED: path => `${path} nằm trong một thư mục nối sang chỗ khác trên ổ đĩa nên ứng dụng không đụng tới.`,
    CANT_DISCARD: path => `Không bỏ thay đổi ở ${path} được. Bấm F5 rồi thử lại.`,
    CHANGED: path => `${path} đã thay đổi. Hãy xem lại rồi thử lại.`,
    NO_STATE: () => 'Không còn việc nào đang dở.',
    STASH_CHANGED: () => 'Danh sách cất tạm đã thay đổi. Hãy xem lại rồi thử lại.',
    BRANCH_CHANGED: () => 'Nhánh đã thay đổi. Hãy mở lại phần sắp xếp.',
    DIRTY: () => 'Còn thay đổi chưa ghi. Bấm Commit hoặc Stash trước đã.',
    NO_REMOTE: () => 'Kho này chưa nối với GitHub hay máy chủ nào khác.',
    DETACHED: () => 'Bạn không ở nhánh nào. Hãy chuyển sang một nhánh (Checkout) trước khi gửi lên.',
    UNKNOWN_REMOTE: name => `Không rõ ${name} nằm ở đâu.`,
    NO_REPO_NAME: url => `Không lấy được tên kho từ ${url}`,
    NO_WEB: () => 'Nơi chứa kho này không có trang web.',
    NOT_GITHUB: () => 'Kho này không nối với https://github.com.',
    URL_SECRET: () => 'Địa chỉ này có kèm mật khẩu hoặc mã đăng nhập, Git sẽ lưu nó thành chữ thường trên máy. Hãy xóa phần đứng trước dấu @, rồi đăng nhập bằng tài khoản.',
    BROKEN_LIST: why => `Danh sách kho bị hỏng: ${why}`,
    RESOLVED: path => `${path} không còn xung đột.`,
  },

  hints: {
    account: 'Tài khoản đang dùng không có quyền vào kho này, hoặc đã hết hạn đăng nhập.',
    pullFirst: `Trên ${server} có bản ghi mà máy này chưa có. Bấm Pull trước rồi Push lại.`,
    tagTaken: `Trên ${server} đã có thẻ cùng tên gắn vào bản ghi khác. Xóa thẻ ở đó trước, hoặc đặt tên khác.`,
    unseen: `Trên ${server} có bản ghi bạn chưa từng lấy về nên không gửi đè. Bấm Fetch rồi xem lại trước.`,
    overwrite: 'Các tệp bạn đang sửa sẽ bị ghi đè. Bấm Commit hoặc Stash, hay chuyển chúng đi chỗ khác trước.',
    dirty: 'Còn thay đổi chưa ghi. Bấm Commit hoặc Stash trước đã.',
    unmerged: 'Vẫn còn tệp xung đột. Sửa chúng ở File Status trước đã.',
    conflict: 'Có xung đột. Sửa các tệp ở File Status rồi bấm Mark resolved.',
    unfinished: 'Đang có việc dở. Làm tiếp hoặc hủy nó ở File Status trước đã.',
    nothing: 'Không có gì thay đổi nên không tạo bản ghi mới.',
    offline: 'Không kết nối được. Kiểm tra mạng rồi thử lại.',
    nameTaken: 'Tên này đã có rồi.',
    nameClash: 'Tên này vướng một nhánh có sẵn: không thể có cả a và a/b.',
    badName: 'Git không nhận tên này. Đừng dùng dấu cách và các ký tự ~ ^ : ? * [ \\',
    whoAreYou: 'Git chưa biết tên và email của bạn. Bấm Terminal và chạy một lần: git config --global user.name "…" và git config --global user.email "…"',
    locked: 'Có chương trình Git khác đang chạy trong kho này. Đợi nó xong rồi thử lại.',
    noUpstream: `Nhánh này chưa có trên ${server} nên không có gì để lấy về. Hãy bấm Push trước.`,
    diverged: `Nhánh này và ${server} đều có bản ghi mới, mà Git chưa được dặn cách ghép. Muốn gộp thì bấm Terminal và chạy một lần: git config --global pull.rebase false`,
    otherFolder: 'Nhánh này đang được mở ở một thư mục khác.',
    protected: `Nhánh này được bảo vệ trên ${server} nên không gửi thẳng lên được.`,
    defaultBranch: `Đây là nhánh chính của kho trên ${server}. Muốn xóa thì đổi nhánh chính ở đó trước.`,
    privateEmail: 'GitHub từ chối vì có bản ghi chứa email riêng tư của bạn. Hãy cho phép, hoặc dùng địa chỉ GitHub cấp, ở phần cài đặt email trên GitHub.',
    tooBig: 'GitHub không nhận tệp lớn hơn 100 MB.',
    gone: 'Thư mục này không còn nữa. Nếu bạn đã chuyển hoặc xóa nó thì chuột phải vào tab của kho để gỡ nó khỏi danh sách.',
    notRepo: 'Thư mục này không phải là kho Git.',
    notYours: 'Thư mục này thuộc về người dùng Windows khác nên Git không mở.',
    folderTaken: 'Đã có thư mục cùng tên và nó không trống.',
  },

  guideTitle: 'Hướng dẫn sử dụng',
  guide: [
    ['Thanh công cụ', [
      [names.commitNav, 'Mở File Status để ghi thay đổi: bấm dấu + ở các tệp cần ghi, gõ nội dung rồi bấm Commit ở góc dưới. Số trên nút là số tệp đang thay đổi.'],
      [names.pull, `Lấy bản ghi mới trên ${server} về nhánh đang đứng. Số trên nút là số bản ghi đang chờ lấy về.`],
      [names.push, `Gửi bản ghi trên máy này lên ${server}. Số trên nút là số bản ghi chưa gửi.`],
      [names.forcePush, `Gửi đè, nằm trong menu Repository. Thay nhánh trên ${server} bằng nhánh trên máy, dùng khi bạn đã sửa các bản ghi từng gửi lên.`],
      [names.fetch, `Kiểm tra ${server} có gì mới, chưa đụng tới nhánh đang đứng.`],
      [names.newBranch, 'Tạo nhánh mới từ chỗ đang đứng rồi chuyển sang nhánh đó.'],
      [names.mergeBtn, 'Gộp một nhánh khác vào nhánh đang đứng.'],
      [names.stash, 'Cất tạm các thay đổi sang một bên, tệp trở về như bản ghi cuối. Lấy lại bằng Apply hoặc Pop.'],
      [names.discardRun, 'Bỏ hẳn mọi thay đổi chưa chọn, không lấy lại được nên luôn hỏi lại trước.'],
      [names.newTag, 'Gắn thẻ vào bản ghi đang đứng, ví dụ v1.0.'],
      [names.openTerminal, 'Mở cửa sổ lệnh tại thư mục kho.'],
      [names.openFolder, 'Mở thư mục kho trên máy.'],
      [names.openRemote, 'Mở trang web của kho.'],
      [names.settings, 'Đổi giao diện sáng hoặc tối, đổi ngôn ngữ.'],
    ]],
    ['Cột trái', [
      [names.changes, 'Các tệp đang thay đổi. Chọn tệp và ghi ở đây.'],
      [names.history, 'Mọi bản ghi và sơ đồ nhánh. Chuột phải vào một bản ghi để có thêm việc.'],
      [names.search, 'Tìm bản ghi trong cả lịch sử theo nội dung, tác giả hoặc mã. Ô bên dưới để lọc nhánh, thẻ và bản cất tạm.'],
      [names.branches, 'Nhánh trên máy này. Bấm để xem trong History, bấm đúp để chuyển sang, chuột phải để có thêm việc.'],
      [names.remote, `Nhánh trên ${server}, tính tới lần kiểm tra gần nhất.`],
      [names.tags, 'Các thẻ. Bấm để xem trong History.'],
      [names.stashes, 'Các thay đổi đã cất tạm. Bấm để xem bên trong.'],
    ]],
    [names.changes, [
      [`${names.stageAll}, ${names.stageSelected}`, 'Chọn thay đổi để đưa vào bản ghi tới. Dấu + ở cuối dòng cũng vậy.'],
      [`${names.unstageAll}, ${names.unstageSelected}`, 'Bỏ chọn, không đưa vào bản ghi tới, thay đổi vẫn còn. Dấu − ở cuối dòng cũng vậy.'],
      [`${names.stagePart(0)}, ${names.unstagePart(0)}`, 'Chỉ làm với một đoạn của tệp. Bấm hoặc kéo qua các dòng thay đổi để chỉ làm với các dòng đó, bấm Esc để bỏ chọn dòng.'],
      [names.discard, 'Trong menu chuột phải của tệp. Bỏ hẳn thay đổi, không lấy lại được nên luôn hỏi lại trước.'],
      [names.amend, 'Sửa bản ghi cuối thay vì tạo bản ghi mới.'],
      [`${names.openFile}, ${names.resolved}`, 'Khi có xung đột: mở tệp để sửa, sửa xong thì đánh dấu là đã xử lý.'],
      [`${names.resume}, ${names.skip}, Abort`, 'Khi có việc dừng giữa chừng: làm tiếp, bỏ qua bản ghi này, hoặc hủy để trở về như trước khi làm.'],
    ]],
    ['Chuột phải vào nhánh hoặc thẻ', [
      [names.checkout, 'Chuyển sang nhánh này.'],
      [names.mergeInto('…'), 'Gộp nhánh này vào nhánh đang đứng.'],
      [names.rebaseOnto('…'), 'Dời nhánh: viết lại các bản ghi riêng của nhánh đang đứng, đặt sau nhánh này.'],
      [names.pushTag, `Gửi thẻ lên ${server}.`],
      [`${names.deleteBranch}, ${names.deleteTag}`, 'Xóa nhánh hoặc thẻ. Nếu có bản ghi sẽ mất thì được báo trước.'],
    ]],
    ['Chuột phải vào bản ghi', [
      [`${names.branchHere}, ${names.tagHere}`, 'Tạo nhánh hoặc gắn thẻ tại bản ghi này.'],
      [names.cherryPick('…'), 'Chép bản ghi của nhánh khác vào nhánh đang đứng.'],
      [names.revert, 'Hoàn tác: tạo bản ghi mới làm ngược lại bản ghi này.'],
      [names.rearrange, 'Sắp xếp lại các bản ghi từ đây trở đi: đổi thứ tự, sửa nội dung, gộp vào bản ghi ngay bên dưới (Squash) hoặc bỏ đi (Drop).'],
      [names.resetHere('…'), 'Đưa nhánh đang đứng về bản ghi này. Bạn chọn giữ hay xóa các thay đổi sau đó.'],
    ]],
    [names.stashes, [
      [names.apply, 'Lấy thay đổi ra và giữ lại bản cất.'],
      [names.pop, 'Lấy thay đổi ra rồi xóa bản cất.'],
    ]],
    ['Tab và phím tắt', [
      ['+', 'Mở tab mới có danh sách kho trên máy. Bấm đúp vào kho để mở, chuột phải để gỡ khỏi danh sách.'],
      ['Ctrl+W', 'Đóng tab đang mở, giống nút X hoặc bấm chuột giữa. Kho vẫn còn trong danh sách.'],
      ['Ctrl+Enter', 'Ghi, khi đang gõ nội dung bản ghi.'],
      ['F5', 'Làm mới.'],
    ]],
  ],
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
