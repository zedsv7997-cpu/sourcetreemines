pub mod accounts;
pub mod git;
pub mod ops;
pub mod patch;
pub mod read;
pub mod repos;

use accounts::{Account, Added};
use git::Running;
use ops::{HunkOp, ResetMode, StashOp, Step, Todo};
use read::{Branch, Commit, CommitFile, DiffText, FileChange, LastCommit, Stash, Status, Tag};
use repos::Repos;
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::{AppHandle, Manager, State, window::Color};

type Res<T> = Result<T, String>;

/// Nền tối của giao diện, là `--background` trong app/src/index.css.
const DARK: Color = Color(18, 22, 31, 255);

#[derive(Default)]
struct App {
    running: Running,
    busy: Mutex<()>,
}

impl App {
    /// Mỗi lúc chỉ một thao tác ghi.
    fn write<T>(&self, f: impl FnOnce(&Running) -> Res<T>) -> Res<T> {
        let _guard = self.busy.try_lock().map_err(|_| "BUSY")?;
        f(&self.running)
    }
}

// ---- danh sách repo

fn repos_file(app: &AppHandle) -> Res<PathBuf> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("repos.json"))
}

#[tauri::command(async)]
fn repos(app: AppHandle) -> Res<Repos> {
    repos::load(&repos_file(&app)?)
}

/// Thêm nếu chưa có, và ghi nhớ là repo mở gần nhất. Trả về thư mục gốc của repo.
#[tauri::command(async)]
fn open_repo(app: AppHandle, path: PathBuf) -> Res<String> {
    let root = git::git(&path).read_only().args(["rev-parse", "--show-toplevel"]).ok()?.trim_end().to_string();
    let file = repos_file(&app)?;
    let mut list = repos::load(&file)?;
    if !list.repos.contains(&root) {
        list.repos.push(root.clone());
    }
    list.last = Some(root.clone());
    repos::save(&file, &list)?;
    Ok(root)
}

#[tauri::command(async)]
fn remove_repo(app: AppHandle, path: String) -> Res<Repos> {
    let file = repos_file(&app)?;
    let mut list = repos::load(&file)?;
    list.repos.retain(|r| *r != path);
    list.last = list.last.filter(|l| *l != path);
    repos::save(&file, &list)?;
    Ok(list)
}

// ---- đọc

#[tauri::command(async)]
fn status(repo: PathBuf) -> Res<Status> {
    read::status(&repo)
}

#[tauri::command(async)]
fn log(repo: PathBuf, count: usize) -> Res<Vec<Commit>> {
    read::log(&repo, count)
}

#[tauri::command(async)]
fn branches(repo: PathBuf) -> Res<Vec<Branch>> {
    read::branches(&repo)
}

#[tauri::command(async)]
fn tags(repo: PathBuf) -> Res<Vec<Tag>> {
    read::tags(&repo)
}

#[tauri::command(async)]
fn only_on(repo: PathBuf, name: String, remote: bool) -> Res<usize> {
    read::only_on(&repo, &name, remote)
}

#[tauri::command(async)]
fn stashes(repo: PathBuf) -> Res<Vec<Stash>> {
    read::stashes(&repo)
}

#[tauri::command(async)]
fn commit_files(repo: PathBuf, id: String) -> Res<Vec<CommitFile>> {
    read::commit_files(&repo, &id)
}

#[tauri::command(async)]
fn stash_files(repo: PathBuf, id: String) -> Res<Vec<CommitFile>> {
    read::stash_files(&repo, &id)
}

#[tauri::command(async)]
fn diff_file(repo: PathBuf, file: FileChange, staged: bool) -> Res<DiffText> {
    read::diff_file(&repo, &file, staged)
}

#[tauri::command(async)]
fn diff_commit(repo: PathBuf, file: CommitFile) -> Res<DiffText> {
    read::diff_commit(&repo, &file)
}

#[tauri::command(async)]
fn last_commit(repo: PathBuf) -> Res<LastCommit> {
    read::last_commit(&repo)
}

// ---- thao tác trên máy

#[tauri::command(async)]
fn stage(app: State<App>, repo: PathBuf, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::stage(&repo, &paths))
}

#[tauri::command(async)]
fn unstage(app: State<App>, repo: PathBuf, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::unstage(&repo, &paths))
}

#[tauri::command(async)]
fn discard(app: State<App>, repo: PathBuf, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::discard(&repo, &paths))
}

#[tauri::command(async)]
fn hunk(app: State<App>, repo: PathBuf, path: String, id: String, lines: Option<Vec<usize>>, op: HunkOp) -> Res<()> {
    app.write(|_| ops::hunk(&repo, &path, &id, lines.as_deref(), op))
}

