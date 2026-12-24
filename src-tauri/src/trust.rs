//! Repo tải về dạng ZIP có thể mang sẵn .git/config và hook của người khác, Git sẽ chạy chương trình ghi trong đó
//! ngay ở lệnh `git status` đầu tiên. Nên phải xem trước, chỉ bằng những lệnh Git không chạy gì theo cấu hình.

use crate::{
    accounts::on_github,
    git::{git, git_global},
    ops, repos,
};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

/// Phần cuối của tên các cài đặt chứa lệnh, chương trình, file cấu hình khác, hoặc nới lỏng việc chặn lệnh.
const RUNS: [&str; 26] = [
    "allow",
    "alternaterefscommand",
    "askpass",
    "clean",
    "cmd",
    "command",
    "defaultkeycommand",
    "difffilter",
    "driver",
    "editor",
    "external",
    "fsmonitor",
    "gitproxy",
    "hookspath",
    "pager",
    "path",
    "process",
    "program",
    "receivepack",
    "recentobjectshook",
    "smudge",
    "sshcommand",
    "textconv",
    "tunnel",
    "uploadpack",
    "vcs",
];
/// Làm lộ đăng nhập hoặc code: bỏ kiểm tra chứng chỉ của máy chủ, chuyển sang máy chủ khác, tự gửi danh tính của Windows,
/// gửi kèm hay lưu lại cookie.
const LEAKS: [&str; 13] = [
    "allowntlmauth",
    "cookiefile",
    "delegation",
    "extraheader",
    "insteadof",
    "proxy",
    "proxysslcainfo",
    "pushinsteadof",
    "savecookies",
    "sslautoclientcert",
    "sslcainfo",
    "sslcapath",
    "sslverify",
];

const BOOL: [&str; 9] = ["", "true", "false", "yes", "no", "on", "off", "1", "0"];
const YES: [&str; 4] = ["true", "yes", "on", "1"];
const NO: [&str; 4] = ["false", "no", "off", "0"];

/// Đường dẫn ở máy khác: chỉ cần đọc tới là Windows gửi thông tin đăng nhập cho máy đó. `\??\` cũng dẫn tới đó được.
fn far(mut path: &str) -> bool {
    // Git cho viết `:(optional)` và `%(prefix)/` ở đằng trước.
    while let Some((_, rest)) = path.strip_prefix([':', '%']).and_then(|p| p.strip_prefix('(')?.split_once(')')) {
        path = rest;
    }
    let sep = |c: char| c == '/' || c == '\\';
    let mut chars = path.chars();
    chars.next().is_some_and(sep) && chars.next().is_some_and(|c| sep(c) || c == '?')
}

fn drive(path: &str) -> bool {
    matches!(path.as_bytes(), [d, b':', b'/' | b'\\', ..] if d.is_ascii_alphabetic())
}

/// Đường dẫn trên máy này mà app chắc chắn tìm tới đúng chỗ Git sẽ tới.
fn near(path: &str) -> bool {
    drive(path) || !(path.starts_with(['/', '\\', '~', '%']) || path.contains([':', '\u{fffd}']))
}

/// Tên mà Git không bao giờ tự ghi vào index: ra ngoài repo, sang máy khác, hoặc vào chính thư mục .git.
pub fn stray(name: &str) -> bool {
    let inside = |part: &str| {
        // Windows bỏ dấu chấm và dấu cách ở cuối tên, còn sau dấu hai chấm là phần phụ của cùng file.
        let part = part.split(':').next().unwrap_or_default().trim_end_matches(['.', ' ']);
        !part.is_empty() && !part.eq_ignore_ascii_case(".git") && !part.eq_ignore_ascii_case("git~1")
    };
    matches!(name.as_bytes(), [d, b':', ..] if d.is_ascii_alphabetic()) || !name.split(['/', '\\']).all(inside)
}

