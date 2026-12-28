# TreeMine

A Git GUI for Windows, laid out like Sourcetree. Each repo is tied to one GitHub account: choose it once and you are not asked again, and several accounts on one computer never get mixed up.

![History: the branch graph, with the details and changes of one commit](docs/anh/lich-su.png)

## What it does

Buttons and menus have the same names as in Sourcetree. Guide, in the Help menu, explains every button.

- **Adding repos (New tab):** clone a repo, add one that is already on this computer, or create a new one. Each has its own page, as in Sourcetree, and accounts are under Remote. Every repo opens in its own tab.
- **File Status:** stage, unstage or discard whole files, hunks or single lines; commit and amend; ignore files or stop tracking them.
- **Looking at files:** line-by-line changes, the two versions of an image side by side, and who last changed each line and in which commit (blame).
- **History:** a branch graph with one color per branch, and a search by message, author or commit ID. Cherry-pick, revert, reset, and interactive rebase to reorder, squash, drop or reword commits.
- **Branches and tags:** create, check out, rename, merge, rebase and delete branches, here and on GitHub; create and push tags; check out an older commit or a tag.
- **GitHub or any other Git server:** fetch, pull and push, with a choice of remote, branch and how to merge. A repo can have several remotes. Force push never overwrites commits by others that you have not fetched.
- **Stashes:** give them a name, and look inside before you apply them.
- **Patches:** save changes or commits to a file for someone else, and apply a file you were sent.
- **Submodules:** add, open, update, change the address, delete. Submodules that are in step follow along when you check out, pull or merge.
- **Git LFS:** choose which large file types to keep separately, download them, and prune old versions on this computer.
- **Git-flow:** start and finish feature, release and hotfix branches. The git-flow program is not needed.
- **Conflicts and unfinished work:** a bar shows the next step, and you can abort at any time. Fix a conflicted file by hand, or take one whole side ('Mine' or 'Theirs').
- **Git errors:** common ones come with an explanation next to Git's own message.
- **Keyboard shortcuts** match Sourcetree and are shown in the menus. The app refreshes by itself when something in the repo changes.
- **Updates:** the version you have is shown next to the Help menu. When there is a newer version, an Update button appears at the top right. The app looks each time it opens, and when you click Check for updates in the Help menu. Click Update and the app downloads the new version, installs it over the old one and opens again. Your repos, accounts, settings and the message you are typing stay as they are.

Right-click a repo to open its folder, a terminal or its web page, to take it off the list, or to move its whole folder to the Recycle Bin.

![New tab: the repos on this computer and the right-click menu of one of them](docs/anh/new-tab.png)

Anything that could lose data asks first. The app is light or dark to match Windows; change that under Settings, Appearance.

![File Status: one line selected inside a hunk](docs/anh/chon-tung-dong.png)

Not available yet: listing your repos on GitHub, subtrees, pull requests, scheduled fetching, macOS and Linux.

## Accounts

A fresh install has no accounts, and you need to sign in to at least one GitHub or GitLab account before you can add a repo. Add and remove accounts under New tab, Remote. You sign in through the browser, or take a GitHub account that Windows already has. You can use several GitHub accounts but only one GitLab account (gitlab.com). Removing an account from the app does not sign it out of Windows or other apps.

Each GitHub account needs a nickname before you can use it, because everyone can read the name and email in the commits you push. The app writes the nickname to each repo's config, together with the address GitHub gives the account to hide its email (`…@users.noreply.github.com`), so commits made with `git` in a terminal carry them too. Change the nickname with the pencil under New tab, Remote. In a GitHub repo that has no account or nickname yet, the app asks before it commits. This includes repos that use SSH.

Before every push to GitHub, the app looks for real email addresses in the commits and tags you are about to send, such as commits you made before you had a nickname. If it finds any, it sends nothing and lists them. Tick the ones that are yours, and the app replaces them in every commit you have not pushed. Your files stay the same, only the commit IDs change.

