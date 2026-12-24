pub mod accounts;
pub mod git;
pub mod ops;
pub mod patch;
pub mod read;
pub mod repos;
pub mod trust;

use accounts::{Account, Added};
use git::Running;
use ops::{HunkOp, ResetMode, StashOp, Step, Todo};
use read::{Branch, Commit, CommitFile, DiffText, FileChange, LastCommit, LogView, Stash, Status, Tag};
use repos::Repos;
use std::{
    ops::Deref,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::{
    AppHandle, Manager, State,
    ipc::{CommandArg, CommandItem, InvokeError},
    window::Color,
};

type Res<T> = Result<T, String>;

/// Nền tối của giao diện, là `--background` trong app/src/index.css.
const DARK: Color = Color(18, 22, 31, 255);

#[derive(Default)]
struct App {
    running: Running,
    busy: Mutex<()>,
    gate: trust::Gate,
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
    trust::open(&repos_file(&app)?, &path)
}

#[tauri::command(async)]
fn create_repo(path: PathBuf) -> Res<()> {
    ops::init(&path)
}

/// Đóng tab, repo vẫn còn trong danh sách.
#[tauri::command(async)]
fn close_repo(app: AppHandle, path: String) -> Res<()> {
    repos::update(&repos_file(&app)?, |list| list.close(&path)).map(drop)
}

/// Repo trong danh sách và không còn gì phải hỏi. Mọi lệnh đụng tới repo phải nhận kiểu này thay cho PathBuf,
/// nhờ đó lệnh nào cũng xem lại cài đặt của repo ngay trước khi chạy. Chưa ổn thì giao diện nhận lỗi UNTRUSTED.
struct Trusted(PathBuf);

impl<'de> CommandArg<'de, tauri::Wry> for Trusted {
    fn from_command(command: CommandItem<'de, tauri::Wry>) -> Result<Self, InvokeError> {
        let app = command.message.webview_ref().app_handle().clone();
        let repo = PathBuf::from_command(command)?;
        app.state::<App>().gate.check(&repos_file(&app)?, &repo)?;
        Ok(Trusted(repo))
    }
}

impl Deref for Trusted {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

#[tauri::command(async)]
fn risks(app: AppHandle, repo: PathBuf) -> Res<Vec<String>> {
    trust::risks(&repo, &repos::load(&repos_file(&app)?)?.trusted)
}

#[tauri::command(async)]
fn trust_repo(app: AppHandle, repo: PathBuf, shown: Vec<String>) -> Res<()> {
    trust::trust(&repos_file(&app)?, &repo, &shown)
}

#[tauri::command(async)]
fn remove_repo(app: AppHandle, path: String) -> Res<Repos> {
    repos::update(&repos_file(&app)?, |list| list.remove(&path))
}

// ---- đọc

#[tauri::command(async)]
fn status(repo: Trusted) -> Res<Status> {
    read::status(&repo)
}

#[tauri::command(async)]
fn log(repo: Trusted, count: usize, view: LogView) -> Res<Vec<Commit>> {
    read::log(&repo, count, view)
}

#[tauri::command(async)]
fn search(repo: Trusted, view: LogView, text: String, count: usize) -> Res<Vec<Commit>> {
    read::search(&repo, view, &text, count)
}

#[tauri::command(async)]
fn replaced(repo: Trusted) -> Res<(String, Vec<Commit>)> {
    ops::replaced(&repo)
}

#[tauri::command(async)]
fn identity(repo: Trusted) -> Res<String> {
    Ok(read::identity(&repo))
}

#[tauri::command(async)]
fn branches(repo: Trusted) -> Res<Vec<Branch>> {
    read::branches(&repo)
}

#[tauri::command(async)]
fn tags(repo: Trusted) -> Res<Vec<Tag>> {
    read::tags(&repo)
}

#[tauri::command(async)]
fn only_on(repo: Trusted, name: String, remote: bool) -> Res<usize> {
    read::only_on(&repo, &name, remote)
}

#[tauri::command(async)]
fn stashes(repo: Trusted) -> Res<Vec<Stash>> {
    read::stashes(&repo)
}

#[tauri::command(async)]
fn commit_files(repo: Trusted, id: String) -> Res<Vec<CommitFile>> {
    read::commit_files(&repo, &id)
}

#[tauri::command(async)]
fn stash_files(repo: Trusted, id: String) -> Res<Vec<CommitFile>> {
    read::stash_files(&repo, &id)
}

#[tauri::command(async)]
fn diff_file(repo: Trusted, file: FileChange, staged: bool) -> Res<DiffText> {
    read::diff_file(&repo, &file, staged)
}

#[tauri::command(async)]
fn diff_commit(repo: Trusted, file: CommitFile) -> Res<DiffText> {
    read::diff_commit(&repo, &file)
}

#[tauri::command(async)]
fn last_commit(repo: Trusted) -> Res<LastCommit> {
    read::last_commit(&repo)
}

// ---- thao tác trên máy

#[tauri::command(async)]
fn stage(app: State<App>, repo: Trusted, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::stage(&repo, &paths))
}

#[tauri::command(async)]
fn unstage(app: State<App>, repo: Trusted, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::unstage(&repo, &paths))
}

