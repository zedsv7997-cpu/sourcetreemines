//! Đọc repo: trạng thái, lịch sử, nhánh, stash, diff. Không thay đổi gì.

use crate::git::{Cmd, git};
use serde::Serialize;
use std::{fs, path::Path};

const PAGE: usize = 500;
const DIFF_BYTES: usize = 5 * 1024 * 1024;
const DIFF_LINES: usize = 5000;
const LINE_CHARS: usize = 2000;
const DIFF: [&str; 3] = ["--no-ext-diff", "--no-textconv", "--no-color"];

#[derive(Serialize, Clone, Debug)]
pub struct FileChange {
    pub path: String,
    pub orig: Option<String>,
    pub index: char,
    pub worktree: char,
    pub untracked: bool,
    pub conflict: bool,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub branch: Option<String>,
    pub oid: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub files: Vec<FileChange>,
    pub state: Option<String>,
    pub merge_msg: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct RefLabel {
    pub name: String,
    /// head | branch | remote | tag
    pub kind: &'static str,
}

#[derive(Serialize, Debug)]
pub struct Commit {
    pub id: String,
    pub parents: Vec<String>,
    pub author: String,
    pub date: String,
    pub refs: Vec<RefLabel>,
    pub subject: String,
    pub body: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Branch {
    pub name: String,
    pub remote: bool,
    pub current: bool,
}

#[derive(Serialize, Debug)]
pub struct Stash {
    pub index: usize,
    pub id: String,
    pub date: String,
    pub message: String,
}

#[derive(Serialize, Debug)]
pub struct CommitFile {
    pub status: char,
    pub path: String,
    pub orig: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct DiffText {
    pub text: String,
    pub cut: bool,
}

#[derive(Serialize, Debug)]
pub struct LastCommit {
    pub message: String,
    pub pushed: bool,
}

fn read<'a>(repo: &Path) -> Cmd<'a> {
    git(repo).read_only()
}

/// Mã commit từ giao diện phải là hex, để không thành tham số khác của Git.
pub fn check_id(id: &str) -> Result<(), String> {
    if id.len() >= 4 && id.bytes().all(|b| b.is_ascii_hexdigit()) { Ok(()) } else { Err("Mã commit không hợp lệ".into()) }
}

pub fn status(repo: &Path) -> Result<Status, String> {
    let out = read(repo).args(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]).ok()?;
    let mut s = Status::default();
    let mut records = out.split('\0');
    while let Some(rec) = records.next() {
        let Some((kind, rest)) = rec.split_once(' ') else { continue };
        let xy = |i| rest.chars().nth(i).filter(|c| *c != '.').unwrap_or(' ');
        // Số cột đứng trước đường dẫn khác nhau theo loại dòng.
        let path = |cols: usize| rest.splitn(cols, ' ').last().unwrap_or_default().to_string();
        match kind {
            "#" => {
                let (key, val) = rest.split_once(' ').unwrap_or((rest, ""));
                match key {
                    "branch.oid" if val != "(initial)" => s.oid = Some(val.into()),
                    "branch.head" if val != "(detached)" => s.branch = Some(val.into()),
                    "branch.upstream" => s.upstream = Some(val.into()),
                    "branch.ab" => {
                        let mut n = val.split(' ').map(|v| v[1..].parse().unwrap_or(0));
                        s.ahead = n.next().unwrap_or(0);
                        s.behind = n.next().unwrap_or(0);
                    }
                    _ => {}
                }
            }
            "1" => s.files.push(FileChange {
                path: path(8),
                orig: None,
                index: xy(0),
                worktree: xy(1),
                untracked: false,
                conflict: false,
            }),
            "2" => {
                let orig = records.next().map(String::from);
                s.files.push(FileChange {
                    path: path(9),
                    orig,
                    index: xy(0),
                    worktree: xy(1),
                    untracked: false,
                    conflict: false,
                });
            }
            "u" => s.files.push(FileChange {
                path: path(10),
                orig: None,
                index: xy(0),
                worktree: xy(1),
                untracked: false,
                conflict: true,
            }),
            "?" => s.files.push(FileChange {
                path: rest.into(),
                orig: None,
                index: ' ',
                worktree: '?',
                untracked: true,
                conflict: false,
            }),
            _ => {}
        }
    }