#[tauri::command(async)]
fn commit(app: State<App>, repo: PathBuf, message: String, amend: bool) -> Res<()> {
    app.write(|_| ops::commit(&repo, &message, amend))
}

#[tauri::command(async)]
fn create_branch(app: State<App>, repo: PathBuf, name: String, start: String) -> Res<()> {
    app.write(|_| ops::create_branch(&repo, &name, &start))
}

#[tauri::command(async)]
fn checkout(app: State<App>, repo: PathBuf, name: String, remote: bool) -> Res<()> {
    app.write(|_| ops::checkout(&repo, &name, remote))
}

#[tauri::command(async)]
fn merge(app: State<App>, repo: PathBuf, branch: String) -> Res<()> {
    app.write(|_| ops::merge(&repo, &branch))
}

#[tauri::command(async)]
fn rebase(app: State<App>, repo: PathBuf, onto: String) -> Res<()> {
    app.write(|_| ops::rebase(&repo, &onto))
}

#[tauri::command(async)]
fn rearrange(app: State<App>, repo: PathBuf, todo: Vec<Todo>) -> Res<()> {
    app.write(|_| ops::rearrange(&repo, &todo))
}

#[tauri::command(async)]
fn cherry_pick(app: State<App>, repo: PathBuf, id: String) -> Res<()> {
    app.write(|_| ops::cherry_pick(&repo, &id))
}

#[tauri::command(async)]
fn revert(app: State<App>, repo: PathBuf, id: String) -> Res<()> {
    app.write(|_| ops::revert(&repo, &id))
}

#[tauri::command(async)]
fn resume(app: State<App>, repo: PathBuf, step: Step) -> Res<()> {
    app.write(|_| ops::resume(&repo, step))
}

#[tauri::command(async)]
fn delete_branch(app: State<App>, repo: PathBuf, name: String) -> Res<()> {
    app.write(|_| ops::delete_branch(&repo, &name))
}

#[tauri::command(async)]
fn create_tag(app: State<App>, repo: PathBuf, name: String, id: String, message: String) -> Res<()> {
    app.write(|_| ops::create_tag(&repo, &name, &id, &message))
}

#[tauri::command(async)]
fn delete_tag(app: State<App>, repo: PathBuf, name: String) -> Res<()> {
    app.write(|_| ops::delete_tag(&repo, &name))
}

#[tauri::command(async)]
fn reset(app: State<App>, repo: PathBuf, id: String, mode: ResetMode) -> Res<()> {
    app.write(|_| ops::reset(&repo, &id, mode))
}

#[tauri::command(async)]
fn stash_push(app: State<App>, repo: PathBuf, message: String, untracked: bool) -> Res<()> {
    app.write(|_| ops::stash_push(&repo, &message, untracked))
}

#[tauri::command(async)]
fn stash_op(app: State<App>, repo: PathBuf, index: usize, id: String, op: StashOp) -> Res<()> {
    app.write(|_| ops::stash_op(&repo, index, &id, op))
}