/// Remote là thư mục đi kèm repo hoặc ở máy khác, không phải máy chủ hay thư mục trên ổ đĩa máy này.
/// Gửi lên một thư mục thì Git chạy hook của thư mục đó.
fn folder(url: &str) -> bool {
    match url.split_once("://") {
        Some((scheme, path)) => scheme.eq_ignore_ascii_case("file") && !drive(path.trim_start_matches('/')),
        // Dạng may-chu:duong/dan có dấu hai chấm trước dấu gạch chéo; chỉ một chữ cái thì là ổ đĩa.
        None => !drive(url) && url.split(['/', '\\']).next().and_then(|host| host.find(':')).is_none_or(|i| i == 1),
    }
}

/// `remotes`: tên các remote có địa chỉ. Tên khác thì Git coi chính nó là địa chỉ.
fn risky(key: &str, value: &str, remotes: &[&str]) -> bool {
    let section = key.split('.').next().unwrap_or_default();
    let last = key.rsplit('.').next().unwrap_or_default();
    let remote = key.strip_prefix("remote.").and_then(|k| k.rsplit_once('.')).map(|(name, _)| name);
    let lower = value.to_lowercase();
    let flag = BOOL.contains(&lower.as_str());
    if far(value) {
        return true;
    }
    // Git ghép tên remote vào dòng lệnh của chính nó.
    if remote.is_some_and(|name| name.starts_with('-') || !remotes.contains(&name)) {
        return true;
    }
    match (section, last) {
        ("remote", "url" | "pushurl") => folder(value),
        ("branch", "remote" | "pushremote") | ("remote", "pushdefault") => {
            value != "." && !remotes.contains(&value) && !on_github(value)
        }
        // Có thể kèm `-F file`.
        ("branch", "mergeoptions") => value.contains(['/', '\\']),
        // Tắt đi thì nhánh ghi được file vào .git.
        ("core", "protectntfs") => !YES.contains(&lower.as_str()),
        // Git làm luôn trong submodule, kể cả những submodule không xem trước được.
        ("submodule", "recurse") => !NO.contains(&lower.as_str()),
        ("push", "recursesubmodules") => lower != "check" && !NO.contains(&lower.as_str()),
        // Git có sẵn trình theo dõi file riêng, bật bằng true.
        (_, "fsmonitor") | ("pager", _) => !flag,
        (_, "update") => value.starts_with('!'),
        // Cả trình đăng nhập lẫn chỗ cất mật khẩu đều nằm ở đây.
        ("credential", _) => last != "username",
        ("alias" | "sendemail", _) => true,
        _ => RUNS.contains(&last) || LEAKS.contains(&last),
    }
}

fn text(file: PathBuf) -> String {
    fs::read(file).map(|data| String::from_utf8_lossy(&data).trim_end().to_string()).unwrap_or_default()
}

/// Những chỗ dẫn ra ngoài repo mà lệnh Git nào cũng đọc, kể cả lệnh chỉ để hỏi thông tin. Vì vậy phải tìm ra trước khi chạy
/// Git ở đó: app tự tìm .git như Git vẫn tìm, và nhờ Git đọc file cài đặt từ một thư mục khác.
fn elsewhere(path: &Path) -> Result<Vec<String>, String> {
    let mut list = Vec::new();
    // .git hỏng thì Git tìm tiếp ở thư mục ngoài.
    for dir in path.ancestors() {
        let mut git = dir.join(".git");
        if git.is_file() {
            let to = text(git);
            let to = to.trim_start_matches("gitdir:").trim_start();
            if !near(to) {
                list.push(format!(".git = {to}"));
                break;
            }
            git = dir.join(to);
        } else if !git.exists() {
            // Repo không có thư mục làm việc thì chính thư mục đó là .git.
            git = dir.into();
        }
        let head = text(git.join("HEAD"));
        if head.is_empty() {
            continue;
        }
        let to = text(git.join("commondir"));
        if !near(&to) {
            list.push(format!(".git/commondir = {to}"));
            break;
        }
        let common = git.join(to);
        if !common.join("objects").exists() || !common.join("refs").exists() {
            continue;
        }
        let alternates = text(common.join("objects/info/alternates"));
        list.extend(alternates.lines().map(|to| format!(".git/objects/info/alternates = {to}")));
        for tree in fs::read_dir(common.join("worktrees")).into_iter().flatten().flatten() {
            let to = text(tree.path().join("gitdir"));
            if far(&to) {
                list.push(format!(".git/worktrees/{}/gitdir = {to}", tree.file_name().to_string_lossy()));
            }
        }
        for file in [common.join("config"), git.join("config.worktree")] {
            far_settings(&file, 0, &mut list)?;
        }
        if head.starts_with("ref: refs/") || (head.len() >= 40 && head.bytes().take(40).all(|b| b.is_ascii_hexdigit())) {
            break;
        }
    }
    Ok(list)
}

