pub mod accounts;
pub mod emails;
pub mod flow;
pub mod git;
pub mod lfs;
pub mod ops;
pub mod patch;
pub mod patches;
pub mod read;
pub mod repos;
pub mod submodules;
pub mod trust;
pub mod update;
pub mod watch;

use accounts::{Account, Added};
use flow::{Finish, Flow};
use git::Running;
use lfs::Content;
use ops::{Fetch, HunkOp, Ignore, Pull, ResetMode, Send, Side, StashOp, Step, Todo};
use patches::{Apply, Mode, Source};
use read::{Blame, Branch, Commit, CommitFile, DiffText, FileChange, LastCommit, LogView, Remote, Stash, Status, Tag};
use repos::Repos;
use std::{
    ops::Deref,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    ptr::null_mut,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use submodules::Submodule;
use tauri::{
    AppHandle, Manager, State,
    ipc::{Channel, CommandArg, CommandItem, InvokeError, Response},
    window::Color,
};

type Res<T> = Result<T, String>;

/// Nền tối của giao diện, là `--background` trong app/src/index.css.
const DARK: Color = Color(18, 22, 31, 255);

#[derive(Default)]
struct App {
    running: Running,
    busy: Mutex<()>,
    /// `busy` đang bị giữ. Thử khóa để biết thì có lúc làm hỏng thao tác vừa tới.
    writing: AtomicBool,
    gate: trust::Gate,
    watched: Mutex<Option<(PathBuf, watch::Watch)>>,
}

impl App {
    /// Mỗi lúc chỉ một thao tác ghi.
    fn write<T>(&self, f: impl FnOnce(&Running) -> Res<T>) -> Res<T> {
        let _guard = self.busy.try_lock().map_err(|_| "BUSY")?;
        self.writing.store(true, Ordering::SeqCst);
        let result = f(&self.running);
        self.writing.store(false, Ordering::SeqCst);
        result
    }

    /// Thao tác làm repo sang commit khác: submodule nào đang khớp thì đi theo.
    fn moves(&self, repo: &Trusted, f: &dyn Fn(&Running) -> Res<()>) -> Res<()> {
        self.write(|r| submodules::follow(repo, r, &|| self.again(repo), &|| f(r)))
    }

    fn again(&self, repo: &Trusted) -> Res<()> {
        self.gate.check(&repo.1, repo)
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
/// Phần sau là repos.json, để còn xem lại giữa chừng.
struct Trusted(PathBuf, PathBuf);

impl<'de> CommandArg<'de, tauri::Wry> for Trusted {
    fn from_command(command: CommandItem<'de, tauri::Wry>) -> Result<Self, InvokeError> {
        let app = command.message.webview_ref().app_handle().clone();
        let repo = PathBuf::from_command(command)?;
        let file = repos_file(&app)?;
        app.state::<App>().gate.check(&file, &repo)?;
        Ok(Trusted(repo, file))
    }
}

impl Deref for Trusted {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

/// Commit phải mang nickname của tài khoản GitHub. Chưa có thì giao diện nhận lỗi NO_ACCOUNT hoặc NO_NICKNAME, hỏi xong rồi
/// chạy lại lệnh.
fn sign(repo: &Trusted) -> Res<()> {
    accounts::ensure_nickname(repo, &repos::load(&repo.1)?)
}

/// Commit và thẻ còn mang email thật thì không gửi: giao diện nhận lỗi EXPOSED, hỏi xong rồi chạy lại lệnh.
fn check_emails(repo: &Trusted, remote: &str, revs: Vec<String>, r: &Running) -> Res<()> {
    emails::check(repo, &repos::load(&repo.1)?, remote, revs, r)
}

/// Lệnh tạo commit hoặc đưa commit lên thì nhận kiểu này thay cho Trusted.
struct Signed(Trusted);

impl<'de> CommandArg<'de, tauri::Wry> for Signed {
    fn from_command(command: CommandItem<'de, tauri::Wry>) -> Result<Self, InvokeError> {
        let repo = Trusted::from_command(command)?;
        sign(&repo)?;
        Ok(Signed(repo))
    }
}

impl Deref for Signed {
    type Target = Trusted;
    fn deref(&self) -> &Trusted {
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

/// Xóa cả thư mục trên máy.
#[tauri::command(async)]
fn delete_repo(handle: AppHandle, app: State<App>, path: String) -> Res<Repos> {
    app.write(|_| {
        // Còn theo dõi thì Windows coi thư mục là đang được dùng.
        app.watched.lock().unwrap().take_if(|(watched, _)| watched.starts_with(&path));
        let owner = handle.get_webview_window("main").and_then(|w| w.hwnd().ok()).map_or(null_mut(), |w| w.0);
        repos::delete(&repos_file(&handle)?, &path, owner)
    })
}

/// Mỗi khi kho đổi thì gửi qua `changed` như ở `watch::watch`. Mỗi lúc chỉ theo dõi một kho.
#[tauri::command(async)]
fn watch(app: AppHandle, repo: Trusted, changed: Channel<(u64, bool)>) -> Res<()> {
    let (repo, here, handle) = (repo.0.clone(), repo.0, app.clone());
    let trusted = move || repos_file(&handle).is_ok_and(|list| handle.state::<App>().gate.check(&list, &here).is_ok());
    let handle = app.clone();
    let writing = move || handle.state::<App>().writing.load(Ordering::SeqCst);
    let watch = watch::watch(&repo, writing, trusted, move |at, git| _ = changed.send((at, git)))?;
    *app.state::<App>().watched.lock().unwrap() = Some((repo, watch));
    Ok(())
}

#[tauri::command(async)]
fn unwatch(app: State<App>, repo: PathBuf) {
    app.watched.lock().unwrap().take_if(|(watched, _)| *watched == repo);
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

/// Những gì đọc từ cài đặt của repo, lấy một lượt để chỉ hỏi Git một lần.
#[derive(serde::Serialize)]
struct Settings {
    branches: Vec<Branch>,
    flow: Option<Flow>,
    account: Account,
    identity: String,
}

#[tauri::command(async)]
fn settings(app: AppHandle, repo: Trusted) -> Res<Settings> {
    let (branches, config) = read::branches_and_config(&repo)?;
    let list = repos::load(&repos_file(&app)?)?;
    let identity = match accounts::signer(&config, &list) {
        Ok(Some(nickname)) => nickname.to_string(),
        _ => read::identity(&config),
    };
    Ok(Settings { branches, flow: flow::flow(&config), account: accounts::account(&config, &list.accounts), identity })
}

#[tauri::command(async)]
fn remotes(repo: Trusted) -> Res<Vec<Remote>> {
    read::remotes(&repo)
}

#[tauri::command(async)]
fn rebases(repo: Trusted, branch: String) -> Res<bool> {
    read::rebases(&repo, &branch)
}

#[tauri::command(async)]
fn orphans(repo: Trusted) -> Res<usize> {
    read::orphans(&repo)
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
fn submodules(repo: Trusted) -> Res<Vec<Submodule>> {
    submodules::list(&repo)
}

#[tauri::command(async)]
fn lfs_ready(repo: Trusted) -> Res<bool> {
    lfs::ready(&repo)
}

#[tauri::command(async)]
fn lfs_patterns(repo: Trusted) -> Res<Vec<String>> {
    lfs::patterns(&repo)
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
fn first_diff(repo: Trusted, id: String, path: Option<String>, order: String) -> Res<Option<(CommitFile, DiffText)>> {
    read::first_diff(&repo, &id, path.as_deref(), &order)
}

/// Trả về nguyên các byte của ảnh, rỗng khi không có bản đó.
#[tauri::command(async)]
fn image_file(repo: Trusted, file: FileChange, staged: bool, old: bool) -> Res<Response> {
    read::image_file(&repo, &file, staged, old).map(Response::new)
}

#[tauri::command(async)]
fn image_commit(repo: Trusted, file: CommitFile, old: bool) -> Res<Response> {
    read::image_commit(&repo, &file, old).map(Response::new)
}

#[tauri::command(async)]
fn blame(repo: Trusted, path: String, id: Option<String>) -> Res<Blame> {
    read::blame(&repo, &path, id.as_deref())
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
fn resolve(app: State<App>, repo: Trusted, paths: Vec<String>, side: Side) -> Res<()> {
    app.write(|_| ops::resolve(&repo, &paths, side))
}

#[tauri::command(async)]
fn ignore(app: State<App>, repo: Trusted, what: Ignore) -> Res<()> {
    app.write(|_| ops::ignore(&repo, &what))
}

#[tauri::command(async)]
fn stop_tracking(app: State<App>, repo: Trusted, paths: Vec<String>) -> Res<()> {
    app.write(|_| ops::stop_tracking(&repo, &paths))
}

#[tauri::command(async)]
fn hunk(app: State<App>, repo: Trusted, path: String, id: String, lines: Option<Vec<usize>>, op: HunkOp) -> Res<()> {
    app.write(|_| ops::hunk(&repo, &path, &id, lines.as_deref(), op))
}

#[tauri::command(async)]
fn create_patch(app: State<App>, repo: Trusted, file: PathBuf, source: Source, each: bool) -> Res<()> {
    app.write(|_| patches::create(&repo, &file, &source, each))
}

#[tauri::command(async)]
fn patch_has_commit(repo: Trusted, file: PathBuf) -> Res<bool> {
    patches::has_commit(&repo, &file)
}

#[tauri::command(async)]
fn apply_patch(app: State<App>, repo: Trusted, file: PathBuf, how: Apply) -> Res<()> {
    if how.mode == Mode::Commit {
        sign(&repo)?;
    }
    app.moves(&repo, &|_| patches::apply(&repo, &file, &how, &|| app.again(&repo)))
}

#[tauri::command(async)]
fn commit(app: State<App>, repo: Signed, message: String, amend: bool) -> Res<()> {
    app.write(|_| ops::commit(&repo, &message, amend))
}

#[tauri::command(async)]
fn create_branch(app: State<App>, repo: Trusted, name: String, start: String) -> Res<()> {
    app.moves(&repo, &|_| ops::create_branch(&repo, &name, &start))
}

#[tauri::command(async)]
fn checkout(app: State<App>, repo: Trusted, name: String, remote: bool) -> Res<()> {
    app.moves(&repo, &|_| ops::checkout(&repo, &name, remote))
}

#[tauri::command(async)]
fn checkout_commit(app: State<App>, repo: Trusted, id: String) -> Res<()> {
    app.moves(&repo, &|_| ops::checkout_commit(&repo, &id))
}

#[tauri::command(async)]
fn rename_branch(app: State<App>, repo: Trusted, name: String, to: String) -> Res<()> {
    app.write(|_| ops::rename_branch(&repo, &name, &to))
}

#[tauri::command(async)]
fn merge(app: State<App>, repo: Signed, branch: String) -> Res<()> {
    app.moves(&repo, &|_| ops::merge(&repo, &branch))
}

#[tauri::command(async)]
fn rebase(app: State<App>, repo: Signed, onto: String) -> Res<()> {
    app.moves(&repo, &|_| ops::rebase(&repo, &onto))
}

#[tauri::command(async)]
fn rearrange(app: State<App>, repo: Signed, todo: Vec<Todo>) -> Res<()> {
    app.moves(&repo, &|_| ops::rearrange(&repo, &todo))
}

#[tauri::command(async)]
fn cherry_pick(app: State<App>, repo: Signed, id: String) -> Res<()> {
    app.moves(&repo, &|_| ops::cherry_pick(&repo, &id))
}

#[tauri::command(async)]
fn revert(app: State<App>, repo: Signed, id: String) -> Res<()> {
    app.moves(&repo, &|_| ops::revert(&repo, &id))
}

#[tauri::command(async)]
fn resume(app: State<App>, repo: Trusted, step: Step) -> Res<()> {
    // Hủy thì không tạo commit nào.
    if !matches!(step, Step::Abort) {
        sign(&repo)?;
    }
    app.moves(&repo, &|_| ops::resume(&repo, step))
}

#[tauri::command(async)]
fn delete_branch(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|_| ops::delete_branch(&repo, &name))
}

#[tauri::command(async)]
fn create_tag(app: State<App>, repo: Signed, name: String, id: String, message: String) -> Res<()> {
    app.write(|_| ops::create_tag(&repo, &name, &id, &message))
}

#[tauri::command(async)]
fn delete_tag(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|_| ops::delete_tag(&repo, &name))
}

#[tauri::command(async)]
fn reset(app: State<App>, repo: Trusted, id: String, mode: ResetMode) -> Res<()> {
    match mode {
        ResetMode::Hard => app.moves(&repo, &|_| ops::reset(&repo, &id, mode)),
        // Phần đã làm vẫn giữ, kể cả commit khác của submodule.
        _ => app.write(|_| ops::reset(&repo, &id, mode)),
    }
}

#[tauri::command(async)]
fn stash_push(app: State<App>, repo: Trusted, message: String, untracked: bool) -> Res<()> {
    app.write(|_| ops::stash_push(&repo, &message, untracked))
}

#[tauri::command(async)]
fn stash_op(app: State<App>, repo: Trusted, index: usize, id: String, op: StashOp) -> Res<()> {
    app.write(|_| ops::stash_op(&repo, index, &id, op))
}

#[tauri::command(async)]
fn init_flow(app: State<App>, repo: Trusted, flow: Flow) -> Res<()> {
    app.moves(&repo, &|_| flow::init(&repo, &flow, &|| app.again(&repo)))
}

#[tauri::command(async)]
fn finish_flow(app: State<App>, repo: Signed, how: Finish) -> Res<()> {
    app.moves(&repo, &|_| flow::finish(&repo, &how, &|| app.again(&repo)))
}

#[tauri::command(async)]
fn lfs_init(app: State<App>, repo: Trusted) -> Res<()> {
    app.write(|_| lfs::init(&repo))
}

#[tauri::command(async)]
fn lfs_track(app: State<App>, repo: Trusted, patterns: Vec<String>) -> Res<()> {
    app.write(|_| lfs::track(&repo, &patterns))
}

#[tauri::command(async)]
fn lfs_untrack(app: State<App>, repo: Trusted, pattern: String) -> Res<()> {
    app.write(|_| lfs::untrack(&repo, &pattern))
}

/// Mở bằng trình soạn thảo, không dùng chương trình mặc định: với .js, .bat thì Windows sẽ chạy file.
#[tauri::command(async)]
fn open_file(repo: Trusted, path: String) -> Res<()> {
    let file = ops::file(&repo, &path)?;
    let code = ["LOCALAPPDATA", "ProgramFiles"].iter().filter_map(std::env::var_os).map(|dir| {
        let dir = Path::new(&dir);
        [dir.join("Programs/Microsoft VS Code/Code.exe"), dir.join("Microsoft VS Code/Code.exe")]
    });
    let editor = code.flatten().find(|p| p.exists()).unwrap_or("notepad.exe".into());
    Command::new(editor).arg(file).spawn().map(drop).map_err(|e| e.to_string())
}

/// `option` là "/select," để mở thư mục chứa `path` và chọn sẵn nó.
fn explorer(option: &str, path: &Path) -> Command {
    let mut cmd = Command::new("explorer.exe");
    cmd.raw_arg(format!("{option}\"{}\"", path.display().to_string().replace('/', "\\")));
    cmd
}

#[tauri::command(async)]
fn open_folder(repo: Trusted) -> Res<()> {
    explorer("", &repo).spawn().map(drop).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn show_file(repo: Trusted, path: String) -> Res<()> {
    explorer("/select,", &ops::file(&repo, &path)?).spawn().map(drop).map_err(|e| e.to_string())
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
fn fetch(app: State<App>, repo: Trusted, how: Fetch) -> Res<()> {
    app.write(|r| ops::fetch(&repo, &how, r))
}

#[tauri::command(async)]
fn pull(app: State<App>, repo: Signed, how: Pull) -> Res<()> {
    app.moves(&repo, &|r| ops::pull(&repo, &how, r))
}

#[tauri::command(async)]
fn push(app: State<App>, repo: Signed, force: bool) -> Res<()> {
    app.write(|r| {
        check_emails(&repo, "", vec!["HEAD".into()], r)?;
        ops::push(&repo, force, r)
    })
}

#[tauri::command(async)]
fn push_to(app: State<App>, repo: Signed, remote: String, branches: Vec<Send>, tags: bool) -> Res<()> {
    app.write(|r| {
        let mut revs: Vec<_> = branches.iter().map(|b| format!("refs/heads/{}", b.local)).collect();
        revs.extend(if tags { emails::tags(&repo)? } else { vec![] });
        check_emails(&repo, &remote, revs, r)?;
        ops::push_to(&repo, &remote, &branches, tags, r)
    })
}

/// Trả lời cho lỗi EXPOSED: `hide` là của người dùng nên phải đổi, `keep` là của người khác.
#[tauri::command(async)]
fn hide_emails(app: State<App>, repo: Signed, refs: Vec<String>, hide: Vec<String>, keep: Vec<String>) -> Res<()> {
    let list = repos::update(&repo.1, |list| list.others.extend(keep))?;
    if hide.is_empty() { Ok(()) } else { app.write(|r| emails::hide(&repo, &list, &refs, &hide, r)) }
}

#[tauri::command(async)]
fn add_remote(app: State<App>, repo: Trusted, name: String, url: String) -> Res<()> {
    app.write(|_| ops::add_remote(&repo, &name, &url))
}

#[tauri::command(async)]
fn edit_remote(app: State<App>, repo: Trusted, name: String, new: String, url: Option<String>) -> Res<()> {
    app.write(|_| ops::edit_remote(&repo, &name, &new, url.as_deref()))
}

#[tauri::command(async)]
fn delete_remote(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|_| ops::delete_remote(&repo, &name))
}

#[tauri::command(async)]
fn push_tag(app: State<App>, repo: Signed, name: String) -> Res<()> {
    app.write(|r| {
        check_emails(&repo, &ops::default_remote(&repo)?, vec![format!("refs/tags/{name}")], r)?;
        ops::push_tag(&repo, &name, r)
    })
}

#[tauri::command(async)]
fn delete_remote_branch(app: State<App>, repo: Trusted, name: String) -> Res<()> {
    app.write(|r| ops::delete_remote_branch(&repo, &name, r))
}

#[tauri::command(async)]
fn clone_repo(handle: AppHandle, app: State<App>, url: String, dest: PathBuf, account: Option<String>) -> Res<()> {
    app.write(|r| {
        ops::clone(&url, &dest, account.as_deref(), r)?;
        account.map_or(Ok(()), |_| accounts::write_nickname(&dest, &repos::load(&repos_file(&handle)?)?))
    })
}

/// Không có `path` thì làm mọi submodule.
#[tauri::command(async)]
fn update_submodule(app: State<App>, repo: Trusted, path: Option<String>) -> Res<()> {
    app.write(|r| submodules::update(&repo, path.as_deref(), r, &|| app.again(&repo)))
}

#[tauri::command(async)]
fn add_submodule(app: State<App>, repo: Trusted, url: String, path: String, branch: String, inside: bool) -> Res<()> {
    app.write(|r| submodules::add(&repo, &url, &path, &branch, inside, r, &|| app.again(&repo)))
}

#[tauri::command(async)]
fn set_submodule_url(app: State<App>, repo: Trusted, path: String, url: String) -> Res<()> {
    app.write(|_| submodules::set_url(&repo, &path, &url))
}

#[tauri::command(async)]
fn remove_submodule(app: State<App>, repo: Trusted, path: String) -> Res<()> {
    app.write(|_| submodules::remove(&repo, &path))
}

#[tauri::command(async)]
fn lfs_content(app: State<App>, repo: Trusted, what: Content, remote: Option<String>) -> Res<()> {
    app.write(|r| lfs::content(&repo, what, remote.as_deref(), r))
}

fn added(app: &AppHandle) -> Res<Vec<String>> {
    Ok(repos::load(&repos_file(app)?)?.accounts)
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
    accounts::list(&repos::load(&repos_file(&app)?)?)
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

#[tauri::command]
async fn set_nickname(app: AppHandle, name: String, nickname: String) -> Res<()> {
    let nickname = accounts::nickname(&name, &nickname).await?;
    app.state::<App>().write(|_| accounts::set_nickname(&repos_file(&app)?, &name, nickname))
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
    app.write(|r| {
        accounts::set_account(&repo, &username, r)?;
        accounts::write_nickname(&repo, &repos::load(&repo.1)?)
    })
}

#[tauri::command(async)]
fn cancel(app: State<App>) {
    app.running.cancel();
}

// ---- bản mới của app

#[tauri::command]
async fn new_version(app: AppHandle) -> Res<Option<String>> {
    Ok(update::check(&app.package_info().version).await?.map(|v| v.to_string()))
}

#[tauri::command]
async fn update_app(app: AppHandle) -> Res<()> {
    let Some(version) = update::check(&app.package_info().version).await? else { return Ok(()) };
    let setup = update::download(&version).await?;
    // Giữ khóa ghi để không tắt app giữa một lệnh Git.
    app.state::<App>().write(|_| update::install(&setup))
}

pub fn run() {
    // Lệnh nào cũng chiếm một luồng trong lúc chờ Git. Mặc định mỗi nhân một luồng, nên máy ít nhân thì các lệnh của một lần làm
    // mới phải xếp hàng, và lệnh tới sau phải xem lại kho thêm lần nữa.
    let threads = tokio::runtime::Builder::new_multi_thread().worker_threads(16).enable_all().build();
    let threads = threads.expect("could not start the worker threads");
    tauri::async_runtime::set(threads.handle().clone());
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
            delete_repo,
            risks,
            trust_repo,
            watch,
            unwatch,
            status,
            log,
            search,
            replaced,
            settings,
            remotes,
            rebases,
            orphans,
            tags,
            only_on,
            stashes,
            submodules,
            lfs_ready,
            lfs_patterns,
            stash_files,
            commit_files,
            diff_file,
            diff_commit,
            first_diff,
            image_file,
            image_commit,
            blame,
            last_commit,
            stage,
            unstage,
            discard,
            resolve,
            ignore,
            stop_tracking,
            hunk,
            create_patch,
            patch_has_commit,
            apply_patch,
            commit,
            create_branch,
            checkout,
            checkout_commit,
            rename_branch,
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
            init_flow,
            finish_flow,
            lfs_init,
            lfs_track,
            lfs_untrack,
            open_file,
            show_file,
            open_folder,
            open_remote,
            open_terminal,
            fetch,
            pull,
            push,
            push_to,
            add_remote,
            edit_remote,
            delete_remote,
            push_tag,
            hide_emails,
            delete_remote_branch,
            clone_repo,
            update_submodule,
            add_submodule,
            set_submodule_url,
            remove_submodule,
            lfs_content,
            missing_account,
            any_signed_in,
            list_accounts,
            windows_accounts,
            add_account,
            remove_account,
            set_nickname,
            login,
            login_gitlab,
            set_account,
            cancel,
            new_version,
            update_app
        ])
        .run(tauri::generate_context!())
        .expect("could not open the window");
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
    let args = |option| explorer(option, Path::new("C:/dự án/a,b")).get_args().map(|a| a.to_os_string()).collect::<Vec<_>>();
    assert_eq!(args(""), ["\"C:\\dự án\\a,b\""]);
    assert_eq!(args("/select,"), ["/select,\"C:\\dự án\\a,b\""]);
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