/// Mở bằng trình soạn thảo, không dùng chương trình mặc định: với .js, .bat thì Windows sẽ chạy file.
#[tauri::command(async)]
fn edit_conflict(repo: PathBuf, path: String) -> Res<()> {
    if !read::status(&repo)?.files.iter().any(|f| f.conflict && f.path == path) {
        return Err(format!("RESOLVED\t{path}"));
    }
    let code = ["LOCALAPPDATA", "ProgramFiles"].iter().filter_map(std::env::var_os).map(|dir| {
        let dir = Path::new(&dir);
        [dir.join("Programs/Microsoft VS Code/Code.exe"), dir.join("Microsoft VS Code/Code.exe")]
    });
    let editor = code.flatten().find(|p| p.exists()).unwrap_or("notepad.exe".into());
    Command::new(editor).arg(repo.join(&path)).spawn().map(drop).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn open_folder(repo: PathBuf) -> Res<()> {
    Command::new("explorer.exe").arg(&repo).spawn().map(drop).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn open_terminal(repo: PathBuf) -> Res<()> {
    let wt = std::env::var_os("LOCALAPPDATA").map(|d| Path::new(&d).join("Microsoft/WindowsApps/wt.exe"));
    if let Some(exe) = wt.filter(|p| p.exists()) {
        return Command::new(exe).arg("-d").arg(&repo).spawn().map(drop).map_err(|e| e.to_string());
    }
    Command::new("cmd.exe").args(["/C", "start", "", "powershell.exe", "-NoExit"]).current_dir(&repo).spawn().map(drop).map_err(|e| e.to_string())
}

// ---- mạng và tài khoản

#[tauri::command(async)]
fn fetch(app: State<App>, repo: PathBuf) -> Res<()> {
    app.write(|r| ops::fetch(&repo, r))
}

#[tauri::command(async)]
fn pull(app: State<App>, repo: PathBuf) -> Res<()> {
    app.write(|r| ops::pull(&repo, r))
}

#[tauri::command(async)]
fn push(app: State<App>, repo: PathBuf, force: bool) -> Res<()> {
    app.write(|r| ops::push(&repo, force, r))
}

#[tauri::command(async)]
fn push_tag(app: State<App>, repo: PathBuf, name: String) -> Res<()> {
    app.write(|r| ops::push_tag(&repo, &name, r))
}

#[tauri::command(async)]
fn delete_remote_branch(app: State<App>, repo: PathBuf, name: String) -> Res<()> {
    app.write(|r| ops::delete_remote_branch(&repo, &name, r))
}

#[tauri::command(async)]
fn clone_repo(app: State<App>, url: String, parent: PathBuf, account: Option<String>) -> Res<PathBuf> {
    app.write(|r| ops::clone(&url, &parent, account.as_deref(), r))
}

fn added(app: &AppHandle) -> Res<Vec<String>> {
    Ok(repos::load(&repos_file(app)?)?.accounts)
}

#[tauri::command(async)]
fn account(app: AppHandle, repo: PathBuf) -> Res<Account> {
    accounts::account(&repo, &added(&app)?)
}

#[tauri::command(async)]
fn account_ready(app: AppHandle, repo: PathBuf) -> Res<bool> {
    accounts::ready(&repo, &added(&app)?)
}

#[tauri::command(async)]
fn list_accounts(app: AppHandle) -> Res<Vec<Added>> {
    accounts::list(&added(&app)?)
}

/// Chỉ gọi khi người dùng muốn lấy tài khoản có sẵn trong Windows.
#[tauri::command(async)]
fn windows_accounts() -> Res<Vec<String>> {
    accounts::in_windows()
}

#[tauri::command(async)]
fn add_account(app: AppHandle, name: String) -> Res<()> {
    accounts::add(&repos_file(&app)?, &name)
}

#[tauri::command(async)]
fn remove_account(app: AppHandle, name: String) -> Res<()> {
    accounts::remove(&repos_file(&app)?, &name)
}

#[tauri::command(async)]
fn login(handle: AppHandle, app: State<App>) -> Res<Vec<String>> {
    app.write(|r| accounts::login(&repos_file(&handle)?, r))
}

#[tauri::command(async)]
fn set_account(app: State<App>, repo: PathBuf, username: String) -> Res<()> {
    app.write(|r| accounts::set_account(&repo, &username, r))
}

#[tauri::command(async)]
fn cancel(app: State<App>) {
    app.running.cancel();
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Mục Dán trong menu của app cần đọc clipboard, chỉ bật được khi tự tạo cửa sổ.
            let config = &app.config().app.windows[0];
            let w = tauri::WebviewWindowBuilder::from_config(app, config)?.enable_clipboard_access().build()?;
            // WebView2 trắng tới khi vẽ xong trang: đặt sẵn màu nền để không nháy trắng lúc mở ở chế độ tối.
            if w.theme().ok() == Some(tauri::Theme::Dark) {
                let _ = w.set_background_color(Some(DARK));
            }
            Ok(())
        })
        .manage(App::default())
        .invoke_handler(tauri::generate_handler![
            repos,
            open_repo,
            remove_repo,
            status,
            log,
            branches,
            tags,
            only_on,
            stashes,
            stash_files,
            commit_files,
            diff_file,
            diff_commit,
            last_commit,
            stage,
            unstage,
            discard,
            hunk,
            commit,
            create_branch,
            checkout,
            delete_branch,
            merge,
            rebase,
            rearrange,
            cherry_pick,
            revert,
            resume,
            reset,
            create_tag,
            delete_tag,
            stash_push,
            stash_op,
            edit_conflict,
            open_folder,
            open_terminal,
            fetch,
            pull,
            push,
            push_tag,
            delete_remote_branch,
            clone_repo,
            account,
            account_ready,
            list_accounts,
            windows_accounts,
            add_account,
            remove_account,
            login,
            set_account,
            cancel
        ])
        .run(tauri::generate_context!())
        .expect("không mở được cửa sổ");
}

#[test]
fn window_opens_in_the_page_colour() {
    let Color(r, g, b, _) = DARK;
    let css = include_str!("../../app/src/index.css");
    assert!(css.contains(&format!("--background: light-dark(#ffffff, #{r:02x}{g:02x}{b:02x});")));
}
