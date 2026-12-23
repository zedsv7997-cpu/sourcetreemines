//! Đọc repo: trạng thái, lịch sử, nhánh, stash, diff. Không thay đổi gì.

use crate::{
    git::{Cmd, git},
    patch,
};
use serde::Serialize;
use std::{fs, path::Path};

const PAGE: usize = 500;
const DIFF_BYTES: usize = 5 * 1024 * 1024;
const DIFF_LINES: usize = 5000;
const LINE_CHARS: usize = 2000;
/// Cấu hình diff riêng của người dùng (bỏ tiền tố, đổi số dòng ngữ cảnh…) sẽ làm `git apply` không đọc được.
const DIFF: [&str; 6] = ["--no-ext-diff", "--no-textconv", "--no-color", "-U3", "--src-prefix=a/", "--dst-prefix=b/"];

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
    /// merge | rebase | cherry-pick | revert đang làm dở
    pub state: Option<String>,
    pub merge_msg: Option<String>,
    /// Nhánh đang được rebase (lúc này HEAD tách rời nên `branch` rỗng) và bước hiện tại trên tổng số.
    pub rebasing: Option<String>,
    pub step: Option<(u32, u32)>,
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
    pub id: String,
    pub remote: bool,
    pub current: bool,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Tag {
    pub name: String,
    pub id: String,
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
    /// Commit chứa thay đổi này. Với stash, file chưa được theo dõi nằm ở một commit khác.
    pub id: String,
}

#[derive(Serialize, Debug)]
pub struct DiffText {
    pub text: String,
    pub cut: bool,
    /// Dấu vân tay từng đoạn "@@" theo thứ tự; rỗng nếu không thao tác được theo đoạn.
    pub hunks: Vec<String>,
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
    if id.len() >= 4 && id.bytes().all(|b| b.is_ascii_hexdigit()) { Ok(()) } else { Err("BAD_ID".into()) }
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
        let text = |file: &str| fs::read_to_string(dir.join(file)).ok().map(|t| t.trim().to_string());
        let number = |file: &str| text(file)?.parse().ok();
        // Đếm commit, không đếm lệnh "exec" mà `ops::rearrange` chèn vào.
        let commits =
            |file: &str| text(file).map(|t| t.lines().filter(|l| !l.is_empty() && !l.starts_with("exec ")).count() as u32);
        for dir in ["rebase-merge", "rebase-apply"] {
            if let Some(head) = text(&format!("{dir}/head-name")) {
                s.rebasing = head.strip_prefix("refs/heads/").map(String::from);
                s.step = match commits(&format!("{dir}/done")).zip(commits(&format!("{dir}/git-rebase-todo"))) {
                    Some((done, left)) => Some((done, done + left)),
                    None => number(&format!("{dir}/next")).zip(number(&format!("{dir}/last"))),
                };
            }
        }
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
    let out = read(repo).args(["for-each-ref", "--format=%(HEAD)%(objectname) %(refname)", "refs/heads", "refs/remotes"]).ok()?;
    let branch = |line: &str| {
        let (id, name) = line[1..].split_once(' ')?;
        let l = label(name)?;
        Some(Branch { remote: l.kind == "remote", name: l.name, id: id.into(), current: line.starts_with('*') })
    };
    Ok(out.lines().filter_map(branch).collect())
}

/// Mới nhất trước. Tag có chú thích thì lấy commit mà nó trỏ tới.
pub fn tags(repo: &Path) -> Result<Vec<Tag>, String> {
    let format = "--format=%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end) %(refname:lstrip=2)";
    let out = read(repo).args(["for-each-ref", "--sort=-creatordate", format, "refs/tags"]).ok()?;
    let tag = |line: &str| line.split_once(' ').map(|(id, name)| Tag { name: name.into(), id: id.into() });
    Ok(out.lines().filter_map(tag).collect())
}

