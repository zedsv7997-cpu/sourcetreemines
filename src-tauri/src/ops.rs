//! Các thao tác làm thay đổi repo.

use crate::{
    accounts::{self, no_prompt},
    git::{CANCELLED, Running, git, git_global},
    patch, read,
};
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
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

/// Kiểm hết danh sách trước, có một file không bỏ được thì không đụng file nào.
pub fn discard(repo: &Path, paths: &[String]) -> Done {
    let files = read::status(repo)?.files;
    let mut tracked = Vec::new();
    let mut untracked = Vec::new();
    for path in paths {
        match files.iter().find(|f| f.path == *path) {
            Some(f) if f.untracked && path.ends_with('/') => {
                return Err(format!("NESTED\t{path}"));
            }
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

pub fn create_branch(repo: &Path, name: &str, start: &str) -> Done {
    check_name(name)?;
    read::check_id(start)?;
    git(repo).args(["switch", "--no-track", "-c", name, start]).ok().map(drop)
}

pub fn checkout(repo: &Path, name: &str, remote: bool) -> Done {
    check_name(name)?;
    if !remote {
        return git(repo).args(["switch", name]).ok().map(drop);
    }
    let local = name.split_once('/').map_or(name, |(_, branch)| branch);
    let exists = read::branches(repo)?.iter().any(|b| !b.remote && b.name == local);
    if exists { checkout(repo, local, false) } else { git(repo).args(["switch", "--track", name]).ok().map(drop) }
}

pub fn merge(repo: &Path, branch: &str) -> Done {
    git(repo).args(["merge", "--no-edit", &branch_ref(repo, branch)?]).ok().map(drop)
}

pub fn rebase(repo: &Path, onto: &str) -> Done {
    git(repo).args(["rebase", &branch_ref(repo, onto)?]).ok().map(drop)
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
                list += "exec git commit -q --amend --no-verify --allow-empty --cleanup=whitespace ";
                list += &format!("-F \"$(git rev-parse --git-path rebase-merge/message-{i})\"\n");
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
    no_prompt(repo).args(["fetch", "--all"]).running(r).ok().map(drop)
}

pub fn pull(repo: &Path, r: &Running) -> Done {
    no_prompt(repo).args(["pull", "--no-edit"]).running(r).ok().map(drop)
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

pub fn push(repo: &Path, force: bool, r: &Running) -> Done {
    let status = read::status(repo)?;
    let branch = status.branch.ok_or("DETACHED")?;
    let mut args = vec!["push".to_string()];
    if force {
        // Chỉ ghi đè những commit mà nhánh này đã từng có, không đụng commit người khác vừa đẩy lên.
        args.extend(["--force-with-lease".into(), "--force-if-includes".into()]);
    }
    if status.upstream.is_none() {
        args.extend(["-u".into(), "--".into(), default_remote(repo)?, format!("refs/heads/{branch}")]);
    }
    no_prompt(repo).args(args).running(r).ok().map(drop)
}

pub fn push_tag(repo: &Path, name: &str, r: &Running) -> Done {
    check_name(name)?;
    no_prompt(repo).args(["push", "--", &default_remote(repo)?, &format!("refs/tags/{name}")]).running(r).ok().map(drop)
}

/// `name` có cả tên remote, ví dụ "origin/fix-ui".
pub fn delete_remote_branch(repo: &Path, name: &str, r: &Running) -> Done {
    let remotes = remotes(repo)?;
    let split = remotes.iter().filter_map(|remote| Some((remote, name.strip_prefix(remote.as_str())?.strip_prefix('/')?)));
    let (remote, branch) = split.max_by_key(|(remote, _)| remote.len()).ok_or(format!("UNKNOWN_REMOTE\t{name}"))?;
    match no_prompt(repo).args(["push", "--delete", "--", remote, &format!("refs/heads/{branch}")]).running(r).ok() {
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

pub fn clone(url: &str, parent: &Path, account: Option<&str>, r: &Running) -> Result<PathBuf, String> {
    let url = url.trim();
    check_name(url)?;
    if has_secret(url) {
        return Err("URL_SECRET".into());
    }
    let name = url.trim_end_matches(['/', '\\']).rsplit(['/', '\\', ':']).next().unwrap_or_default();
    let name = name.strip_suffix(".git").unwrap_or(name);
    if name.is_empty() || name == "." || name == ".." {
        return Err(format!("NO_REPO_NAME\t{url}"));
    }
    let dest = parent.join(name);
    let mut cmd = git_global().args(accounts::NO_PROMPT).args(["clone"]);
    if let Some(user) = account {
        accounts::check_username(user)?;
        cmd = cmd.args(["-c", &format!("{}={user}", accounts::KEY)]);
    }
    cmd.args(["--", url]).args([&dest]).running(r).ok()?;
    Ok(dest)
}