/// File cài đặt có giá trị giống đường dẫn sang máy khác, hoặc có file kèm theo. Thà nhận thừa: chỉ để repo thường khỏi phải
/// chạy thêm một lệnh Git mỗi lần xem.
fn leads_out(config: &str) -> bool {
    // Dấu ngoặc kép nằm đâu cũng được, còn dấu \ cuối dòng thì nối dòng sau vào.
    let config = config.replace('"', "").replace("\\\r\n", "").replace("\\\n", "").to_lowercase();
    let odd = |value: &str| value.trim_start().starts_with(['/', '\\', ':', '%']);
    config.contains("include") || config.split('=').skip(1).any(odd)
}

/// Các cài đặt trỏ sang máy khác, trong file này và những file nó kèm theo. Git cũng chỉ theo tới 10 lớp.
fn far_settings(file: &Path, depth: u8, list: &mut Vec<String>) -> Result<(), String> {
    if depth > 10 || !leads_out(&text(file.into())) {
        return Ok(());
    }
    let out = git_global().args(["config", "--list", "-z", "--file"]).args([file]).ok()?;
    for entry in out.split('\0') {
        let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
        let include = key == "include.path" || (key.starts_with("includeif.") && key.ends_with(".path"));
        if far(value) || (include && !near(value)) {
            list.push(format!("{key} = {value}"));
        } else if include {
            far_settings(&file.with_file_name(value), depth + 1, list)?;
        }
    }
    Ok(())
}