/// Số commit chỉ có trên nhánh này: xóa nhánh là mất.
pub fn only_on(repo: &Path, name: &str, remote: bool) -> Result<usize, String> {
    let (full, group) = if remote { ("refs/remotes/", "--remotes") } else { ("refs/heads/", "--branches") };
    let others = if remote { "--branches" } else { "--remotes" };
    let args = [&format!("{full}{name}"), "--not", "HEAD", others, "--tags", &format!("--exclude={name}"), group];
    let out = read(repo).args(["rev-list", "--count"]).args(args).ok()?;
    out.trim().parse().map_err(|_| out)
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
            Some(path) => CommitFile { status, path, orig: Some(first), id: id.into() },
            None => CommitFile { status, path: first, orig: None, id: id.into() },
        });
    }
    Ok(files)
}

/// Thay đổi được theo dõi nằm ở chính commit stash; file chưa được theo dõi nằm ở cha thứ ba.
pub fn stash_files(repo: &Path, id: &str) -> Result<Vec<CommitFile>, String> {
    let mut files = commit_files(repo, id)?;
    let untracked = read(repo).args(["rev-parse", "-q", "--verify", &format!("{id}^3")]).run()?;
    if untracked.code == 0 {
        let id = String::from_utf8_lossy(&untracked.stdout).trim().to_string();
        files.extend(commit_files(repo, &id)?.into_iter().map(|f| CommitFile { status: '?', ..f }));
    }
    Ok(files)
}

fn clip(cmd: Cmd, by_hunk: bool) -> Result<DiffText, String> {
    let out = cmd.limit(DIFF_BYTES).run()?;
    // `diff --no-index` trả mã 1 khi có khác biệt; bị cắt thì mã thoát không có nghĩa.
    if !out.cut && out.code > 1 {
        return Err(out.stderr);
    }
    let mut cut = out.cut;
    let mut text = String::new();
    // Số đoạn đã hiện trọn vẹn; đoạn bị cắt dở thì không cho thao tác riêng.
    let mut whole = usize::MAX;
    for (i, line) in String::from_utf8_lossy(&out.stdout).lines().enumerate() {
        if i == DIFF_LINES {
            cut = true;
            whole = text.lines().filter(|l| l.starts_with("@@ ")).count().saturating_sub(1);
            break;
        }
        let end = line.char_indices().nth(LINE_CHARS).map(|(at, _)| at);
        cut |= end.is_some();
        text.push_str(&line[..end.unwrap_or(line.len())]);
        text.push('\n');
    }
    let hunks = if by_hunk && !out.cut {
        patch::split(&out.stdout).hunks.iter().take(whole).map(|h| patch::id(h)).collect()
    } else {
        Vec::new()
    };
    Ok(DiffText { text, cut, hunks })
}

/// Diff của một file đã được theo dõi, giới hạn như khi hiện lên màn hình.
pub fn tracked_diff<'a>(repo: &Path, path: &str, staged: bool) -> Cmd<'a> {
    let cmd = read(repo).args(["--literal-pathspecs", "diff"]).args(DIFF).args(staged.then_some("--cached"));
    cmd.args(["--", path]).limit(DIFF_BYTES)
}

pub fn diff_file(repo: &Path, path: &str, staged: bool) -> Result<DiffText, String> {
    let files = status(repo)?.files;
    let Some(file) = files.iter().find(|f| f.path == path) else {
        return Ok(DiffText { text: String::new(), cut: false, hunks: Vec::new() });
    };
    let cmd = read(repo).args(["--literal-pathspecs", "diff"]).args(DIFF);
    match &file.orig {
        _ if file.untracked => clip(cmd.args(["--no-index", "--", "/dev/null", path]), false),
        Some(orig) if staged => clip(cmd.args(["-M", "--cached", "--", orig, path]), false),
        _ => {
            let code = if staged { file.index } else { file.worktree };
            clip(tracked_diff(repo, path, staged), code == 'M' && !file.conflict)
        }
    }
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
        false,
    )
}

pub fn last_commit(repo: &Path) -> Result<LastCommit, String> {
    let message = read(repo).args(["log", "-1", "--format=%B"]).ok()?.trim_end().to_string();
    let on_remote = read(repo).args(["branch", "-r", "--contains", "HEAD", "--format=%(refname)"]).ok()?;
    Ok(LastCommit { message, pushed: !on_remote.trim().is_empty() })
}