    let dir = read(repo).args(["rev-parse", "--absolute-git-dir"]).ok()?;
    let dir = Path::new(dir.trim_end());
    let states = [
        ("rebase-merge", "rebase"),
        ("rebase-apply", "rebase"),
        ("MERGE_HEAD", "merge"),
        ("CHERRY_PICK_HEAD", "cherry-pick"),
        ("REVERT_HEAD", "revert"),
    ];
    s.state = states.iter().find(|(file, _)| dir.join(file).exists()).map(|(_, name)| name.to_string());
    if s.state.is_some() {
        let msg = fs::read(dir.join("MERGE_MSG")).unwrap_or_default();
        let msg = String::from_utf8_lossy(&msg).lines().filter(|l| !l.starts_with('#')).collect::<Vec<_>>().join("\n");
        s.merge_msg = Some(msg.trim().to_string());
    }
    Ok(s)
}

fn label(full: &str) -> Option<RefLabel> {
    let full = full.trim();
    if let Some(rest) = full.strip_prefix("HEAD -> ") {
        return label(rest).map(|l| RefLabel { kind: "head", ..l });
    }
    let (name, kind) = if full == "HEAD" {
        ("HEAD", "head")
    } else if let Some(n) = full.strip_prefix("tag: refs/tags/") {
        (n, "tag")
    } else if let Some(n) = full.strip_prefix("refs/heads/") {
        (n, "branch")
    } else {
        (full.strip_prefix("refs/remotes/").filter(|n| !n.ends_with("/HEAD"))?, "remote")
    };
    Some(RefLabel { name: name.into(), kind })
}

pub fn log(repo: &Path, skip: usize) -> Result<Vec<Commit>, String> {
    let born = read(repo).args(["rev-parse", "-q", "--verify", "HEAD"]).run()?.code == 0;
    let max = format!("--max-count={PAGE}");
    let skip = format!("--skip={skip}");
    let mut args = vec!["log", "-z", "--topo-order", "--decorate=full", &max, &skip];
    args.push("--format=%H%x1f%P%x1f%an%x1f%aI%x1f%D%x1f%s%x1f%b");
    args.extend(["--branches", "--remotes", "--tags"]);
    if born {
        args.push("HEAD");
    }
    args.push("--");
    let out = read(repo).args(args).ok()?;
    let commit = |rec: &str| {
        let mut f = rec.splitn(7, '\x1f').map(String::from);
        Some(Commit {
            id: f.next()?,
            parents: f.next()?.split_whitespace().map(String::from).collect(),
            author: f.next()?,
            date: f.next()?,
            refs: f.next()?.split(", ").filter_map(label).collect(),
            subject: f.next()?,
            body: f.next()?.trim_end().to_string(),
        })
    };
    Ok(out.split('\0').filter_map(commit).collect())
}

pub fn branches(repo: &Path) -> Result<Vec<Branch>, String> {
    let out = read(repo).args(["for-each-ref", "--format=%(HEAD)%(refname)", "refs/heads", "refs/remotes"]).ok()?;
    let branch = |line: &str| {
        let current = line.starts_with('*');
        let l = label(&line[1..])?;
        Some(Branch { remote: l.kind == "remote", name: l.name, current })
    };
    Ok(out.lines().filter_map(branch).collect())
}

pub fn stashes(repo: &Path) -> Result<Vec<Stash>, String> {
    let out = read(repo).args(["stash", "list", "-z", "--format=%H%x1f%aI%x1f%gs"]).ok()?;
    let stash = |(index, rec): (usize, &str)| {
        let mut f = rec.splitn(3, '\x1f').map(String::from);
        Some(Stash { index, id: f.next()?, date: f.next()?, message: f.next()? })
    };
    Ok(out.split('\0').filter(|r| !r.is_empty()).enumerate().filter_map(stash).collect())
}

/// So với cha thứ nhất; commit gốc thì so với cây rỗng.
fn range(repo: &Path, id: &str) -> Result<Vec<String>, String> {
    check_id(id)?;
    let parent = read(repo).args(["rev-parse", "-q", "--verify", &format!("{id}^1")]).run()?;
    Ok(match parent.code {
        0 => vec![String::from_utf8_lossy(&parent.stdout).trim().to_string(), id.into()],
        _ => vec!["--root".into(), id.into()],
    })
}

pub fn commit_files(repo: &Path, id: &str) -> Result<Vec<CommitFile>, String> {
    let out = read(repo).args(["diff-tree", "-r", "-z", "-M", "--name-status", "--no-commit-id"]).args(range(repo, id)?).ok()?;
    let mut fields = out.split('\0').filter(|f| !f.is_empty()).map(String::from);
    let mut files = Vec::new();
    while let (Some(status), Some(first)) = (fields.next(), fields.next()) {
        let status = status.chars().next().unwrap();
        let second = if matches!(status, 'R' | 'C') { fields.next() } else { None };
        files.push(match second {
            Some(path) => CommitFile { status, path, orig: Some(first) },
            None => CommitFile { status, path: first, orig: None },
        });
    }
    Ok(files)
}

fn clip(cmd: Cmd) -> Result<DiffText, String> {
    let out = cmd.limit(DIFF_BYTES).run()?;
    // `diff --no-index` trả mã 1 khi có khác biệt; bị cắt thì mã thoát không có nghĩa.
    if !out.cut && out.code > 1 {
        return Err(out.stderr);
    }
    let mut cut = out.cut;
    let mut text = String::new();
    for (i, line) in String::from_utf8_lossy(&out.stdout).lines().enumerate() {
        if i == DIFF_LINES {
            cut = true;
            break;
        }
        let end = line.char_indices().nth(LINE_CHARS).map(|(at, _)| at);
        cut |= end.is_some();
        text.push_str(&line[..end.unwrap_or(line.len())]);
        text.push('\n');
    }
    Ok(DiffText { text, cut })
}

pub fn diff_file(repo: &Path, path: &str, staged: bool) -> Result<DiffText, String> {
    let files = status(repo)?.files;
    let Some(file) = files.iter().find(|f| f.path == path) else {
        return Ok(DiffText { text: String::new(), cut: false });
    };
    let cmd = read(repo).args(["--literal-pathspecs", "diff"]).args(DIFF);
    clip(if file.untracked {
        cmd.args(["--no-index", "--", "/dev/null", path])
    } else if staged {
        cmd.args(["-M", "--cached", "--"]).args(file.orig.as_deref()).args([path])
    } else {
        cmd.args(["--", path])
    })
}

pub fn diff_commit(repo: &Path, id: &str, path: &str) -> Result<DiffText, String> {
    let orig = commit_files(repo, id)?.into_iter().find(|f| f.path == path).and_then(|f| f.orig);
    clip(
        read(repo)
            .args(["--literal-pathspecs", "diff-tree", "-p", "-M", "--no-commit-id"])
            .args(DIFF)
            .args(range(repo, id)?)
            .args(["--"])
            .args(orig)
            .args([path]),
    )
}

pub fn last_commit(repo: &Path) -> Result<LastCommit, String> {
    let message = read(repo).args(["log", "-1", "--format=%B"]).ok()?.trim_end().to_string();
    let on_remote = read(repo).args(["branch", "-r", "--contains", "HEAD", "--format=%(refname)"]).ok()?;
    Ok(LastCommit { message, pushed: !on_remote.trim().is_empty() })
}
