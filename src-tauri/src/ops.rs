//! Các thao tác làm thay đổi repo.

use crate::{
    accounts,
    git::{Running, git, git_global},
    read,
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

/// Tên nhánh/URL bắt đầu bằng '-' sẽ bị Git hiểu thành tùy chọn.
fn check_name(name: &str) -> Done {
    if name.is_empty() || name.starts_with('-') { Err(format!("Tên không hợp lệ: {name}")) } else { Ok(()) }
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
                return Err(format!("{path} là một repo khác, app không xóa."));
            }
            Some(f) if f.untracked => untracked.push(repo.join(path)),
            Some(f) if !f.conflict && f.worktree != ' ' => tracked.push(path.clone()),
            _ => return Err(format!("Không bỏ thay đổi được: {path}. Hãy làm mới rồi thử lại.")),
        }
    }
    with_paths(repo, &["restore", "--worktree"], &tracked)?;
    for file in untracked {
        fs::remove_file(&file).map_err(|e| format!("{}: {e}", file.display()))?;
    }
    Ok(())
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
    check_name(branch)?;
    git(repo).args(["merge", "--no-edit", branch]).ok().map(drop)
}

pub fn merge_abort(repo: &Path) -> Done {
    git(repo).args(["merge", "--abort"]).ok().map(drop)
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
        return Err("Danh sách stash đã thay đổi. Hãy xem lại rồi thử lại.".into());
    }
    let op = match op {
        StashOp::Apply => "apply",
        StashOp::Pop => "pop",
        StashOp::Drop => "drop",
    };
    git(repo).args(["stash", op, "-q", &format!("stash@{{{index}}}")]).ok().map(drop)
}

pub fn fetch(repo: &Path, r: &Running) -> Done {
    git(repo).args(["fetch", "--all"]).running(r).ok().map(drop)
}

pub fn pull(repo: &Path, r: &Running) -> Done {
    git(repo).args(["pull", "--no-edit"]).running(r).ok().map(drop)
}

pub fn push(repo: &Path, r: &Running) -> Done {
    let status = read::status(repo)?;
    let branch = status.branch.ok_or("HEAD đang tách rời, hãy chuyển sang một nhánh trước khi push.")?;
    if status.upstream.is_some() {
        return git(repo).args(["push"]).running(r).ok().map(drop);
    }
    let remotes = git(repo).args(["remote"]).ok()?;
    let remote = remotes.lines().find(|n| *n == "origin").or(remotes.lines().next()).ok_or("Repo chưa có remote nào.")?;
    git(repo).args(["push", "-u", remote, &branch]).running(r).ok().map(drop)
}

pub fn clone(url: &str, parent: &Path, account: Option<&str>, r: &Running) -> Result<PathBuf, String> {
    let url = url.trim();
    check_name(url)?;
    let name = url.trim_end_matches(['/', '\\']).rsplit(['/', '\\', ':']).next().unwrap_or_default();
    let name = name.strip_suffix(".git").unwrap_or(name);
    if name.is_empty() || name == "." || name == ".." {
        return Err(format!("Không lấy được tên repo từ {url}"));
    }
    let dest = parent.join(name);
    let mut cmd = git_global().args(["clone"]);
    if let Some(user) = account {
        accounts::check_username(user)?;
        cmd = cmd.args(["-c", &format!("{}={user}", accounts::KEY)]);
    }
    cmd.args(["--", url]).args([&dest]).running(r).ok()?;
    Ok(dest)
}
