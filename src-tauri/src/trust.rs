//! Repo tải về dạng ZIP có thể mang sẵn .git/config và hook của người khác, Git sẽ chạy chương trình ghi trong đó
//! ngay ở lệnh `git status` đầu tiên. Nên phải xem trước, chỉ bằng những lệnh Git không chạy gì theo cấu hình.

use crate::{git::git, repos};
use std::{collections::BTreeMap, fs, path::Path};

/// Phần cuối của tên các cài đặt chứa lệnh, hoặc nới lỏng việc chặn lệnh.
const RUNS: [&str; 25] = [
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
/// Làm lộ đăng nhập: bỏ kiểm tra chứng chỉ của máy chủ.
const LEAKS: [&str; 3] = ["sslverify", "sslcainfo", "sslcapath"];

fn risky(key: &str, value: &str) -> bool {
    let last = key.rsplit('.').next().unwrap_or_default();
    match last {
        // Git có sẵn trình theo dõi file riêng, bật bằng true.
        "fsmonitor" => !["", "true", "false", "yes", "no", "on", "off", "1", "0"].contains(&value.to_lowercase().as_str()),
        "update" => value.starts_with('!'),
        // Cả trình đăng nhập lẫn chỗ cất mật khẩu đều nằm ở đây.
        _ if key.starts_with("credential.") => last != "username",
        _ => RUNS.contains(&last) || LEAKS.contains(&last),
    }
}

/// Mỗi dòng là một cài đặt hoặc một hook. Cấu hình chung của người dùng thì không tính.
fn found(repo: &Path) -> Result<Vec<String>, String> {
    let out = git(repo).read_only().args(["config", "--includes", "--show-scope", "--list", "-z"]).ok()?;
    let mut fields = out.split('\0');
    let mut list = Vec::new();
    while let (Some(scope), Some(entry)) = (fields.next(), fields.next()) {
        let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
        if ["local", "worktree"].contains(&scope) && risky(key, value) {
            list.push(format!("{key} = {value}"));
        }
    }

    let dir = git(repo).read_only().args(["rev-parse", "--path-format=absolute", "--git-common-dir"]).ok()?;
    let hooks = Path::new(dir.trim_end()).join("hooks");
    let mut names: Vec<_> = fs::read_dir(&hooks).into_iter().flatten().flatten().map(|e| e.file_name()).collect();
    names.retain(|n| !n.to_string_lossy().ends_with(".sample") && hooks.join(n).is_file());
    names.sort();
    if !names.is_empty() {
        // Kèm mã nội dung để hook bị thay thì hỏi lại.
        let paths = names.iter().map(|n| hooks.join(n));
        let ids = git(repo).read_only().args(["hash-object", "--no-filters", "--"]).args(paths).ok()?;
        list.extend(names.iter().zip(ids.lines()).map(|(n, id)| format!(".git/hooks/{} ({})", n.to_string_lossy(), &id[..12])));
    }
    Ok(list)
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
