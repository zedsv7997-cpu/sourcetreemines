//! Repo tải về dạng ZIP có thể mang sẵn .git/config và hook của người khác, Git sẽ chạy chương trình ghi trong đó
//! ngay ở lệnh `git status` đầu tiên. Nên phải xem trước, chỉ bằng những lệnh Git không chạy gì theo cấu hình.

use crate::{accounts::on_github, git::git, repos};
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
/// Làm lộ đăng nhập hoặc code: bỏ kiểm tra chứng chỉ của máy chủ, chuyển sang máy chủ khác, gửi kèm hay lưu lại cookie.
const LEAKS: [&str; 11] = [
    "allowntlmauth",
    "cookiefile",
    "extraheader",
    "insteadof",
    "proxy",
    "proxysslcainfo",
    "pushinsteadof",
    "savecookies",
    "sslcainfo",
    "sslcapath",
    "sslverify",
];

const BOOL: [&str; 9] = ["", "true", "false", "yes", "no", "on", "off", "1", "0"];

/// Remote là thư mục đi kèm repo hoặc ở máy khác, không phải máy chủ hay thư mục trên ổ đĩa máy này.
/// Gửi lên một thư mục thì Git chạy hook của thư mục đó.
fn folder(url: &str) -> bool {
    let drive = |p: &str| matches!(p.as_bytes(), [d, b':', b'/' | b'\\', ..] if d.is_ascii_alphabetic());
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
    let flag = BOOL.contains(&value.to_lowercase().as_str());
    // Đọc file ở máy khác là Windows gửi thông tin đăng nhập tới máy đó.
    if value.starts_with("//") || value.starts_with("\\\\") {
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
        // Git có sẵn trình theo dõi file riêng, bật bằng true.
        (_, "fsmonitor") | ("pager", _) => !flag,
        (_, "update") => value.starts_with('!'),
        // Cả trình đăng nhập lẫn chỗ cất mật khẩu đều nằm ở đây.
        ("credential", _) => last != "username",
        ("alias" | "sendemail", _) => true,
        _ => RUNS.contains(&last) || LEAKS.contains(&last),
    }
}

/// Mỗi dòng là một cài đặt hoặc một hook, của repo rồi tới từng submodule vì `git status` chạy cả cấu hình của submodule.
/// Cấu hình chung của người dùng thì không tính.
fn found(repo: &Path) -> Result<Vec<String>, String> {
    let ask = |args: &[&str]| git(repo).read_only().args(["-c", "core.fsmonitor=false"]).args(args).ok();
    let (config, dirs, index) = thread::scope(|s| {
        let dirs = ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--git-path", "hooks"];
        let dirs = s.spawn(move || ask(&dirs));
        let index = s.spawn(move || ask(&["ls-files", "-s", "-z"]));
        let config = ask(&["config", "--includes", "--show-scope", "--list", "-z"]);
        (config, dirs.join().unwrap(), index.join().unwrap())
    });
    let (config, dirs, index) = (config?, dirs?, index?);
    let [top, common, used] = dirs.lines().map(Path::new).collect::<Vec<_>>()[..] else { return Err(dirs) };

    let mut fields = config.split('\0');
    let mut entries = Vec::new();
    while let (Some(scope), Some(entry)) = (fields.next(), fields.next()) {
        let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
        entries.push((["local", "worktree"].contains(&scope), key, value));
    }
    let remotes: Vec<_> = entries.iter().filter_map(|(_, k, _)| k.strip_prefix("remote.")?.strip_suffix(".url")).collect();
    // Submodule nào cũng có core.worktree, trỏ về đúng chỗ của nó.
    let moved = fs::canonicalize(top).ok() != fs::canonicalize(repo).ok();
    let mut list = Vec::new();
    let mut own_hooks = false;
    for (_, key, value) in entries.iter().filter(|(local, ..)| *local) {
        own_hooks |= *key == "core.hookspath";
        if risky(key, value, &remotes) || (moved && *key == "core.worktree") {
            list.push(format!("{key} = {value}"));
        }
    }

    let mut hooks = files(&common.join("hooks"), ".git/hooks");
    if used != common.join("hooks") && (own_hooks || used.starts_with(top)) {
        hooks.extend(files(used, &used.strip_prefix(top).unwrap_or(used).to_string_lossy()));
    }
    if !hooks.is_empty() {
        // Kèm mã nội dung để hook bị thay thì hỏi lại.
        let ids = git(repo).read_only().args(["hash-object", "--no-filters", "--"]).args(hooks.iter().map(|(p, _)| p)).ok()?;
        list.extend(hooks.iter().zip(ids.lines()).map(|((_, name), id)| format!("{name} ({id})")));
    }

    // "./" là chính nó, khi .git của submodule hỏng và Git tìm ngược lên repo ngoài.
    let subs = index.split('\0').filter(|e| e.starts_with("160000 ")).filter_map(|e| Some(e.split_once('\t')?.1));
    let subs: Vec<_> = subs.filter(|name| *name != "./" && top.join(name).join(".git").exists()).collect();
    let inner: Vec<_> = thread::scope(|s| {
        let all: Vec<_> = subs.iter().map(|name| s.spawn(move || found(&top.join(name)))).collect();
        all.into_iter().map(|t| t.join().unwrap()).collect()
    });
    for (name, inner) in subs.iter().zip(inner) {
        list.extend(inner?.iter().map(|line| format!("{name}: {line}")));
    }
    Ok(list)
}

/// Các file Git có thể chạy làm hook trong thư mục: (đường dẫn, tên để hiện).
fn files(dir: &Path, shown: &str) -> Vec<(PathBuf, String)> {
    let mut names: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name()).collect();
    names.retain(|n| !n.to_string_lossy().ends_with(".sample") && dir.join(n).is_file());
    names.sort();
    names.iter().map(|n| (dir.join(n), format!("{shown}/{}", n.to_string_lossy()))).collect()
}

/// Những thứ cần hỏi trước khi mở repo; trống nếu không có gì hoặc người dùng đã tin đúng những thứ này.
pub fn risks(repo: &Path, trusted: &BTreeMap<String, Vec<String>>) -> Result<Vec<String>, String> {
    let list = found(repo)?;
    let known = trusted.get(&*repo.to_string_lossy()).is_some_and(|t| *t == list);
    Ok(if known { vec![] } else { list })
}

/// Chỉ tin đúng những gì người dùng đã thấy trên màn hình. `file` là repos.json.
pub fn trust(file: &Path, repo: &Path, shown: &[String]) -> Result<(), String> {
    let mut list = repos::load(file)?;
    list.trusted.insert(repo.to_string_lossy().into(), shown.to_vec());
    repos::save(file, &list)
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