/// Mỗi dòng là một cài đặt, một hook hoặc một chỗ khác trong .git, của repo rồi tới từng submodule vì `git status` chạy
/// cả cấu hình của submodule. Cấu hình chung của người dùng thì không tính.
/// `at` đứng đầu mọi dòng. Có chỗ dẫn ra ngoài mà chưa nằm trong `known` thì chỉ trả về những chỗ đó.
fn found(repo: &Path, at: &str, known: &[String]) -> Result<Vec<String>, String> {
    let mut list: Vec<_> = elsewhere(repo)?.iter().map(|line| format!("{at}{line}")).collect();
    if !all_known(&list, known) {
        return Ok(list);
    }
    // Thiếu file thì Git tự đi lấy về, bằng chương trình ghi trong cài đặt của repo.
    let ask =
        |args: &[&str]| git(repo).read_only().env("GIT_NO_LAZY_FETCH", "1").args(["-c", "core.fsmonitor=false"]).args(args).ok();
    let (config, dirs, index) = thread::scope(|s| {
        let dirs = ["--show-toplevel", "--git-dir", "--git-common-dir", "--git-path", "hooks"];
        let dirs = s.spawn(move || ask(&[&["rev-parse", "--path-format=absolute"][..], &dirs].concat()));
        let index = s.spawn(move || ask(&["ls-files", "-s", "-z"]));
        let config = ask(&["config", "--includes", "--show-scope", "--list", "-z"]);
        (config, dirs.join().unwrap(), index.join().unwrap())
    });
    let (config, dirs, index) = (config?, dirs?, index?);
    let [top, own, common, used] = dirs.lines().map(Path::new).collect::<Vec<_>>()[..] else { return Err(dirs) };

    let mut fields = config.split('\0');
    let mut entries = Vec::new();
    while let (Some(scope), Some(entry)) = (fields.next(), fields.next()) {
        let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
        entries.push((["local", "worktree"].contains(&scope), key, value));
    }
    let mut remotes: Vec<_> = entries.iter().filter_map(|(_, k, _)| k.strip_prefix("remote.")?.strip_suffix(".url")).collect();
    // Hai tên không đọc được trông giống nhau nhưng có thể là hai tên khác nhau.
    remotes.retain(|name| !name.contains('\u{fffd}'));
    // Submodule nào cũng có core.worktree, trỏ về đúng chỗ của nó.
    let moved = fs::canonicalize(top).ok() != fs::canonicalize(repo).ok();
    let mut own_hooks = false;
    for (_, key, value) in entries.iter().filter(|(local, ..)| *local) {
        own_hooks |= *key == "core.hookspath";
        let line = format!("{at}{key} = {value}");
        if (risky(key, value, &remotes) || (moved && *key == "core.worktree")) && !list.contains(&line) {
            list.push(line);
        }
    }

    // Thao tác đang dở: bấm Tiếp tục thì Git chạy các dòng `exec`, và chạy `git merge-<strategy>`.
    let todo = text(own.join("rebase-merge/git-rebase-todo"));
    let runs =
        |line: &&str| line.split_once([' ', '\t']).is_some_and(|(c, rest)| (c == "exec" || c == "x") && !ops::renames(rest));
    list.extend(todo.lines().map(str::trim).filter(runs).map(|l| format!("{at}.git/rebase-merge/git-rebase-todo = {l}")));
    for name in ["rebase-merge/strategy", "sequencer/opts"] {
        let paths = text(own.join(name));
        list.extend(paths.lines().filter(|l| l.contains(['/', '\\'])).map(|l| format!("{at}.git/{name} = {}", l.trim())));
    }

    // Hai thư mục sau là cách khai báo remote đời cũ, Git vẫn còn đọc.
    let mut hooks: Vec<_> =
        ["hooks", "remotes", "branches"].iter().flat_map(|d| files(&common.join(d), &format!(".git/{d}"))).collect();
    if used != common.join("hooks") && (own_hooks || used.starts_with(top)) {
        hooks.extend(files(used, &used.strip_prefix(top).unwrap_or(used).to_string_lossy()));
    }
    if !hooks.is_empty() {
        // Kèm mã nội dung để hook bị thay thì hỏi lại.
        let ids = git(repo).read_only().args(["hash-object", "--no-filters", "--"]).args(hooks.iter().map(|(p, _)| p)).ok()?;
        list.extend(hooks.iter().zip(ids.lines()).map(|((_, name), id)| format!("{at}{name} ({id})")));
    }

    let mut subs = Vec::new();
    // "./" là chính nó, khi .git của submodule hỏng và Git tìm ngược lên repo ngoài.
    for (info, name) in index.split('\0').filter_map(|e| e.split_once('\t')).filter(|(_, name)| *name != "./") {
        let sub = info.starts_with("160000 ");
        // Tên không đọc được thì không tìm ra thư mục của submodule để xem.
        if stray(name) || (sub && name.contains('\u{fffd}')) {
            list.push(format!("{at}.git/index = {name}"));
        } else if sub && top.join(name).join(".git").exists() {
            subs.push(name);
        }
    }
    let inner: Vec<_> = thread::scope(|s| {
        let all: Vec<_> =
            subs.iter().map(|name| s.spawn(move || found(&top.join(name), &format!("{at}{name}: "), known))).collect();
        all.into_iter().map(|t| t.join().unwrap()).collect()
    });
    for inner in inner {
        list.extend(inner?);
    }
    Ok(list)
}

/// Các file trong thư mục, trừ những hook mẫu Git tự để sẵn: (đường dẫn, tên để hiện).
fn files(dir: &Path, shown: &str) -> Vec<(PathBuf, String)> {
    let mut names: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name()).collect();
    names.retain(|n| !n.to_string_lossy().ends_with(".sample") && dir.join(n).is_file());
    names.sort();
    names.iter().map(|n| (dir.join(n), format!("{shown}/{}", n.to_string_lossy()))).collect()
}

/// Thư mục gốc của repo chứa `path`. Có chỗ dẫn ra ngoài thì chưa được chạy Git ở đó, phải hỏi người dùng đã.
pub fn root(path: &Path) -> Result<String, String> {
    if elsewhere(path)?.is_empty() {
        return Ok(git(path).read_only().args(["rev-parse", "--show-toplevel"]).ok()?.trim_end().to_string());
    }
    let top = path.ancestors().find(|dir| dir.join(".git").exists());
    Ok(top.ok_or("fatal: this operation must be run in a work tree")?.to_string_lossy().replace('\\', "/"))
}

