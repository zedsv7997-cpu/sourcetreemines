//! File patch: tạo từ thay đổi trên đĩa hoặc từ commit, và áp dụng. Patch thường do người khác gửi.

use crate::{
    git::git,
    ops::{linked, with_old_names},
    read,
    trust::{Again, stray},
};
use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

type Done = Result<(), String>;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase", tag = "from", content = "what")]
pub enum Source {
    /// Những file này trên đĩa, so với commit đang đứng.
    Files(Vec<String>),
    /// Cũ nhất trước.
    Commits(Vec<String>),
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Files,
    Index,
    Commit,
}

/// Các lựa chọn của hộp Apply Patch.
#[derive(Deserialize)]
pub struct Apply {
    pub mode: Mode,
    /// Chỉ thử, trừ khi nhập như commit.
    pub dry: bool,
    /// Số thư mục bỏ đi ở đầu mỗi tên.
    pub strip: u32,
    /// Đặt mọi file vào thư mục này của kho. Rỗng là gốc kho.
    pub base: String,
}

/// So với commit đang đứng như thể các file này vừa được stage, trên một index tạm.
fn changes(repo: &Path, paths: &[String]) -> Result<Vec<u8>, String> {
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let index = dir.path().join("index").to_string_lossy().into_owned();
    let git = || git(repo).env("GIT_INDEX_FILE", &index);
    // Chưa có commit nào thì index trống là đúng.
    if git().args(["rev-parse", "-q", "--verify", "HEAD"]).run()?.code == 0 {
        git().args(["read-tree", "HEAD"]).ok()?;
    }
    let paths = with_old_names(repo, paths)?.join("\0").into_bytes();
    git().args(["update-index", "--add", "--remove", "--replace", "-z", "--stdin"]).stdin(paths).ok()?;
    let out = git().args(["diff", "--cached", "-M", "--binary"]).args(read::DIFF).run()?;
    if out.code == 0 { Ok(out.stdout) } else { Err(out.stderr) }
}

/// Commit gộp thì trống: `^!` bỏ mọi commit cha, không thì Git lặng lẽ lấy một commit cũ hơn.
fn commit(repo: &Path, id: &str) -> Result<Vec<u8>, String> {
    read::check_id(id)?;
    let args = ["format-patch", "--stdout", "--no-cover-letter", "--no-attach", "--no-base", "-1"];
    let out = git(repo).read_only().args(args).args(read::DIFF).args([format!("{id}^!")]).run()?;
    if out.code == 0 { Ok(out.stdout) } else { Err(out.stderr) }
}

/// `each`: mỗi commit một file, đánh số sau tên đã chọn.
pub fn create(repo: &Path, file: &Path, source: &Source, each: bool) -> Done {
    let parts = match source {
        Source::Files(paths) => vec![changes(repo, paths)?],
        Source::Commits(ids) => ids.iter().map(|id| commit(repo, id)).collect::<Result<Vec<_>, _>>()?,
    };
    // Commit không đổi file nào thì vẫn thành một lá thư, chỉ là không có gì bên trong.
    if !parts.iter().all(|part| part.split(|b| *b == b'\n').any(|line| line.starts_with(b"diff --git "))) {
        return Err("EMPTY_PATCH".into());
    }
    let write = |file: &Path, data| fs::write(file, data).map_err(|e| format!("{}: {e}", file.display()));
    if !each || parts.len() == 1 {
        return write(file, &parts.concat());
    }
    let text = |part: Option<&std::ffi::OsStr>| part.unwrap_or_default().to_string_lossy().into_owned();
    let name = |n| format!("{}-{n}.{}", text(file.file_stem()), text(file.extension()));
    let files: Vec<PathBuf> = (1..=parts.len()).map(|n| file.with_file_name(name(n))).collect();
    // Hộp chọn file của Windows chỉ hỏi ghi đè cho đúng tên đã chọn.
    if let Some(taken) = files.iter().find(|file| file.exists()) {
        return Err(format!("EXISTS\t{}", text(taken.file_name())));
    }
    files.iter().zip(&parts).try_for_each(|(file, part)| write(file, part))
}

/// Những dòng mà Git lấy tên file ra từ đó.
const NAMES: [&str; 9] =
    ["diff --git ", "--- ", "+++ ", "rename from ", "rename to ", "rename old ", "rename new ", "copy from ", "copy to "];