#[tauri::command(async)]
fn discard(app: State<App>, repo: Trusted, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::discard(&repo, &paths))
}

#[tauri::command(async)]
fn hunk(app: State<App>, repo: Trusted, path: String, id: String, lines: Option<Vec<usize>>, op: HunkOp) -> Res<()> {
    app.write(|_| ops::hunk(&repo, &path, &id, lines.as_deref(), op))
}

#[tauri::command(async)]
fn commit(app: State<App>, repo: Trusted, message: String, amend: bool) -> Res<()> {
    app.write(|_| ops::commit(&repo, &message, amend))
}

#[tauri::command(async)]
fn create_branch(app: State<App>, repo: Trusted, name: String, start: String) -> Res<()> {
    app.write(|_| ops::create_branch(&repo, &name, &start))
}

#[tauri::command(async)]
fn checkout(app: State<App>, repo: Trusted, name: String, remote: bool) -> Res<()> {
    app.write(|_| ops::checkout(&repo, &name, remote))
}

#[tauri::command(async)]
fn merge(app: State<App>, repo: Trusted, branch: String) -> Res<()> {
    app.write(|_| ops::merge(&repo, &branch))
}

#[tauri::command(async)]
fn rebase(app: State<App>, repo: Trusted, onto: String) -> Res<()> {
    app.write(|_| ops::rebase(&repo, &onto))
}

#[tauri::command(async)]
fn rearrange(app: State<App>, repo: Trusted, todo: Vec<Todo>) -> Res<()> {
    app.write(|_| ops::rearrange(&repo, &todo))
}

#[tauri::command(async)]
fn cherry_pick(app: State<App>, repo: Trusted, id: String) -> Res<()> {
    app.write(|_| ops::cherry_pick(&repo, &id))
}

#[tauri::command(async)]
fn revert(app: State<App>, repo: Trusted, id: String) -> Res<()> {
    app.write(|_| ops::revert(&repo, &id))
}

#[tauri::command(async)]
fn resume(app: State<App>, repo: Trusted, step: Step) -> Res<()> {
    app.write(|_| ops::resume(&repo, step))
}

#[tauri::command(async)]
fn delete_branch(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|_| ops::delete_branch(&repo, &name))
}

#[tauri::command(async)]
fn create_tag(app: State<App>, repo: Trusted, name: String, id: String, message: String) -> Res<()> {
    app.write(|_| ops::create_tag(&repo, &name, &id, &message))
}

#[tauri::command(async)]
fn delete_tag(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|_| ops::delete_tag(&repo, &name))
}

#[tauri::command(async)]
fn reset(app: State<App>, repo: Trusted, id: String, mode: ResetMode) -> Res<()> {
    app.write(|_| ops::reset(&repo, &id, mode))
}

#[tauri::command(async)]
fn stash_push(app: State<App>, repo: Trusted, message: String, untracked: bool) -> Res<()> {
    app.write(|_| ops::stash_push(&repo, &message, untracked))
}

#[tauri::command(async)]
fn stash_op(app: State<App>, repo: Trusted, index: usize, id: String, op: StashOp) -> Res<()> {
    app.write(|_| ops::stash_op(&repo, index, &id, op))
}

