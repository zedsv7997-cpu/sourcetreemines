//! Các thao tác làm thay đổi repo.

use crate::{
    accounts::{self, no_prompt},
    git::{CANCELLED, Cmd, Running, git, git_global},
    patch, read,
    trust::stray,
};
use serde::Deserialize;
use std::{
    fs,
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

/// Một dòng của danh sách rebase. Có `message` thì làm xong dòng này sẽ đặt lại nội dung commit.
#[derive(Deserialize)]
pub struct Todo {
    pub id: String,
    pub action: TodoAction,
    pub message: Option<String>,
}

/// Tên nhánh/URL bắt đầu bằng '-' sẽ bị Git hiểu thành tùy chọn.
fn check_name(name: &str) -> Done {
    if name.is_empty() || name.starts_with('-') { Err(format!("BAD_NAME\t{name}")) } else { Ok(()) }
}

/// Tag trùng tên được Git ưu tiên hơn nhánh, khi đó phải gọi nhánh bằng tên đầy đủ.
fn branch_ref(repo: &Path, name: &str) -> Result<String, String> {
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

pub fn unstage(repo: &Path, paths: &[String]) -> Done {
    let files = read::status(repo)?.files;
    let orig = files.into_iter().filter(|f| paths.contains(&f.path)).filter_map(|f| f.orig);
    let all: Vec<String> = paths.iter().cloned().chain(orig).collect();
    with_paths(repo, &["reset", "-q"], &all)
}

/// Đường dẫn đi qua một thư mục nối (junction, symlink) nên file thật nằm ngoài kho.
fn linked(repo: &Path, path: &str) -> bool {
    let dirs = Path::new(path).ancestors().skip(1).take_while(|dir| !dir.as_os_str().is_empty());
    dirs.map(|dir| repo.join(dir)).any(|dir| dir.is_symlink())
}

/// Kiểm hết danh sách trước, có một file không bỏ được thì không đụng file nào.
pub fn discard(repo: &Path, paths: &[String]) -> Done {
    let files = read::status(repo)?.files;
    let mut tracked = Vec::new();
    let mut untracked = Vec::new();
    for path in paths {
        match files.iter().find(|f| f.path == *path) {
            Some(f) if f.nested => return Err(format!("NESTED\t{path}")),
            Some(_) if linked(repo, path) => return Err(format!("LINKED\t{path}")),
            Some(f) if f.untracked => untracked.push(repo.join(path)),
            Some(f) if !f.conflict && f.worktree != ' ' => tracked.push(path.clone()),
            _ => return Err(format!("CANT_DISCARD\t{path}")),
        }
    }
    with_paths(repo, &["restore", "--worktree"], &tracked)?;
    for file in untracked {
        fs::remove_file(&file).map_err(|e| format!("{}: {e}", file.display()))?;
    }
    Ok(())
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
fn switch<'a>(repo: &Path) -> Cmd<'a> {
    git(repo).args(["switch", "-q"])
}

pub fn create_branch(repo: &Path, name: &str, start: &str) -> Done {
    check_name(name)?;
    read::check_id(start)?;
    switch(repo).args(["--no-track", "-c", name, start]).ok().map(drop)
}

pub fn checkout(repo: &Path, name: &str, remote: bool) -> Done {
    check_name(name)?;
    if !remote {
        return switch(repo).args([name]).ok().map(drop);
    }
    let local = name.split_once('/').map_or(name, |(_, branch)| branch);
    let exists = read::branches(repo)?.iter().any(|b| !b.remote && b.name == local);
    if exists { checkout(repo, local, false) } else { switch(repo).args(["--track", name]).ok().map(drop) }
}

pub fn merge(repo: &Path, branch: &str) -> Done {
    git(repo).args(["merge", "--no-edit", &branch_ref(repo, branch)?]).ok().map(drop)
}

pub fn rebase(repo: &Path, onto: &str) -> Done {
    git(repo).args(["rebase", &branch_ref(repo, onto)?]).ok().map(drop)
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
    let out = git(repo).read_only().args(["rev-list", "--first-parent", "--parents", &max, "HEAD"]).ok()?;
    let chain: Vec<Vec<&str>> = out.lines().map(|l| l.split(' ').collect()).collect();
    let same = chain.len() == todo.len() && chain.iter().all(|c| c.len() <= 2 && todo.iter().any(|t| t.id == c[0]));
    let Some(oldest) = chain.last().filter(|_| same) else { return Err("BRANCH_CHANGED".into()) };

    // Trình soạn thảo của Git chỉ là lệnh chép các file này vào thư mục rebase. Nhờ vậy dừng vì xung đột rồi
    // tiếp tục vẫn còn đủ nội dung mới, và Git tự dọn khi xong hoặc khi hủy.
    let dir = git(repo).read_only().args(["rev-parse", "--absolute-git-dir"]).ok()?;
    let dir = format!("{}/treemine", dir.trim_end());
    let write = || {
        fs::create_dir_all(&dir)?;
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
        let cmd = git(repo).args(["rebase", "-i", oldest.get(1).unwrap_or(&"--root")]);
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
    git(repo).args(["cherry-pick"]).args(mainline(repo, id)?).args([id]).ok().map(drop)
}

pub fn revert(repo: &Path, id: &str) -> Done {
    git(repo).args(["revert", "--no-edit"]).args(mainline(repo, id)?).args([id]).ok().map(drop)
}

/// Tiếp tục, bỏ qua hoặc hủy thao tác đang dở. Tên trạng thái cũng là tên lệnh Git.
pub fn resume(repo: &Path, step: Step) -> Done {
    let state = read::status(repo)?.state.ok_or("NO_STATE")?;
    let step = match step {
        Step::Continue => "--continue",
        Step::Skip => "--skip",
        Step::Abort => "--abort",
    };
    git(repo).args([&state, step]).ok().map(drop)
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
    git(repo).args(["reset", "-q", mode, id]).ok().map(drop)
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
    let op = match op {
        StashOp::Apply => "apply",
        StashOp::Pop => "pop",
        StashOp::Drop => "drop",
    };
    git(repo).args(["stash", op, "-q", &format!("stash@{{{index}}}")]).ok().map(drop)
}

pub fn fetch(repo: &Path, r: &Running) -> Done {
    remotes(repo)?;
    no_prompt(repo).args(["fetch", "--all", "--no-recurse-submodules"]).running(r).ok().map(drop)
}

pub fn pull(repo: &Path, r: &Running) -> Done {
    no_prompt(repo).args(["pull", "--no-edit", "--no-recurse-submodules"]).running(r).ok().map(drop)
}

/// Tên remote do .git/config đặt, mà `git fetch --all` cũng ghép thẳng vào dòng lệnh của nó.
fn remotes(repo: &Path) -> Result<Vec<String>, String> {
    let out = git(repo).read_only().args(["remote"]).ok()?;
    out.lines().map(|name| check_name(name).map(|()| name.to_string())).collect()
}

/// Remote để đẩy lên khi nhánh chưa gắn với remote nào.
fn default_remote(repo: &Path) -> Result<String, String> {
    let mut names = remotes(repo)?;
    let i = names.iter().position(|n| n == "origin").unwrap_or(0);
    if names.is_empty() { Err("NO_REMOTE".into()) } else { Ok(names.swap_remove(i)) }
}

/// Nơi nhánh này gửi lên: remote, ref ở đó, và đã gắn với nơi đó chưa. Chưa gắn thì là nhánh cùng tên ở remote mặc định.
fn destination(repo: &Path, branch: &str) -> Result<(String, String, bool), String> {
    let same = format!("refs/heads/{branch}");
    let format = "--format=%(push:remotename)%00%(push:remoteref)%00%(upstream:remotename)%00%(upstream:remoteref)";
    let out = git(repo).read_only().args(["for-each-ref", format, &same]).ok()?;
    let mut fields = out.trim_end().split('\0');
    let [remote, to, from, upstream] = [(); 4].map(|()| fields.next().unwrap_or_default());
    // "." là theo dõi một nhánh khác ngay trên máy.
    if remote.is_empty() || remote == "." {
        return Ok((default_remote(repo)?, same, false));
    }
    // Gửi lên một remote khác với nơi lấy về (remote.pushDefault) thì giữ tên nhánh trên máy.
    let to = if !to.is_empty() {
        to
    } else if remote == from && !upstream.is_empty() {
        upstream
    } else {
        &same
    };
    Ok((remote.into(), to.into(), true))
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

/// Địa chỉ có mật khẩu hoặc token. Chỉ có tên tài khoản thì không sao.
pub fn has_secret(url: &str) -> bool {
    let Some((_, rest)) = url.split_once("://") else { return false };
    let Some((user, _)) = rest.split('/').next().unwrap_or_default().rsplit_once('@') else { return false };
    // Token GitHub từ 40 ký tự, token GitLab ngắn hơn nhưng có phần đầu riêng.
    user.contains(':') || user.len() >= 40 || GITLAB_TOKENS.iter().any(|t| user.starts_with(t))
}

/// Tạo repo mới trong thư mục. Đã là repo rồi thì giữ nguyên.
pub fn init(path: &Path) -> Done {
    if path.join(".git").exists() {
        return Ok(());
    }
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

pub fn clone(url: &str, parent: &Path, account: Option<&str>, r: &Running) -> Result<PathBuf, String> {
    let url = url.trim();
    check_name(url)?;
    if has_secret(url) {
        return Err("URL_SECRET".into());
    }
    let name = url.trim_end_matches(['/', '\\']).rsplit(['/', '\\', ':']).next().unwrap_or_default();
    let name = name.strip_suffix(".git").unwrap_or(name);
    if stray(name) {
        return Err(format!("NO_REPO_NAME\t{url}"));
    }
    let dest = parent.join(name);
    let ours = !dest.exists();
    let mut cmd = git_global().args(accounts::NO_PROMPT).args(["clone"]);
    if let Some(user) = account {
        accounts::check_username(user)?;
        cmd = cmd.args(["-c", &format!("{}={user}", accounts::KEY)]);
    }
    let done = cmd.args(["--", url]).args([&dest]).running(r).ok();
    if ours && done.is_err() {
        // Bị dừng ngang thì Git không kịp tự dọn. Tiến trình con vừa bị giết có thể còn giữ file thêm chốc lát.
        for _ in 0..20 {
            if !dest.exists() || fs::remove_dir_all(&dest).is_ok() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
    }
    done.map(|_| dest)
}
