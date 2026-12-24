//! Đọc repo: trạng thái, lịch sử, nhánh, stash, diff. Không thay đổi gì.

use crate::{
    git::{Cmd, git},
    patch,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Component, Path, PathBuf},
};

const DIFF_BYTES: usize = 5 * 1024 * 1024;
const DIFF_LINES: usize = 5000;
const LINE_CHARS: usize = 2000;
/// Cấu hình diff riêng của người dùng (bỏ tiền tố, đổi số dòng ngữ cảnh…) sẽ làm `git apply` không đọc được.
const DIFF: [&str; 7] =
    ["--no-ext-diff", "--no-textconv", "--no-color", "-U3", "--src-prefix=a/", "--dst-prefix=b/", "--submodule=short"];

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileChange {
    pub path: String,
    pub orig: Option<String>,
    pub index: char,
    pub worktree: char,
    pub untracked: bool,
    pub conflict: bool,
    /// Là một kho khác nằm trong kho này: submodule, hoặc thư mục chưa được theo dõi có .git riêng.
    pub nested: bool,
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
    pub email: String,
    /// Số giây từ 1970. Ngày Git không đọc được thì là 0.
    pub date: u32,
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
    pub date: u32,
    pub message: String,
}

#[derive(Serialize, Deserialize, Debug)]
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

/// Nơi Git ghi việc đang dở. Ở worktree phụ và submodule thì .git là một file ghi đường dẫn tới nơi đó.
fn git_dir(repo: &Path) -> PathBuf {
    let dot = repo.join(".git");
    fs::read_to_string(&dot).map_or(dot, |link| repo.join(link.trim().trim_start_matches("gitdir: ")))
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
        let nested = rest.split(' ').nth(1).is_some_and(|sub| sub.starts_with('S'));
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
                nested,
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
                    nested,
                });
            }
            "u" => s.files.push(FileChange {
                path: path(10),
                orig: None,
                index: xy(0),
                worktree: xy(1),
                untracked: false,
                conflict: true,
                nested,
            }),
            "?" => s.files.push(FileChange {
                path: rest.into(),
                orig: None,
                index: ' ',
                worktree: '?',
                untracked: true,
                conflict: false,
                nested: rest.ends_with('/'),
            }),
            _ => {}
        }
    }

    let dir = git_dir(repo);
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

/// Phần lịch sử cần xem: mọi nhánh hay chỉ nhánh đang đứng, có kèm nhánh trên remote không, xếp theo ngày hay theo nhánh.
#[derive(Deserialize, Clone, Copy)]
pub struct LogView {
    pub all: bool,
    pub remotes: bool,
    pub date: bool,
}

impl LogView {
    pub const ALL: LogView = LogView { all: true, remotes: true, date: true };
}

/// Các trường cách nhau bằng NUL, vì mọi ký tự khác người gửi commit đều đặt được trong tên mình và lấn sang trường sau.
const COMMIT: &str = "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%s%x00%b";

/// Những commit mà `git log` liệt kê với các tham số này và được `keep` chọn, theo các trường của `COMMIT`.
fn commits(repo: &Path, args: &[&str], keep: impl Fn(&[&str]) -> bool) -> Result<Vec<Commit>, String> {
    let out = read(repo).args(["log", "-z", "--decorate=full", COMMIT]).args(args).ok()?;
    let fields: Vec<_> = out.split('\0').collect();
    let commit = |f: &[&str; 8]| Commit {
        id: f[0].into(),
        parents: f[1].split_whitespace().map(String::from).collect(),
        author: f[2].into(),
        email: f[3].into(),
        date: f[4].parse().unwrap_or(0),
        refs: f[5].split(", ").filter_map(label).collect(),
        subject: f[6].into(),
        body: f[7].trim_end().into(),
    };
    Ok(fields.as_chunks().0.iter().filter(|f| keep(*f)).map(commit).collect())
}

fn view_args(view: LogView) -> Vec<&'static str> {
    // Nhánh chưa có commit nào thì chưa có HEAD, lúc đó bỏ qua nó.
    let mut args = vec![if view.date { "--date-order" } else { "--topo-order" }, "--ignore-missing"];
    if view.all {
        args.extend(["--branches", "--tags"]);
        args.extend(view.remotes.then_some("--remotes"));
    }
    args.extend(["HEAD", "--"]);
    args
}

