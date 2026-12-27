//! Các thao tác làm thay đổi repo.

use crate::{
    accounts::{self, no_prompt},
    git::{CANCELLED, Cmd, Running, git, git_global},
    patch, read,
    trust::{away, pending, stray, tree},
};
use serde::Deserialize;
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    thread,
    time::Duration,
};

type Done = Result<(), String>;

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ResetMode {
    Soft,
    Mixed,
    Hard,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum StashOp {
    Apply,
    Pop,
    Drop,
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum HunkOp {
    Stage,
    Unstage,
    Discard,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Continue,
    Skip,
    Abort,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum TodoAction {
    Pick,
    Fixup,
    Drop,
}

/// Bên nào của xung đột. Khi rebase thì Mine là nhánh đích, còn Theirs là commit đang được đặt lại.
#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Mine,
    Theirs,
}

/// Bỏ qua đúng những đường dẫn này (thư mục thì có dấu / ở cuối), mọi file có đuôi này, hoặc một mẫu người dùng tự gõ.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase", tag = "by", content = "what")]
pub enum Ignore {
    Paths(Vec<String>),
    Extensions(Vec<String>),
    Pattern(String),
}

/// Các lựa chọn của hộp Fetch. `remote` rỗng là mọi remote.
#[derive(Deserialize, Default)]
pub struct Fetch {
    pub remote: Option<String>,
    pub prune: bool,
    pub tags: bool,
    /// Thẻ trên máy khác với trên remote thì lấy theo remote.
    pub force: bool,
}

/// Các lựa chọn của hộp Pull.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pull {
    pub remote: String,
    pub branch: String,
    pub rebase: bool,
    /// Gộp xong thì ghi commit luôn.
    pub commit: bool,
    /// Chép tiêu đề các commit được gộp vào nội dung commit gộp.
    pub log: bool,
    /// Luôn tạo commit gộp.
    pub no_ff: bool,
}

/// Một nhánh đã chọn trong hộp Push. `track`: gắn nó với nhánh vừa gửi tới.
#[derive(Deserialize)]
pub struct Send {
    pub local: String,
    pub to: String,
    pub track: bool,
}

/// Một dòng của danh sách rebase. Có `message` thì làm xong dòng này sẽ đặt lại nội dung commit.
#[derive(Deserialize)]
pub struct Todo {
    pub id: String,
    pub action: TodoAction,
    pub message: Option<String>,
}

/// Tên nhánh/URL bắt đầu bằng '-' sẽ bị Git hiểu thành tùy chọn.
pub fn check_name(name: &str) -> Done {
    if name.is_empty() || name.starts_with('-') { Err(format!("BAD_NAME\t{name}")) } else { Ok(()) }
}

/// Xem trước cây của những commit sắp được đưa xuống đĩa.
fn check(repo: &Path, trees: &[Vec<u8>]) -> Done {
    let (list, _) = away(|| git(repo).read_only().no_graph(), trees)?;
    list.first().map_or(Ok(()), |what| Err(format!("FAR_PATH\t{what}")))
}

pub fn check_trees(repo: &Path, revs: impl IntoIterator<Item = impl AsRef<[u8]>>) -> Done {
    check(repo, &revs.into_iter().map(tree).collect::<Vec<_>>())
}

/// Các commit của nhánh đang đứng mà `base` chưa có, tức là những commit sẽ được đặt lại khi rebase.
fn ahead(repo: &Path, base: &str) -> Result<Vec<String>, String> {
    // Nhánh chưa có commit nào thì Git báo lỗi, và cũng không có gì để đặt lại.
    let out = git(repo).read_only().no_graph().args(["rev-list", &format!("{base}..HEAD"), "--"]).run()?;
    Ok(String::from_utf8_lossy(&out.stdout).lines().map(String::from).collect())
}

/// Tag trùng tên được Git ưu tiên hơn nhánh, khi đó phải gọi nhánh bằng tên đầy đủ.
pub fn branch_ref(repo: &Path, name: &str) -> Result<String, String> {
    check_name(name)?;
    if !read::tags(repo)?.iter().any(|t| t.name == name) {
        return Ok(name.into());
    }
    let remote = read::branches(repo)?.iter().any(|b| b.remote && b.name == name);
    Ok(format!("refs/{}/{name}", if remote { "remotes" } else { "heads" }))
}

/// Đường dẫn đi qua stdin: không giới hạn độ dài dòng lệnh, và `[id]`, `*` không bị hiểu thành mẫu.
fn with_paths(repo: &Path, args: &[&str], paths: &[String]) -> Done {
    if paths.is_empty() {
        return Ok(());
    }
    git(repo)
        .args(["--literal-pathspecs"])
        .args(args)
        .args(["--pathspec-from-file=-", "--pathspec-file-nul"])
        .stdin(paths.join("\0").into_bytes())
        .ok()
        .map(drop)
}

pub fn stage(repo: &Path, paths: &[String]) -> Done {
    with_paths(repo, &["add", "-A"], paths)
}

/// Kèm tên cũ của những file đã đổi tên.
pub fn with_old_names(repo: &Path, paths: &[String]) -> Result<Vec<String>, String> {
    let files = read::status(repo)?.files;
    // Có khi hàng nghìn file, nên không dò từng cái trong danh sách.
    let asked: HashSet<_> = paths.iter().collect();
    let orig = files.into_iter().filter(|f| asked.contains(&f.path)).filter_map(|f| f.orig);
    Ok(paths.iter().cloned().chain(orig).collect())
}

pub fn unstage(repo: &Path, paths: &[String]) -> Done {
    let paths = with_old_names(repo, paths)?;
    // Hàng nghìn file thì `restore` nhanh hơn `reset` nhiều lần, nhưng nó đòi phải có commit và không gỡ được
    // file xung đột mà nhánh này đã xóa. Nó từ chối thì chưa đụng file nào.
    with_paths(repo, &["restore", "--staged"], &paths).or_else(|_| with_paths(repo, &["reset", "-q"], &paths))
}

/// Đường dẫn đi qua một thư mục nối (junction, symlink) nên file thật nằm ngoài kho.
pub fn linked(repo: &Path, path: &str) -> bool {
    let dirs = Path::new(path).ancestors().skip(1).take_while(|dir| !dir.as_os_str().is_empty());
    dirs.map(|dir| repo.join(dir)).any(|dir| dir.is_symlink())
}

/// Kiểm hết danh sách trước, có một file không bỏ được thì không đụng file nào.
pub fn discard(repo: &Path, paths: &[String]) -> Done {
    let files = read::status(repo)?.files;
    // Vừa bỏ theo dõi thì cùng đường dẫn có hai dòng: một đã stage là xóa, một chưa được theo dõi.
    let files: HashMap<_, _> = files.iter().filter(|f| f.worktree != ' ').map(|f| (&f.path, f)).collect();
    // Lấy lại một file mà nay là thư mục thì Git xóa cả thư mục đó, nên mọi thứ trong đó cũng phải được chọn.
    let asked: HashSet<_> = paths.iter().collect();
    let in_the_way = |path: &str| {
        let inside = format!("{path}/");
        repo.join(path).is_dir() && files.keys().any(|other| other.starts_with(&inside) && !asked.contains(other))
    };
    let mut tracked = Vec::new();
    let mut named = Vec::new();
    let mut untracked = Vec::new();
    for path in paths {
        match files.get(path) {
            Some(f) if f.nested => return Err(format!("NESTED\t{path}")),
            Some(_) if linked(repo, path) => return Err(format!("LINKED\t{path}")),
            Some(f) if f.untracked => untracked.push(repo.join(path)),
            Some(f) if f.conflict => return Err(format!("CANT_DISCARD\t{path}")),
            // `git add -N`: Git mới chỉ biết tên, lấy lại từ index thì được một file rỗng.
            Some(f) if ['A', 'R', 'C'].contains(&f.worktree) => {
                named.push(path.clone());
                untracked.push(repo.join(path));
                tracked.extend(f.orig.clone().filter(|_| f.worktree == 'R'));
            }
            Some(_) if in_the_way(path) => return Err(format!("IN_THE_WAY\t{path}")),
            Some(_) => tracked.push(path.clone()),
            None => return Err(format!("CANT_DISCARD\t{path}")),
        }
    }
    with_paths(repo, &["restore", "--worktree"], &tracked)?;
    with_paths(repo, &["rm", "-q", "--cached"], &named)?;
    for file in untracked {
        match fs::remove_file(&file) {
            // Có thể đã mất cùng thư mục chứa nó ở lệnh trên.
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(format!("{}: {e}", file.display())),
            _ => {}
        }
    }
    Ok(())
}

/// Lấy nguyên một bên cho các file đang xung đột, rồi stage. Bên đó không có file thì file bị xóa.
pub fn resolve(repo: &Path, paths: &[String], side: Side) -> Done {
    let files = read::status(repo)?.files;
    let files: HashMap<_, _> = files.iter().filter(|f| f.conflict).map(|f| (&f.path, f)).collect();
    let mut kept = Vec::new();
    let mut gone = Vec::new();
    for path in paths {
        let file = files.get(path).ok_or(format!("RESOLVED\t{path}"))?;
        if file.nested {
            return Err(format!("NESTED\t{path}"));
        }
        if linked(repo, path) {
            return Err(format!("LINKED\t{path}"));
        }
        let (own, other) = match side {
            Side::Mine => (file.index, file.worktree),
            Side::Theirs => (file.worktree, file.index),
        };
        // D: bên này đã xóa. Bên kia là A mà bên này không phải A: chỉ bên kia mới có file này.
        let list = if own == 'D' || (own, other) == ('U', 'A') { &mut gone } else { &mut kept };
        list.push(path.clone());
    }
    let side = match side {
        Side::Mine => "--ours",
        Side::Theirs => "--theirs",
    };
    with_paths(repo, &["checkout", "-q", side], &kept)?;
    with_paths(repo, &["rm", "-q", "-f"], &gone)?;
    stage(repo, &kept)
}

/// Thêm vào .gitignore ở gốc kho.
pub fn ignore(repo: &Path, what: &Ignore) -> Done {
    // Những ký tự này Git hiểu thành mẫu.
    let exact = |text: &str| ['\\', '*', '?', '['].iter().fold(text.to_string(), |t, c| t.replace(*c, &format!("\\{c}")));
    let lines: Vec<_> = match what {
        Ignore::Paths(paths) => paths.iter().map(|path| format!("/{}", exact(path))).collect(),
        Ignore::Extensions(all) => all.iter().map(|extension| format!("*.{}", exact(extension))).collect(),
        Ignore::Pattern(pattern) => vec![pattern.clone()],
    };
    let file = repo.join(".gitignore");
    // Git không đọc .gitignore là đường nối, còn ghi vào đó là ghi vào một file ở chỗ khác.
    if file.is_symlink() {
        return Err("LINKED\t.gitignore".into());
    }
    let add = || {
        let had = fs::read(&file).or_else(|e| if e.kind() == ErrorKind::NotFound { Ok(vec![]) } else { Err(e) })?;
        let end = if had.windows(2).any(|w| w == b"\r\n") { "\r\n" } else { "\n" };
        let gap = if had.is_empty() || had.ends_with(b"\n") { "" } else { end };
        let text: String = lines.iter().map(|line| format!("{line}{end}")).collect();
        fs::OpenOptions::new().create(true).append(true).open(&file)?.write_all(format!("{gap}{text}").as_bytes())
    };
    add().map_err(|e: std::io::Error| format!(".gitignore: {e}"))
}

/// File vẫn nằm trên đĩa. Phần đã stage mà chưa có ở đâu khác thì Git từ chối.
pub fn stop_tracking(repo: &Path, paths: &[String]) -> Done {
    with_paths(repo, &["rm", "-q", "--cached"], paths)
}

/// Đường dẫn để đưa cho chương trình khác mở: phải nằm trong kho và còn trên đĩa.
pub fn file(repo: &Path, path: &str) -> Result<PathBuf, String> {
    let file = repo.join(path);
    // Xem tên trước, vì chỉ cần hỏi tới một đường dẫn mạng là Windows gửi thông tin đăng nhập cho máy đó.
    if stray(path) {
        return Err(format!("GONE\t{path}"));
    }
    if linked(repo, path) || file.is_symlink() {
        return Err(format!("LINKED\t{path}"));
    }
    if file.exists() { Ok(file) } else { Err(format!("GONE\t{path}")) }
}

/// Tính lại diff rồi tìm đúng đoạn người dùng đã thấy; file đã đổi thì dấu vân tay không khớp nữa.
/// `lines`: chỉ làm với các dòng này của đoạn.
pub fn hunk(repo: &Path, path: &str, id: &str, lines: Option<&[usize]>, op: HunkOp) -> Done {
    let diff = read::tracked_diff(repo, path, op == HunkOp::Unstage).run()?.stdout;
    let parts = patch::split(&diff);
    let hunk = parts.hunks.iter().find(|h| patch::id(h) == id);
    let reverse = op != HunkOp::Stage;
    let one = hunk.and_then(|h| parts.only(h, lines, reverse)).ok_or(format!("CHANGED\t{path}"))?;
    let mut args = vec!["apply", "--whitespace=nowarn"];
    if op != HunkOp::Discard {
        args.push("--cached");
    }
    if reverse {
        args.push("--reverse");
    }
    git(repo).args(args).args(["-"]).stdin(one).ok().map(drop)
}

pub fn commit(repo: &Path, message: &str, amend: bool) -> Done {
    // whitespace: giữ dòng bắt đầu bằng '#' (ví dụ "#12 sửa lỗi").
    let cmd = git(repo).args(["commit", "--cleanup=whitespace", "-F", "-"]).args(amend.then_some("--amend"));
    cmd.stdin(message.as_bytes().to_vec()).ok().map(drop)
}

/// Không có -q thì chuyển xong Git chạy `git status` trong từng submodule của nhánh mới, trước khi kịp xem cài đặt của chúng.
fn switch<'a>(repo: &Path, to: &str) -> Result<Cmd<'a>, String> {
    check_trees(repo, [to])?;
    // Git ghi từng tệp một, hai nhánh khác nhau hàng nghìn tệp thì mất nhiều giây, nên cho ghi nhiều tệp cùng lúc.
    Ok(git(repo).no_graph().args(["-c", "checkout.workers=8", "switch", "-q"]))
}

pub fn create_branch(repo: &Path, name: &str, start: &str) -> Done {
    check_name(name)?;
    read::check_id(start)?;
    switch(repo, start)?.args(["--no-track", "-c", name, start]).ok().map(drop)
}

pub fn checkout(repo: &Path, name: &str, remote: bool) -> Done {
    check_name(name)?;
    if !remote {
        return switch(repo, &format!("refs/heads/{name}"))?.args([name]).ok().map(drop);
    }
    let local = name.split_once('/').map_or(name, |(_, branch)| branch);
    let exists = read::branches(repo)?.iter().any(|b| !b.remote && b.name == local);
    if exists {
        return checkout(repo, local, false);
    }
    switch(repo, &format!("refs/remotes/{name}"))?.args(["--track", name]).ok().map(drop)
}

/// Đứng thẳng ở một commit, không ở nhánh nào.
pub fn checkout_commit(repo: &Path, id: &str) -> Done {
    read::check_id(id)?;
    switch(repo, id)?.args(["--detach", id]).ok().map(drop)
}

pub fn rename_branch(repo: &Path, name: &str, to: &str) -> Done {
    check_name(name)?;
    check_name(to)?;
    git(repo).args(["branch", "-m", name, to]).ok().map(drop)
}

pub fn merge(repo: &Path, branch: &str) -> Done {
    let from = branch_ref(repo, branch)?;
    check_trees(repo, [&from])?;
    git(repo).no_graph().args(["merge", "--no-edit", &from]).ok().map(drop)
}

pub fn rebase(repo: &Path, onto: &str) -> Done {
    let onto = branch_ref(repo, onto)?;
    check_trees(repo, ahead(repo, &onto)?.iter().chain([&onto]))?;
    git(repo).no_graph().args(["rebase", &onto]).ok().map(drop)
}

/// Lệnh app chèn vào danh sách rebase để đặt lại nội dung của commit thứ `i` trong danh sách.
fn rename(i: impl std::fmt::Display) -> String {
    let file = format!("$(git rev-parse --git-path rebase-merge/message-{i})");
    format!("git commit -q --amend --no-verify --allow-empty --cleanup=whitespace -F \"{file}\"")
}

/// Đúng là lệnh app tự chèn, nên không phải thứ đáng hỏi khi repo đang rebase dở (trust.rs).
pub fn renames(command: &str) -> bool {
    let i: String = command.chars().filter(char::is_ascii_digit).collect();
    command == rename(i)
}

/// Rebase interactive các commit mới nhất của nhánh đang đứng. `todo` xếp từ cũ tới mới và phải đủ mặt các commit đó.
pub fn rearrange(repo: &Path, todo: &[Todo]) -> Done {
    let max = format!("--max-count={}", todo.len());
    let out = git(repo).read_only().no_graph().args(["rev-list", "--first-parent", "--parents", &max, "HEAD"]).ok()?;
    let chain: Vec<Vec<&str>> = out.lines().map(|l| l.split(' ').collect()).collect();
    let same = chain.len() == todo.len() && chain.iter().all(|c| c.len() <= 2 && todo.iter().any(|t| t.id == c[0]));
    let Some(oldest) = chain.last().filter(|_| same) else { return Err("BRANCH_CHANGED".into()) };
    check_trees(repo, chain.iter().flatten())?;

    // Trình soạn thảo của Git chỉ là lệnh chép các file này vào thư mục rebase. Nhờ vậy dừng vì xung đột rồi
    // tiếp tục vẫn còn đủ nội dung mới, và Git tự dọn khi xong hoặc khi hủy.
    let dir = git(repo).read_only().args(["rev-parse", "--absolute-git-dir"]).ok()?;
    let dir = format!("{}/treemine", dir.trim_end());
    let write = || {
        // Repo tải về có thể để sẵn file ở đó, và Git sẽ chép cả chúng.
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir(&dir)?;
        let mut list = String::new();
        for (i, t) in todo.iter().enumerate() {
            let action = match t.action {
                TodoAction::Pick => "pick",
                TodoAction::Fixup => "fixup",
                TodoAction::Drop => "drop",
            };
            list += &format!("{action} {}\n", t.id);
            if let Some(message) = &t.message {
                fs::write(format!("{dir}/message-{i}"), message)?;
                list += &format!("exec {}\n", rename(i));
            }
        }
        fs::write(format!("{dir}/git-rebase-todo"), list)
    };
    let done = write().map_err(|e: std::io::Error| format!("{dir}: {e}")).and_then(|()| {
        let cmd = git(repo).no_graph().args(["rebase", "-i", oldest.get(1).unwrap_or(&"--root")]);
        cmd.env("STM_TODO", &dir).env("GIT_SEQUENCE_EDITOR", r#"f() { cp "$STM_TODO"/* "${1%/*}"; }; f"#).ok().map(drop)
    });
    let _ = fs::remove_dir_all(&dir);
    done
}

/// Commit merge thì tính theo cha thứ nhất, giống phần diff.
fn mainline(repo: &Path, id: &str) -> Result<&'static [&'static str], String> {
    read::check_id(id)?;
    let second = git(repo).read_only().args(["rev-parse", "-q", "--verify", &format!("{id}^2")]).run()?;
    Ok(if second.code == 0 { &["-m", "1"] } else { &[] })
}

pub fn cherry_pick(repo: &Path, id: &str) -> Done {
    let line = mainline(repo, id)?;
    check_trees(repo, [id])?;
    git(repo).no_graph().args(["cherry-pick"]).args(line).args([id]).ok().map(drop)
}

pub fn revert(repo: &Path, id: &str) -> Done {
    let line = mainline(repo, id)?;
    // Hoàn tác là đưa về như ở commit cha.
    check_trees(repo, [format!("{id}^")])?;
    git(repo).no_graph().args(["revert", "--no-edit"]).args(line).args([id]).ok().map(drop)
}

/// Tiếp tục, bỏ qua hoặc hủy thao tác đang dở. Tên trạng thái cũng là tên lệnh Git.
pub fn resume(repo: &Path, step: Step) -> Done {
    let state = read::status(repo)?.state.ok_or("NO_STATE")?;
    // Lúc xem kho mà thiếu những commit này thì tới đây Git mới đi lấy về.
    check(repo, &pending(&read::git_dir(repo)))?;
    let step = match step {
        Step::Continue => "--continue",
        Step::Skip => "--skip",
        Step::Abort => "--abort",
    };
    git(repo).no_graph().args([&state, step]).ok().map(drop)
}

/// Người dùng đã được báo số commit sẽ mất (`read::only_on`), nên xóa thẳng.
pub fn delete_branch(repo: &Path, name: &str) -> Done {
    check_name(name)?;
    git(repo).args(["branch", "-D", name]).ok().map(drop)
}

pub fn create_tag(repo: &Path, name: &str, id: &str, message: &str) -> Done {
    check_name(name)?;
    read::check_id(id)?;
    let note: &[&str] = if message.is_empty() { &[] } else { &["-a", "-m", message] };
    git(repo).args(["tag"]).args(note).args([name, id]).ok().map(drop)
}

pub fn delete_tag(repo: &Path, name: &str) -> Done {
    check_name(name)?;
    git(repo).args(["tag", "-d", name]).ok().map(drop)
}

pub fn reset(repo: &Path, id: &str, mode: ResetMode) -> Done {
    read::check_id(id)?;
    let mode = match mode {
        ResetMode::Soft => "--soft",
        ResetMode::Mixed => "--mixed",
        ResetMode::Hard => "--hard",
    };
    check_trees(repo, [id])?;
    git(repo).no_graph().args(["reset", "-q", mode, id]).ok().map(drop)
}

pub fn stash_push(repo: &Path, message: &str, untracked: bool) -> Done {
    let mut args = vec!["stash", "push"];
    if untracked {
        args.push("--include-untracked");
    }
    if !message.is_empty() {
        args.extend(["-m", message]);
    }
    git(repo).args(args).ok().map(drop)
}

/// Số thứ tự stash đổi khi terminal thêm/bớt stash, nên phải khớp cả mã.
pub fn stash_op(repo: &Path, index: usize, id: &str, op: StashOp) -> Done {
    if !read::stashes(repo)?.iter().any(|s| s.index == index && s.id == id) {
        return Err("STASH_CHANGED".into());
    }
    if !matches!(op, StashOp::Drop) {
        // Commit thứ ba giữ những file chưa theo dõi, có khi không có.
        check_trees(repo, [id, &format!("{id}^3")])?;
    }
    let op = match op {
        StashOp::Apply => "apply",
        StashOp::Pop => "pop",
        StashOp::Drop => "drop",
    };
    git(repo).no_graph().args(["stash", op, "-q", &format!("stash@{{{index}}}")]).ok().map(drop)
}

/// Địa chỉ người dùng gõ vào, trước khi Git ghi nó xuống .git/config.
pub fn check_url(url: &str) -> Done {
    check_name(url)?;
    if has_secret(url) { Err("URL_SECRET".into()) } else { Ok(()) }
}

pub fn add_remote(repo: &Path, name: &str, url: &str) -> Done {
    check_name(name)?;
    check_url(url)?;
    git(repo).args(["remote", "add", "--", name, url]).ok().map(drop)
}

/// `url` rỗng thì giữ địa chỉ cũ.
pub fn edit_remote(repo: &Path, name: &str, new: &str, url: Option<&str>) -> Done {
    check_name(new)?;
    url.map_or(Ok(()), check_url)?;
    if new != name {
        git(repo).args(["remote", "rename", "--", name, new]).ok()?;
    }
    url.map_or(Ok(()), |url| git(repo).args(["remote", "set-url", "--", new, url]).ok().map(drop))
}

pub fn delete_remote(repo: &Path, name: &str) -> Done {
    git(repo).args(["remote", "remove", "--", name]).ok().map(drop)
}

/// Tên lạ thì Git coi là địa chỉ, có thể là một thư mục trong kho. Nhánh lấy bằng `gh pr checkout` thì gắn thẳng với một địa chỉ.
pub fn known_remote(repo: &Path, name: &str) -> Done {
    check_name(name)?;
    let mut used = read::branches(repo)?.into_iter().flat_map(|b| [b.upstream, b.target]).flatten();
    let known = remotes(repo)?.iter().any(|r| r == name) || used.any(|(remote, _)| remote == name);
    if known { Ok(()) } else { Err(format!("UNKNOWN_REMOTE\t{name}")) }
}

/// Tên đầy đủ của một nhánh ở remote.
fn remote_ref(name: &str) -> String {
    if name.starts_with("refs/") { name.into() } else { format!("refs/heads/{name}") }
}

pub fn fetch(repo: &Path, how: &Fetch, r: &Running) -> Done {
    remotes(repo)?;
    let mut args = vec!["fetch", "--no-recurse-submodules"];
    args.extend(how.prune.then_some("--prune"));
    args.extend(how.tags.then_some("--tags"));
    args.extend(how.force.then_some("--force"));
    if let Some(remote) = &how.remote {
        known_remote(repo, remote)?;
        args.extend(["--", remote]);
    } else {
        args.push("--all");
    }
    no_prompt(repo).args(args).running(r).ok().map(drop)
}

pub fn pull(repo: &Path, how: &Pull, r: &Running) -> Done {
    known_remote(repo, &how.remote)?;
    check_name(&how.branch)?;
    let branch = read::status(repo)?.branch.ok_or("DETACHED")?;
    let branches = read::branches(repo)?;
    // Chưa có commit nào thì nhánh chưa có trong danh sách.
    let upstream = branches.iter().find(|b| b.current).and_then(|b| b.upstream.as_ref());
    let from = remote_ref(&how.branch);
    let mut args = vec!["fetch", "--no-recurse-submodules"];
    // Đúng nhánh đang theo dõi thì không ghi rõ, nhờ vậy Git lấy về luôn các nhánh khác của remote đó.
    if upstream.is_none_or(|(remote, name)| *remote != how.remote || *name != how.branch) {
        args.extend(["--", &how.remote, &from]);
    }
    no_prompt(repo).args(args).running(r).ok()?;

    // Từ đây làm lại đúng phần sau của git pull. Không gọi thẳng git pull được, vì phải xem commit vừa lấy về đã.
    let fetched = fs::read(read::git_dir(repo).join("FETCH_HEAD")).map_err(|e| e.to_string())?;
    let fetched = String::from_utf8_lossy(&fetched);
    // Nhánh không được chọn thì ở giữa hai dấu tab có chữ not-for-merge.
    let heads: Vec<_> = fetched.lines().filter_map(|line| Some(line.split_once("\t\t")?.0)).collect();
    if heads.is_empty() {
        return Err(format!("{from}: no such ref was fetched."));
    }
    let own = if how.rebase { ahead(repo, "FETCH_HEAD")? } else { vec![] };
    check_trees(repo, own.iter().map(String::as_str).chain(heads))?;

    let known = format!("{}/{}", how.remote, how.branch);
    let base = format!("refs/remotes/{known}");
    let mut args = Vec::new();
    if own.is_empty() {
        args.extend(["merge", "--no-edit"]);
        // Nhánh chưa có commit nào thì chỉ đi tới được, Git từ chối --no-ff.
        if how.rebase || !branches.iter().any(|b| b.current) {
            args.push("--ff-only");
        } else {
            args.extend((!how.commit).then_some("--no-commit"));
            args.extend(how.log.then_some("--log"));
            let ff = read::setting(repo, "pull.ff")?.map(|ff| if ff == "false" { "--no-ff" } else { "--ff" });
            args.extend(if how.no_ff { Some("--no-ff") } else { ff });
        }
    } else {
        args.extend(["rebase", "--onto", "FETCH_HEAD"]);
        args.extend(read::rebase_setting(repo, &branch)?.filter(|kind| kind.starts_with('m')).map(|_| "--rebase-merges"));
        // Nhờ nhật ký của nhánh remote trên máy mà Git biết commit nào remote đã bỏ đi, để không đặt lại nó.
        args.extend(branches.iter().any(|b| b.remote && b.name == known).then_some("--fork-point"));
    }
    args.extend(read::setting(repo, "pull.autoStash")?.map(|on| if on == "true" { "--autostash" } else { "--no-autostash" }));
    args.push(if args.contains(&"--fork-point") { &base } else { "FETCH_HEAD" });
    no_prompt(repo).no_graph().args(args).running(r).ok().map(drop)
}

/// Tên remote do .git/config đặt, mà `git fetch --all` cũng ghép thẳng vào dòng lệnh của nó.
fn remotes(repo: &Path) -> Result<Vec<String>, String> {
    let out = git(repo).read_only().args(["remote"]).ok()?;
    out.lines().map(|name| check_name(name).map(|()| name.to_string())).collect()
}

/// Remote để đẩy lên khi nhánh chưa gắn với remote nào.
pub fn default_remote(repo: &Path) -> Result<String, String> {
    let mut names = remotes(repo)?;
    let i = names.iter().position(|n| n == "origin").unwrap_or(0);
    if names.is_empty() { Err("NO_REMOTE".into()) } else { Ok(names.swap_remove(i)) }
}

/// Nơi nhánh này gửi lên: remote, ref ở đó, và đã gắn với nơi đó chưa. Chưa gắn thì là nhánh cùng tên ở remote mặc định.
fn destination(repo: &Path, branch: &str) -> Result<(String, String, bool), String> {
    match read::branches(repo)?.into_iter().find(|b| !b.remote && b.name == branch).and_then(|b| b.target) {
        Some((remote, to)) => Ok((remote, remote_ref(&to), true)),
        None => Ok((default_remote(repo)?, format!("refs/heads/{branch}"), false)),
    }
}

/// `git` tắt submodule.recurse, mà Git coi như tắt luôn push.recurseSubmodules, tức là mất lời nhắc submodule chưa được gửi
/// lên của người dùng. Nên gọi thẳng; repo tự bật hai cài đặt này thì đã bị hỏi (trust.rs).
fn push_from<'a>(repo: &Path) -> Cmd<'a> {
    git_global().args(accounts::NO_PROMPT).args(["-C"]).args([repo]).args(["push"])
}

pub fn push(repo: &Path, force: bool, r: &Running) -> Done {
    let branch = read::status(repo)?.branch.ok_or("DETACHED")?;
    let (remote, to, known) = destination(repo, &branch)?;
    let from = format!("refs/heads/{branch}");
    let mut args = Vec::new();
    if force {
        // Không đụng commit người khác vừa gửi lên mà máy này chưa từng lấy về.
        args.push("--force-with-lease");
        // Chặn cả commit đã lấy về nhưng chưa gộp. Hai bên khác tên thì Git không kiểm được, lúc đó chỉ dựa vào hộp hỏi lại.
        args.extend((to == from).then_some("--force-if-includes"));
    }
    args.extend((!known).then_some("-u"));
    // Ghi rõ cả hai đầu, không thì `push.default` của người dùng có thể gửi luôn những nhánh khác.
    push_from(repo).args(args).args(["--", &remote, &format!("{from}:{to}")]).running(r).ok().map(drop)
}

/// Gửi các nhánh đã chọn, và mọi thẻ nếu có `tags`.
pub fn push_to(repo: &Path, remote: &str, branches: &[Send], tags: bool, r: &Running) -> Done {
    known_remote(repo, remote)?;
    branches.iter().flat_map(|b| [&b.local, &b.to]).try_for_each(|name| check_name(name))?;
    // -u có tác dụng với cả lệnh, nên nhánh cần gắn và nhánh không cần phải gửi riêng.
    for track in [true, false] {
        let chosen = branches.iter().filter(|b| b.track == track);
        let refs: Vec<_> = chosen.map(|b| format!("refs/heads/{}:{}", b.local, remote_ref(&b.to))).collect();
        let tags = tags && !track;
        // Không ghi nhánh nào thì Git tự chọn theo cài đặt của người dùng.
        if !refs.is_empty() || tags {
            let options = track.then_some("-u").into_iter().chain(tags.then_some("--tags"));
            push_from(repo).args(options).args(["--", remote]).args(refs).running(r).ok()?;
        }
    }
    Ok(())
}

/// Nhánh trên remote mà gửi đè sẽ đụng tới, và những commit sẽ bị thay ở đó.
pub fn replaced(repo: &Path) -> Result<(String, Vec<read::Commit>), String> {
    let branch = read::status(repo)?.branch.ok_or("DETACHED")?;
    let (remote, to, _) = destination(repo, &branch)?;
    let name = format!("{remote}/{}", to.strip_prefix("refs/heads/").unwrap_or(&to));
    let lost = read::replaced(repo, &name)?;
    Ok((name, lost))
}

pub fn push_tag(repo: &Path, name: &str, r: &Running) -> Done {
    check_name(name)?;
    push_from(repo).args(["--", &default_remote(repo)?, &format!("refs/tags/{name}")]).running(r).ok().map(drop)
}

/// `name` có cả tên remote, ví dụ "origin/fix-ui".
pub fn delete_remote_branch(repo: &Path, name: &str, r: &Running) -> Done {
    let remotes = remotes(repo)?;
    let split = remotes.iter().filter_map(|remote| Some((remote, name.strip_prefix(remote.as_str())?.strip_prefix('/')?)));
    let (remote, branch) = split.max_by_key(|(remote, _)| remote.len()).ok_or(format!("UNKNOWN_REMOTE\t{name}"))?;
    match push_from(repo).args(["--delete", "--", remote, &format!("refs/heads/{branch}")]).running(r).ok() {
        // Người khác đã xóa trước: chỉ còn dọn bản ghi trên máy.
        Err(e) if e != CANCELLED && e.contains("remote ref does not exist") => {
            git(repo).args(["branch", "-dr", name]).ok().map(drop)
        }
        result => result.map(drop),
    }
}

/// Phần đầu của các loại token GitLab.
const GITLAB_TOKENS: [&str; 13] = [
    "glagent-", "glcbt-", "gldt-", "glffct-", "glft-", "glimt-", "gloas-", "glpat-", "glptt-", "glrt-", "glrtr-", "glsoat-",
    "glwt-",
];

/// Vị trí phần tài khoản ghi trong địa chỉ, không tính dấu @ ở cuối.
fn user_in(url: &str) -> Option<std::ops::Range<usize>> {
    let start = url.find("://")? + 3;
    let host = url[start..].split('/').next()?;
    Some(start..start + host.rfind('@')?)
}

/// Địa chỉ có mật khẩu hoặc token. Chỉ có tên tài khoản thì không sao.
pub fn has_secret(url: &str) -> bool {
    let Some(user) = user_in(url).map(|at| &url[at]) else { return false };
    // Token GitHub từ 40 ký tự, token GitLab ngắn hơn nhưng có phần đầu riêng.
    user.contains(':') || user.len() >= 40 || GITLAB_TOKENS.iter().any(|t| user.starts_with(t))
}

/// Địa chỉ để hiện lên màn hình.
pub fn without_secret(url: &str) -> String {
    match user_in(url) {
        Some(at) if has_secret(url) => format!("{}{}", &url[..at.start], &url[at.end + 1..]),
        _ => url.into(),
    }
}

/// Nơi đặt repo mới do người dùng gõ: phải ghi đủ từ ổ đĩa. Thư mục tên .git thì cả thư mục chứa nó thành một repo.
fn check_folder(path: &Path) -> Done {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    if path.is_absolute() && !stray(&name) { Ok(()) } else { Err(format!("BAD_FOLDER\t{}", path.display())) }
}

/// Tạo repo mới trong thư mục, chưa có thư mục thì tạo luôn. Đã là repo rồi thì giữ nguyên.
pub fn init(path: &Path) -> Done {
    if path.join(".git").exists() {
        return Ok(());
    }
    check_folder(path)?;
    fs::create_dir_all(path).map_err(|e| e.to_string())?;
    git(path).args(["init"]).ok().map(drop)
}

/// Trang web của một địa chỉ remote. Chỉ nhận https và ssh, chỉ gồm ký tự an toàn vì sẽ đưa cho Windows mở.
pub fn web_url(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://").or_else(|| url.strip_prefix("ssh://"));
    let (host, path) = match rest {
        Some(rest) => rest.split_once('/')?,
        None => url.strip_prefix("git@")?.split_once(':')?,
    };
    let host = host.rsplit('@').next()?;
    let path = path.trim_end_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    let safe = |s: &str, extra: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c));
    (safe(host, ".-") && safe(path, "._~/-")).then(|| format!("https://{host}/{path}"))
}