/// Repo lồng bên trong có .git dẫn sang máy khác. Nó chưa được theo dõi thì `found` không thấy, mà `git status` vẫn đọc tới.
fn nested_away(root: &Path) -> Result<Option<String>, String> {
    let away = |line: &String| line.starts_with(".git") && line.split_once(" = ").is_some_and(|(_, to)| far(to));
    let mut dirs = vec![root.to_path_buf()];
    while let Some(dir) = dirs.pop() {
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            if !entry.file_name().eq_ignore_ascii_case(".git") {
                dirs.extend(entry.file_type().is_ok_and(|t| t.is_dir()).then(|| entry.path()));
            } else if dir != root && elsewhere(&dir)?.iter().any(away) {
                return Ok(Some(dir.strip_prefix(root).unwrap_or(&dir).to_string_lossy().replace('\\', "/")));
            }
        }
    }
    Ok(None)
}

/// Thêm repo chứa `path` vào danh sách nếu chưa có, và mở nó. `file` là repos.json. Trả về thư mục gốc.
pub fn open(file: &Path, path: &Path) -> Result<String, String> {
    let root = root(path)?;
    // Lệnh Git không tạo ra được những .git như vậy, chỉ có sẵn trong thư mục tải về, nên xem một lần lúc thêm là đủ.
    if !repos::load(file)?.repos.contains(&root)
        && let Some(nested) = nested_away(Path::new(&root))?
    {
        return Err(format!("POINTS_AWAY\t{nested}"));
    }
    repos::update(file, |list| list.open(&root))?;
    Ok(root)
}

/// Mã của một dòng. Chỉ cất mã, vì trong dòng có thể có token.
fn id(line: &str) -> String {
    Sha256::digest(line).iter().map(|b| format!("{b:02x}")).collect()
}

fn all_known(list: &[String], known: &[String]) -> bool {
    list.iter().all(|line| known.contains(&id(line)))
}

/// Những thứ cần hỏi trước khi mở repo; trống nếu không có gì hoặc người dùng đã tin đúng những thứ này.
pub fn risks(repo: &Path, trusted: &BTreeMap<String, Vec<String>>) -> Result<Vec<String>, String> {
    let known = trusted.get(&*repo.to_string_lossy()).map_or(&[][..], |ids| ids);
    let list = found(repo, "", known)?;
    Ok(if all_known(&list, known) { vec![] } else { list })
}

/// Chỉ tin đúng những gì người dùng đã thấy trên màn hình. `file` là repos.json.
pub fn trust(file: &Path, repo: &Path, shown: &[String]) -> Result<(), String> {
    let ids = shown.iter().map(|line| id(line)).collect();
    repos::update(file, |list| drop(list.trusted.insert(repo.to_string_lossy().into(), ids))).map(drop)
}

/// Một lần xem: repo nào, bắt đầu lúc nào, kết quả.
type Look = (PathBuf, Instant, Result<(), String>);

/// Chốt chặn trước mọi lệnh đụng tới repo. Nhớ lần xem gần nhất.
#[derive(Default)]
pub struct Gate(Mutex<Option<Look>>);

impl Gate {
    /// Các lệnh của một đợt làm mới tới cùng lúc nên dùng chung một lần xem, miễn là lần đó bắt đầu sau khi lệnh tới.
    pub fn check(&self, file: &Path, repo: &Path) -> Result<(), String> {
        let asked = Instant::now();
        let mut last = self.0.lock().unwrap();
        if let Some((_, _, result)) = last.as_ref().filter(|(seen, began, _)| seen == repo && *began > asked) {
            return result.clone();
        }
        // Chờ các lệnh đi cùng tới đủ, không thì chúng phải xem thêm một lần nữa.
        thread::sleep(Duration::from_millis(5));
        let began = Instant::now();
        let look = || {
            let list = repos::load(file)?;
            if !list.repos.iter().any(|r| Path::new(r) == repo) {
                return Err("UNKNOWN_REPO".into());
            }
            if risks(repo, &list.trusted)?.is_empty() { Ok(()) } else { Err("UNTRUSTED".into()) }
        };
        let result = look();
        *last = Some((repo.into(), began, result.clone()));
        result
    }
}