/// `count` commit mới nhất.
pub fn log(repo: &Path, count: usize, view: LogView) -> Result<Vec<Commit>, String> {
    let max = format!("--max-count={count}");
    commits(repo, &[&[max.as_str()], &view_args(view)[..]].concat(), |_| true)
}

/// Tìm trong cả lịch sử chứ không chỉ phần đã tải: theo nội dung, người viết hoặc đầu mã commit. Lấy `count` kết quả mới nhất.
pub fn search(repo: &Path, view: LogView, text: &str, count: usize) -> Result<Vec<Commit>, String> {
    let text = text.to_lowercase();
    let keep = |f: &[&str]| f[0].starts_with(&text) || [2, 3, 6, 7].iter().any(|i| f[*i].to_lowercase().contains(&text));
    let mut found = commits(repo, &view_args(view), keep)?;
    found.truncate(count);
    Ok(found)
}

/// Commit có trên nhánh remote này mà nhánh đang đứng không có: gửi đè là chúng bị thay.
pub fn replaced(repo: &Path, name: &str) -> Result<Vec<Commit>, String> {
    // Chưa từng gửi lên thì chưa có nhánh đó, và chẳng có gì bị thay.
    commits(repo, &["--ignore-missing", &format!("refs/remotes/{name}"), "--not", "HEAD", "--"], |_| true)
}

/// Tên và email mà commit tới sẽ mang, để hiện trên ô ghi commit. Chưa đặt thì rỗng.
pub fn identity(repo: &Path) -> String {
    let get = |key: &str| read(repo).args(["config", "--get", key]).ok().unwrap_or_default().trim().to_string();
    match (get("user.name"), get("user.email")) {
        (name, email) if email.is_empty() => name,
        (name, email) => format!("{name} <{email}>").trim_start().into(),
    }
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
    // `git stash list` mở thêm một tiến trình `git log` đúng như dưới đây. Viết [h] để chưa có stash nào cũng không lỗi.
    let out = read(repo).args(["log", "-g", "-z", "--format=%H%x1f%at%x1f%gs", "--glob=refs/stas[h]", "--"]).ok()?;
    let stash = |(index, rec): (usize, &str)| {
        let mut f = rec.splitn(3, '\x1f').map(String::from);
        Some(Stash { index, id: f.next()?, date: f.next()?.parse().unwrap_or(0), message: f.next()? })
    };
    Ok(out.split('\0').filter(|r| !r.is_empty()).enumerate().filter_map(stash).collect())
}

/// So với cha thứ nhất; commit gốc thì so với cây rỗng.
const ONE_COMMIT: [&str; 3] = ["--no-commit-id", "--root", "--diff-merges=first-parent"];

pub fn commit_files(repo: &Path, id: &str) -> Result<Vec<CommitFile>, String> {
    check_id(id)?;
    let out = read(repo).args(["diff-tree", "-r", "-z", "-M", "--name-status"]).args(ONE_COMMIT).args([id]).ok()?;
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

pub fn diff_file(repo: &Path, file: &FileChange, staged: bool) -> Result<DiffText, String> {
    let path = &file.path;
    // `--no-index` đọc được mọi file trên máy.
    if file.untracked && !Path::new(path).components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(format!("BAD_NAME\t{path}"));
    }
    let cmd = read(repo).args(["--literal-pathspecs", "diff"]).args(DIFF);
    match &file.orig {
        _ if file.untracked => clip(cmd.args(["--no-index", "--", "/dev/null", path]), false),
        Some(orig) if staged => clip(cmd.args(["-M", "--cached", "--", orig, path]), false),
        _ => {
            let code = if staged { file.index } else { file.worktree };
            clip(tracked_diff(repo, path, staged), code == 'M' && !file.conflict && !file.nested)
        }
    }
}

pub fn diff_commit(repo: &Path, file: &CommitFile) -> Result<DiffText, String> {
    check_id(&file.id)?;
    let cmd = read(repo).args(["--literal-pathspecs", "diff-tree", "-p", "-M"]).args(ONE_COMMIT).args(DIFF);
    clip(cmd.args([&file.id, "--"]).args(&file.orig).args([&file.path]), false)
}

pub fn last_commit(repo: &Path) -> Result<LastCommit, String> {
    let message = read(repo).args(["log", "-1", "--format=%B"]).ok()?.trim_end().to_string();
    let on_remote = read(repo).args(["branch", "-r", "--contains", "HEAD", "--format=%(refname)"]).ok()?;
    Ok(LastCommit { message, pushed: !on_remote.trim().is_empty() })
}