The app does not change commits that are already on GitHub, and it cannot check a push made with `git` in a terminal. For those, turn on 'Block command line pushes that expose my email' under Settings, Emails on GitHub.

Before every pull or push, the app checks that the repo's account is still signed in on this computer. If it is, the app goes ahead without asking. If not, it tells you which account to sign in to again, and Git never opens a sign-in window of its own.

The app stores no passwords or tokens. Git Credential Manager, which comes with Git for Windows, keeps them in the Windows credential store. The app only writes the account name and nickname to each repo's config, so `git` in a terminal uses the right account too.

## Security

- A repo downloaded as a ZIP can carry Git settings and hooks that run programs, send your code elsewhere or expose your sign-in. The app checks for these first, in submodules too. If it finds any, it lists them, asks whether you trust the repo, and does not open it until you do.
- It checks again before every operation. Once you trust a repo, it only asks again when a setting or hook is new, or a hook has changed.
- Submodules are checked before they are used, just like a clone. If a submodule's address is a folder, the app does not open it, because Git blocks that too. The app does not delete or move a submodule that has uncommitted changes, or commits that are not on any branch.
- Hooks that Git LFS itself writes are recognized and not asked about. If a single character differs, the app asks.
- Hidden characters that reverse the direction of text are shown as codes such as `[U+202E]`, so the code you read is the code that runs.
- Limits: if a hook calls another file in the repo (Husky, for example), the app cannot tell when that file changes. A hook that is stored in the repo and replaced during a pull may still run that one time. A ZIP repo whose pack files were forged on purpose can still hide the file names described below. So only trust repos from people you trust.
- Commits by others can contain files with names like `\\server\folder`, or a `.lfsconfig` that points to such a computer. When Git writes them to disk, Windows sends your sign-in to that computer. The app checks before it clones, pulls, checks out, merges, applies a patch or restores a stash, and stops with an explanation if it finds one. Git in a terminal does not stop this.
- The app refuses to clone or add a repo address that contains a password or token, because Git would save it on disk as plain text.
- Each time it opens, and when you click Check for updates, the app reads the number of the newest version from GitHub. It sends nothing about you or your repos. It installs nothing until you click Update, and it downloads only from this repo, over HTTPS.
- When you set a nickname, the app asks GitHub for the public ID number of the account, which is part of the hidden address. It sends only the account name.

## Install

Download [TreeMine 0.3.10](https://github.com/zedsv7997-cpu/sourcetreemines/raw/releases/TreeMine_0.3.10_x64-setup.exe). You need [Git for Windows](https://git-scm.com) for the app to work. The installer is not signed, so Windows may show a warning: click More info, then Run anyway.

To build it yourself, you also need:

- [Node.js](https://nodejs.org) 24.15 or later
- [Rust](https://rustup.rs) and Visual Studio Build Tools with the C++ workload
- Tauri CLI: `cargo install tauri-cli --locked --version "^2"`

Then run this in the root folder of the repo:

```powershell
cd app
npm ci
cd ..
cargo tauri build
```

The installer ends up in `src-tauri/target/release/bundle/nsis/`.

## Development

| Task | Command | Run in |
|---|---|---|
| Start a development build | `cargo tauri dev` | root folder |
| Test the interface | `npm test` | `app/` |
| Test the Git side, against real Git | `cargo test` | `src-tauri/` |
| Publish a new version | `node release.mjs` | root folder |

`cargo test` needs the interface to be built first, with `npm run build` in `app/`.

Before publishing, raise the version in `tauri.conf.json`, `Cargo.toml`, `package.json` and the download link above, and commit. The script builds the installer, then pushes it to the `releases` branch, where installed copies look for it.

The interface is written in React and TypeScript, and the part that calls Git in Rust on Tauri 2. The scope, the behavior and the reasons behind each choice are in the [design document](docs/superpowers/specs/2026-12-23-git-gui-design.md) (in Vietnamese).