/// Số dòng của mỗi bên trong đoạn bắt đầu ở dòng này. Chỉ nhận cách viết mà Git cũng nhận.
fn hunk(line: &[u8]) -> Option<(u32, u32)> {
    let line = String::from_utf8_lossy(line);
    let (old, rest) = line.strip_prefix("@@ -")?.split_once(" +")?;
    let count = |range: &str| {
        let (start, count) = range.split_once(',').unwrap_or((range, "1"));
        let number = |n: &str| (1..10).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit());
        if number(start) && number(count) { count.parse().ok() } else { None }
    };
    Some((count(old)?, count(rest.split_once(" @@")?.0)?))
}

/// Tên trong ngoặc kép được viết như trong C: `\\` là một dấu `\`, còn `\057` là dấu `/`.
fn unquote(name: &[u8]) -> Vec<u8> {
    let (mut out, mut rest) = (Vec::new(), name);
    while let [first, after @ ..] = rest {
        let (byte, next) = match (first, after) {
            (b'\\', [a @ b'0'..=b'3', b @ b'0'..=b'7', c @ b'0'..=b'7', next @ ..]) => {
                ((a - b'0') * 64 + (b - b'0') * 8 + c - b'0', next)
            }
            (b'\\', [byte, next @ ..]) => (*byte, next),
            _ => (*first, after),
        };
        out.push(byte);
        rest = next;
    }
    out
}

/// Git hỏi tới từng file rồi mới xét tên, kể cả lúc chỉ xem thử: tên dẫn sang máy khác thì Windows đã gửi thông tin đăng nhập
/// cho máy đó. Còn .lfsconfig thì được ghi ra rồi LFS đọc ngay trong lần áp dụng đó. Nên phải xem trước khi đưa cho Git.
fn check(patch: &[u8]) -> Done {
    let (mut old, mut new) = (0u32, 0u32);
    for line in patch.split(|b| *b == b'\n') {
        // Trong một đoạn là nội dung file: xóa dòng `-- \\may\x` của file SQL thì patch có `--- \\may\x`.
        if old > 0 || new > 0 {
            let used = match line.first() {
                None | Some(b' ') => Some((1, 1)),
                Some(b'-') => Some((1, 0)),
                Some(b'+') => Some((0, 1)),
                Some(b'\\') => Some((0, 0)),
                _ => None,
            };
            if let Some((a, b)) = used {
                (old, new) = (old.saturating_sub(a), new.saturating_sub(b));
                continue;
            }
        }
        (old, new) = hunk(line).unwrap_or_default();
        let Some(name) = NAMES.iter().find_map(|start| line.strip_prefix(start.as_bytes())) else { continue };
        let sep = |b: u8| b == b'/' || b == b'\\';
        // Tên bắt đầu ở đầu dòng, sau dấu ngoặc kép, hoặc sau bất kỳ dấu / nào tùy số thư mục bị bỏ đi.
        let far = |name: &[u8]| {
            (0..name.len().saturating_sub(1))
                .filter(|i| *i == 0 || b"/\"".contains(&name[i - 1]))
                .any(|i| sep(name[i]) && (sep(name[i + 1]) || name[i + 1] == b'?'))
        };
        let lfs = |name: &[u8]| name.to_ascii_lowercase().windows(10).any(|w| w == b".lfsconfig");
        if [name, &unquote(name)].iter().any(|name| far(name) || lfs(name)) {
            return Err(format!("FAR_PATCH\t{}", String::from_utf8_lossy(name).trim_end()));
        }
    }
    Ok(())
}

/// Cả file đã bị đổi sang CRLF thì dòng đầu cũng vậy; không thì CR là của chính các file trong patch.
fn keeps_cr(data: &[u8]) -> bool {
    !data.split(|b| *b == b'\n').next().unwrap_or_default().ends_with(b"\r")
}