/// Mở bằng trình soạn thảo, không dùng chương trình mặc định: với .js, .bat thì Windows sẽ chạy file.
#[tauri::command(async)]
fn edit_conflict(repo: Trusted, path: String) -> Res<()> {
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

fn explorer(folder: &Path) -> Command {
    let mut cmd = Command::new("explorer.exe");
    cmd.raw_arg(format!("\"{}\"", folder.display().to_string().replace('/', "\\")));
    cmd
}

#[tauri::command(async)]
fn open_folder(repo: Trusted) -> Res<()> {
    explorer(&repo).spawn().map(drop).map_err(|e| e.to_string())
}

/// `start` tìm chương trình trong thư mục đang đứng trước, nên PowerShell phải gọi bằng đường dẫn đầy đủ.
/// Windows Terminal hiểu `;` trong tham số là lệnh mới, nên đường dẫn repo chỉ đi qua thư mục đang đứng.
fn terminal(repo: &Path, wt: Option<PathBuf>) -> Command {
    let mut cmd = Command::new(wt.as_deref().unwrap_or(Path::new("cmd.exe")));
    cmd.current_dir(repo);
    if wt.is_some() {
        cmd.args(["-d", "."]);
    } else {
        let windows = std::env::var("SystemRoot").unwrap_or("C:\\Windows".into());
        let shell = format!("{windows}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
        cmd.args(["/C", "start", "", &shell, "-NoExit"]);
    }
    cmd
}

#[tauri::command(async)]
fn open_remote(repo: Trusted) -> Res<()> {
    Command::new("explorer.exe").arg(ops::web_page(&repo)?).spawn().map(drop).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn open_terminal(repo: Trusted) -> Res<()> {
    let wt = std::env::var_os("LOCALAPPDATA").map(|d| Path::new(&d).join("Microsoft/WindowsApps/wt.exe"));
    terminal(&repo, wt.filter(|p| p.exists())).spawn().map(drop).map_err(|e| e.to_string())
}

// ---- mạng và tài khoản

#[tauri::command(async)]
fn fetch(app: State<App>, repo: Trusted) -> Res<()> {
    app.write(|r| ops::fetch(&repo, r))
}

#[tauri::command(async)]
fn pull(app: State<App>, repo: Trusted) -> Res<()> {
    app.write(|r| ops::pull(&repo, r))
}

#[tauri::command(async)]
fn push(app: State<App>, repo: Trusted, force: bool) -> Res<()> {
    app.write(|r| ops::push(&repo, force, r))
}

#[tauri::command(async)]
fn push_tag(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|r| ops::push_tag(&repo, &name, r))
}

#[tauri::command(async)]
fn delete_remote_branch(app: State<App>, repo: Trusted, name: String) -> Res<()> {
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
fn account(app: AppHandle, repo: Trusted) -> Res<Account> {
    accounts::account(&repo, &added(&app)?)
}

#[tauri::command(async)]
fn missing_account(app: AppHandle, repo: Trusted) -> Res<Option<&'static str>> {
    accounts::missing(&repo, &added(&app)?)
}

#[tauri::command(async)]
fn any_signed_in(app: AppHandle) -> Res<bool> {
    accounts::any_signed_in(&added(&app)?)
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
fn login_gitlab(handle: AppHandle, app: State<App>) -> Res<()> {
    app.write(|r| accounts::login_gitlab(&repos_file(&handle)?, r))
}

#[tauri::command(async)]
fn set_account(app: State<App>, repo: Trusted, username: String) -> Res<()> {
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
            create_repo,
            close_repo,
            remove_repo,
            risks,
            trust_repo,
            status,
            log,
            search,
            replaced,
            identity,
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
            open_remote,
            open_terminal,
            fetch,
            pull,
            push,
            push_tag,
            delete_remote_branch,
            clone_repo,
            account,
            missing_account,
            any_signed_in,
            list_accounts,
            windows_accounts,
            add_account,
            remove_account,
            login,
            login_gitlab,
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

/// Gặp dấu / hoặc dấu phẩy ngoài ngoặc kép thì Explorer mở thư mục Documents chứ không báo lỗi.
#[test]
fn explorer_gets_a_quoted_windows_path() {
    let cmd = explorer(Path::new("C:/dự án/a,b"));
    assert_eq!(cmd.get_args().collect::<Vec<_>>(), ["\"C:\\dự án\\a,b\""]);
}

/// Repo có thể chứa một powershell.exe giả, và tên thư mục có dấu `;` thì Windows Terminal hiểu là lệnh mới.
#[test]
fn terminal_never_runs_anything_from_the_repo() {
    let repo = Path::new("C:/tải về/a;calc");
    for wt in [None, Some("C:/wt.exe".into())] {
        let cmd = terminal(repo, wt);
        let args: Vec<_> = cmd.get_args().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(cmd.get_current_dir(), Some(repo));
        assert!(!args.iter().any(|a| a.contains(';')), "{args:?}");
        let programs: Vec<_> = args.iter().filter(|a| a.ends_with(".exe")).collect();
        assert!(programs.iter().all(|a| Path::new(a).is_absolute() && Path::new(a).exists()), "{args:?}");
    }
}
