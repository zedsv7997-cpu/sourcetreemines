//! Git LFS: tệp lớn nằm ở một chỗ riêng, trong commit chỉ có mã của chúng. Chương trình git-lfs đi kèm Git cho Windows.

use crate::{
    accounts::no_prompt,
    git::{Running, git},
    ops, read,
};
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

type Done = Result<(), String>;

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Content {
    /// Lấy về rồi đặt vào thư mục làm việc.
    Pull,
    /// Chỉ lấy về.
    Fetch,
    /// Đặt vào thư mục làm việc những gì đã lấy về.
    Checkout,
    /// Bỏ khỏi máy này những bản cũ mà nơi chứa kho cũng có.
    Prune,
}

/// Đúng từng chữ là hook mà Git LFS tự ghi vào kho, kể cả khi chỉ clone một kho có dùng nó. Hook đó chỉ gọi git-lfs.
pub fn is_hook(file: &Path) -> bool {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    let text = format!(
        "#!/bin/sh\ncommand -v git-lfs >/dev/null 2>&1 || {{ printf >&2 \"\\n%s\\n\\n\" \"This repository is configured for Git LFS but \
         'git-lfs' was not found on your path. If you no longer wish to use Git LFS, remove this hook by deleting the '{name}' file in \
         the hooks directory (set by 'core.hookspath'; usually '.git/hooks').\"; exit 2; }}\ngit lfs {name} \"$@\"\n"
    );
    ["pre-push", "post-checkout", "post-commit", "post-merge"].contains(&&*name)
        && fs::read(file).is_ok_and(|old| old == text.as_bytes())
}

/// Kho đã bật LFS, tức là lúc gửi lên thì tệp lớn cũng được gửi.
pub fn ready(repo: &Path) -> Result<bool, String> {
    let hook = git(repo).read_only().args(["rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-push"]).ok()?;
    Ok(fs::read_to_string(hook.trim_end()).is_ok_and(|text| text.contains("git lfs pre-push")))
}

/// Hook người dùng tự viết thì Git LFS không ghi đè mà báo lỗi.
pub fn init(repo: &Path) -> Done {
    // Git cho Windows thường bật sẵn cho cả máy. Chưa bật thì `install` ghi vào cài đặt chung của người dùng.
    let on = git(repo).read_only().args(["config", "--get", "filter.lfs.process"]).run()?.code == 0;
    git(repo).args(["lfs", if on { "update" } else { "install" }]).ok().map(drop)
}

/// Git không đọc .gitattributes là đường nối, còn git-lfs thì đọc theo tới bất cứ đâu, cả ở thư mục con.
fn no_links(repo: &Path) -> Done {
    let args = ["ls-files", "-z", "-co", "--exclude-standard", "--", ".gitattributes", "**/.gitattributes"];
    let files = git(repo).read_only().args(args).ok()?;
    let link = files.split('\0').find(|path| !path.is_empty() && repo.join(path).is_symlink());
    link.map_or(Ok(()), |path| Err(format!("LINKED\t{path}")))
}

/// Các mẫu tên đang theo dõi, ghi trong .gitattributes ở gốc kho.
pub fn patterns(repo: &Path) -> Result<Vec<String>, String> {
    no_links(repo)?;
    let out = git(repo).read_only().console().args(["lfs", "track"]).ok()?;
    let tracked = out.lines().take_while(|line| *line != "Listing excluded patterns");
    let pattern = |line: &str| {
        let pattern = line.trim_start().strip_suffix(" (.gitattributes)")?;
        let pattern = pattern.strip_suffix(" [lockable]").unwrap_or(pattern);
        Some(pattern.replace("[[:space:]]", " ").replace("\\#", "#"))
    };
    Ok(tracked.filter_map(pattern).collect())
}

/// Những tệp có sẵn khớp với mẫu thì hiện là đã thay đổi, commit lại chúng thì chúng mới sang LFS.
pub fn track(repo: &Path, patterns: &[String]) -> Done {
    no_links(repo)?;
    git(repo).args(["lfs", "track", "--"]).args(patterns).ok().map(drop)
}

pub fn untrack(repo: &Path, pattern: &str) -> Done {
    no_links(repo)?;
    git(repo).args(["lfs", "untrack", "--", pattern]).ok().map(drop)
}

/// Không nói `remote` thì Git LFS tự chọn như `git fetch`.
pub fn content(repo: &Path, what: Content, remote: Option<&str>, r: &Running) -> Done {
    remote.map_or(Ok(()), |name| ops::known_remote(repo, name))?;
    let args: &[&str] = match what {
        Content::Pull => &["pull"],
        Content::Fetch => &["fetch"],
        Content::Checkout => &["checkout"],
        Content::Prune => &["prune", "--verify-remote"],
    };
    no_prompt(repo).args(["lfs"]).args(args).args(remote).running(r).ok().map(drop)
}

/// Dòng đầu của phần chữ mà LFS để trong commit thay cho tệp thật.
const VERSION: &[u8] = b"version https://git-lfs.github.com/spec/v1";

/// Đoạn này đổi chính phần chữ đó. Chỉ lấy vài dòng của nó thì thành phần chữ hỏng.
pub fn swapped(hunk: &[u8]) -> bool {
    let first = |sign: u8| hunk.split(|b| *b == b'\n').skip(1).find(|l| l.first().is_some_and(|s| [b' ', sign].contains(s)));
    matches!(hunk.get(..6), Some(b"@@ -1," | b"@@ -1 "))
        && b"-+".iter().any(|sign| first(*sign).is_some_and(|l| l[1..].starts_with(VERSION)))
}

/// Chỗ trên máy này cất tệp thật, khi `text` là phần chữ đó. Chưa lấy về thì không có.
pub fn stored(repo: &Path, text: &[u8]) -> Option<PathBuf> {
    let id = text.strip_prefix(VERSION)?.strip_prefix(b"\noid sha256:")?.get(..64)?;
    let id = std::str::from_utf8(id).ok().filter(|id| id.bytes().all(|b| b.is_ascii_hexdigit()))?;
    let dir = read::git_dir(repo);
    // Worktree phụ dùng chung với kho chính.
    let dir = fs::read_to_string(dir.join("commondir")).map_or(dir.clone(), |to| dir.join(to.trim()));
    Some(dir.join("lfs/objects").join(&id[..2]).join(&id[2..4]).join(id)).filter(|file| file.exists())
}