/// Phần patch của từng thư, đúng như `git am` lấy ra: thư có thể được mã hóa nên xem nguyên văn là chưa đủ.
fn letters(repo: &Path, data: &[u8]) -> Result<Vec<Vec<u8>>, String> {
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let file = |name: &str| dir.path().join(name);
    let load = |name: &str| fs::read(file(name)).map_err(|e| e.to_string());
    let split = git(repo).args(["mailsplit", "-d4", "-b", &format!("-o{}", dir.path().display())]);
    let count = split.args(keeps_cr(data).then_some("--keep-cr")).stdin(data.to_vec()).ok()?;
    let letter = |n: usize| {
        let mail = load(&format!("{n:04}"))?;
        git(repo).args(["mailinfo", "-b"]).args([file("msg"), file("patch")]).stdin(mail).ok()?;
        load("patch")
    };
    (1..=count.trim().parse().unwrap_or(0)).map(letter).collect()
}

/// Phần Git sẽ áp dụng, đã xem xong tên. `commit`: nhập như commit.
fn seen(repo: &Path, data: &[u8], commit: bool) -> Result<Vec<u8>, String> {
    let all = if commit { letters(repo, data)? } else { vec![data.to_vec()] };
    all.iter().try_for_each(|patch| check(patch))?;
    Ok(all.concat())
}

/// Mọi tên file mà Git sẽ đụng tới. `place`: bỏ bao nhiêu thư mục, đặt vào đâu.
fn names(repo: &Path, patch: &[u8], place: &[String]) -> Result<Vec<String>, String> {
    let mut names = Vec::new();
    // Git chỉ kể tên mới, nên tên cũ của file bị đổi tên thì phải hỏi theo chiều ngược lại.
    for back in [None, Some("-R")] {
        let cmd = git(repo).args(["apply", "--numstat", "-z"]).args(place).args(back).args(["-"]);
        let out = cmd
            .stdin(patch.to_vec())
            .ok()
            .map_err(|e| if e.contains("No valid patches in input") { "NOT_A_PATCH".into() } else { e })?;
        names.extend(out.split('\0').filter_map(|line| line.splitn(3, '\t').nth(2)).map(String::from));
    }
    Ok(names)
}

fn load(file: &Path) -> Result<Vec<u8>, String> {
    fs::read(file).map_err(|e| format!("{}: {e}", file.display()))
}

/// File này có commit, hay chỉ có thay đổi.
pub fn has_commit(repo: &Path, file: &Path) -> Result<bool, String> {
    let data = load(file)?;
    let commit = data.starts_with(b"From ") || data.starts_with(b"From: ");
    match names(repo, &seen(repo, &data, commit)?, &[]) {
        // Lỗi khác thì có thể chỉ vì phải bỏ một số thư mục khác đi.
        Err(e) if e == "NOT_A_PATCH" => Err(e),
        _ => Ok(commit),
    }
}

/// Không khớp ở một chỗ thì không file nào thay đổi.
pub fn apply(repo: &Path, file: &Path, how: &Apply, again: Again) -> Done {
    let (commit, base) = (how.mode == Mode::Commit, how.base.trim_end_matches(['/', '\\']));
    if !base.is_empty() && stray(base) {
        return Err(format!("BAD_NAME\t{}", how.base));
    }
    // Đọc một lần, để Git nhận đúng những gì đã được xem.
    let data = load(file)?;
    let mut place = vec![format!("-p{}", how.strip)];
    place.extend((!base.is_empty()).then(|| format!("--directory={base}")));
    // Git xóa và sửa file xuyên qua thư mục nối, tức là ở ngoài kho.
    if let Some(name) = names(repo, &seen(repo, &data, commit)?, &place)?.iter().find(|name| linked(repo, name)) {
        return Err(format!("LINKED\t{name}"));
    }
    if !commit {
        let mut args = vec!["apply", "--whitespace=nowarn"];
        args.extend((how.mode == Mode::Index).then_some("--cached"));
        args.extend(how.dry.then_some("--check"));
        return git(repo).args(args).args(place).args(["-"]).stdin(data).ok().map(drop);
    }
    // Không khớp thì hủy ngay, vì kho đứng giữa chừng như vậy app không làm tiếp được. Đang dở việc khác thì hủy là mất việc đó.
    if read::status(repo)?.state.is_some() {
        return Err("UNFINISHED".into());
    }
    let cr = if keeps_cr(&data) { "--keep-cr" } else { "--no-keep-cr" };
    let done = git(repo).args(["am", "-q", "--keep-non-patch", "--no-3way", cr]).args(place).stdin(data).ok();
    if done.is_err() {
        again()?;
        git(repo).args(["am", "--abort"]).run()?;
    }
    done.map(drop)
}
