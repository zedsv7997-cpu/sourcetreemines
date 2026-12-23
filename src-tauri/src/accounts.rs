//! Mỗi repo gắn một tài khoản GitHub. Token do Git Credential Manager giữ; ở đây chỉ có tên tài khoản.

use crate::git::{Running, git, git_global};
use serde::Serialize;
use std::path::Path;

pub const KEY: &str = "credential.https://github.com.username";

#[derive(Serialize, Debug, PartialEq)]
pub struct Account {
    /// Repo có remote https://github.com nên cần biết dùng tài khoản nào.
    pub needed: bool,
    pub username: Option<String>,
}

/// Tên GitHub dài tối đa 39 ký tự, nên token (từ 40 ký tự) không lọt qua.
pub fn check_username(name: &str) -> Result<(), String> {
    let ok = (1..=39).contains(&name.len())
        && !name.starts_with('-')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok { Ok(()) } else { Err("Tên tài khoản không hợp lệ".into()) }
}

/// Các remote https://github.com của repo: (tên remote, phần tài khoản ghi sẵn trong URL).
fn github_remotes(repo: &Path) -> Result<Vec<(String, Option<String>)>, String> {
    // Mã thoát 1 nghĩa là không có remote nào.
    let out = git(repo).read_only().args(["config", "-z", "--get-regexp", r"^remote\..*\.url$"]).run()?;
    let out = String::from_utf8_lossy(&out.stdout).into_owned();
    let remote = |rec: &str| {
        let (key, url) = rec.split_once('\n')?;
        let name = key.strip_prefix("remote.")?.strip_suffix(".url")?;
        let (scheme, rest) = url.split_once("://")?;
        let host = rest.split('/').next()?;
        let (user, host) = host.rsplit_once('@').map_or((None, host), |(u, h)| (Some(u), h));
        let github = scheme.eq_ignore_ascii_case("https") && host.eq_ignore_ascii_case("github.com");
        let user = user.map(|u| u.split(':').next().unwrap_or_default().to_string());
        github.then(|| (name.to_string(), user))
    };
    Ok(out.split('\0').filter_map(remote).collect())
}

pub fn account(repo: &Path) -> Result<Account, String> {
    let remotes = github_remotes(repo)?;
    if remotes.is_empty() {
        return Ok(Account { needed: false, username: None });
    }
    let in_url = remotes.into_iter().find_map(|(_, user)| user).map(|user| match check_username(&user) {
        Ok(()) => user,
        Err(_) => "(ghi trong URL)".into(),
    });
    let saved = git(repo).read_only().args(["config", "--get", KEY]).run()?;
    let saved = String::from_utf8_lossy(&saved.stdout).trim().to_string();
    Ok(Account { needed: true, username: in_url.or((!saved.is_empty()).then_some(saved)) })
}

pub fn accounts() -> Result<Vec<String>, String> {
    let out = git_global().args(["credential-manager", "github", "list"]).ok()?;
    Ok(out.lines().map(str::trim).filter(|l| check_username(l).is_ok()).map(String::from).collect())
}

pub fn login(r: &Running) -> Result<(), String> {
    git_global().args(["credential-manager", "github", "login", "--web"]).running(r).ok().map(drop)
}

/// Thử kết nối trước, được mới lưu vào cấu hình của repo.
pub fn set_account(repo: &Path, username: &str, r: &Running) -> Result<(), String> {
    check_username(username)?;
    let remotes = github_remotes(repo)?;
    let remote = remotes.iter().find(|(n, _)| n == "origin").or(remotes.first());
    let (remote, _) = remote.ok_or("Repo này không có remote https://github.com")?;
    git(repo)
        .args(["-c", &format!("{KEY}={username}"), "ls-remote", "--heads", "--", remote])
        .env("GCM_INTERACTIVE", "never")
        .running(r)
        .ok()?;
    git(repo).args(["config", "--local", "--replace-all", KEY, username]).ok().map(drop)
}

/// Lỗi có vẻ do dùng sai tài khoản.
pub fn hint(error: &str) -> bool {
    let e = error.to_lowercase();
    e.contains("repository not found")
        || e.contains("error: 403")
        || (e.contains("permission to") && e.contains("denied"))
        || e.contains("could not read username")
}