/// Trang web của origin, không có origin thì lấy remote đầu tiên.
pub fn web_page(repo: &Path) -> Result<String, String> {
    let remote = default_remote(repo)?;
    let url = git(repo).read_only().args(["config", "--get", &format!("remote.{remote}.url")]).ok()?;
    web_url(url.trim()).ok_or("NO_WEB".into())
}

/// Phần đầu của lệnh clone. Chưa chép gì ra đĩa, để còn xem trước.
pub fn clone_cmd<'a>() -> Cmd<'a> {
    git_global().args(accounts::NO_PROMPT).args(["clone", "--no-checkout"])
}

/// Chép ra đĩa kho vừa clone. Kho chưa có commit nào thì không có gì để chép.
pub fn check_out(repo: &Path, r: &Running) -> Done {
    if git(repo).read_only().args(["rev-parse", "-q", "--verify", "HEAD"]).run()?.code != 0 {
        return Ok(());
    }
    check_trees(repo, ["HEAD"])?;
    no_prompt(repo).no_graph().args(["checkout", "-q"]).running(r).ok().map(drop)
}

/// Clone vào `dest` rồi làm `then`. Không xong thì `dest` trở lại như cũ: chưa có, hoặc trống.
pub fn clone_then(cmd: Cmd, url: &str, dest: &Path, r: &Running, then: impl FnOnce() -> Done) -> Done {
    let empty = fs::read_dir(dest).is_ok_and(|mut files| files.next().is_none());
    let ours = empty || !dest.exists();
    let done = cmd.args(["--", url]).args([dest]).running(r).ok().and_then(|_| then());
    if ours && done.is_err() {
        // Bị dừng ngang thì Git không kịp tự dọn. Tiến trình con vừa bị giết có thể còn giữ file thêm chốc lát.
        for _ in 0..20 {
            if !dest.exists() || fs::remove_dir_all(dest).is_ok() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        if empty {
            let _ = fs::create_dir(dest);
        }
    }
    done
}

pub fn clone(url: &str, dest: &Path, account: Option<&str>, r: &Running) -> Done {
    let url = url.trim();
    check_name(url)?;
    if has_secret(url) {
        return Err("URL_SECRET".into());
    }
    check_folder(dest)?;
    let mut cmd = clone_cmd();
    if let Some(user) = account {
        accounts::check_username(user)?;
        cmd = cmd.args(["-c", &format!("{}={user}", accounts::KEY)]);
    }
    clone_then(cmd, url, dest, r, || check_out(dest, r))
}
