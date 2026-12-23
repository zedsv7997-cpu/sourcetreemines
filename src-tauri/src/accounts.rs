//! Mỗi repo gắn một tài khoản GitHub. Token do Git Credential Manager giữ; ở đây chỉ có tên tài khoản.
//! App chỉ biết những tài khoản người dùng tự thêm, dù Windows còn giữ đăng nhập của tài khoản khác.

use crate::{
    git::{Cmd, Running, git, git_global},
    repos,
};
use serde::Serialize;
use std::path::Path;

pub const KEY: &str = "credential.https://github.com.username";
/// Thiếu đăng nhập GitHub thì báo lỗi, không bật cửa sổ hỏi. Máy chủ khác vẫn hỏi như thường.
pub const NO_PROMPT: &str = "credential.https://github.com.interactive=never";

pub fn no_prompt<'a>(repo: &Path) -> Cmd<'a> {
    git(repo).args(["-c", NO_PROMPT])
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Account {
    /// Repo có remote https://github.com nên cần biết dùng tài khoản nào.
    pub needed: bool,
    pub username: Option<String>,
    /// Mọi remote đều ở github.com, kể cả qua SSH, nên giao diện gọi thẳng tên GitHub.
    pub github: bool,
}

/// Tài khoản người dùng đã thêm vào app.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    pub name: String,
    /// Windows còn giữ đăng nhập của nó.
    pub signed_in: bool,
}

/// Tên GitHub dài tối đa 39 ký tự, nên token (từ 40 ký tự) không lọt qua.
pub fn check_username(name: &str) -> Result<(), String> {
    let ok = (1..=39).contains(&name.len())
        && !name.starts_with('-')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok { Ok(()) } else { Err("BAD_ACCOUNT".into()) }
}

/// Tài khoản đã lưu và mọi địa chỉ remote của repo, kể cả địa chỉ riêng để push: (khóa trong cấu hình, giá trị).
fn config(repo: &Path) -> Result<Vec<(String, String)>, String> {
    let keys = format!(r"^({}|remote\..*\.(push)?url)$", KEY.replace('.', r"\."));
    // Mã thoát 1 nghĩa là không có khóa nào.
    let out = git(repo).read_only().args(["config", "-z", "--get-regexp", &keys]).run()?;
    let out = String::from_utf8_lossy(&out.stdout);
    Ok(out.split('\0').filter_map(|rec| rec.split_once('\n')).map(|(key, url)| (key.into(), url.into())).collect())
}

/// URL trỏ tới GitHub, cả dạng https://github.com/… lẫn dạng git@github.com:….
fn on_github(url: &str) -> bool {
    let host = url.split_once("://").map_or(url, |(_, rest)| rest).split('/').next().unwrap_or_default();
    let host = host.rsplit('@').next().unwrap_or_default().split(':').next().unwrap_or_default();
    ["github.com", "ssh.github.com"].iter().any(|h| host.eq_ignore_ascii_case(h))
}

/// Các remote https://github.com trong đó: (tên remote, phần tài khoản ghi sẵn trong URL).
fn github_remotes(urls: &[(String, String)]) -> Vec<(String, Option<String>)> {
    let remote = |(key, url): &(String, String)| {
        let name = key.strip_prefix("remote.")?.strip_suffix(".url")?;
        let (scheme, rest) = url.split_once("://")?;
        let host = rest.split('/').next()?;
        let (user, host) = host.rsplit_once('@').map_or((None, host), |(u, h)| (Some(u), h));
        let github = scheme.eq_ignore_ascii_case("https") && host.eq_ignore_ascii_case("github.com");
        let user = user.map(|u| u.split(':').next().unwrap_or_default().to_string());
        github.then(|| (name.to_string(), user))
    };
    urls.iter().filter_map(remote).collect()
}

/// GitHub không phân biệt hoa thường trong tên tài khoản.
fn has(names: &[String], name: &str) -> bool {
    names.iter().any(|n| n.eq_ignore_ascii_case(name))
}

/// Tên ghi trong cấu hình mà người dùng chưa thêm vào app thì coi như chưa chọn.
pub fn account(repo: &Path, added: &[String]) -> Result<Account, String> {
    let (saved, urls): (Vec<_>, Vec<_>) = config(repo)?.into_iter().partition(|(key, _)| key == KEY);
    let github = !urls.is_empty() && urls.iter().all(|(_, url)| on_github(url));
    let remotes = github_remotes(&urls);
    if remotes.is_empty() {
        return Ok(Account { needed: false, username: None, github });
    }
    let in_url = remotes.into_iter().find_map(|(_, user)| user).map(|user| match check_username(&user) {
        Ok(()) => user,
        Err(_) => "(URL)".into(),
    });
    // Có ở nhiều nơi thì Git dùng giá trị cuối.
    let saved = saved.into_iter().next_back().map(|(_, name)| name).filter(|name| has(added, name));
    Ok(Account { needed: true, username: in_url.or(saved), github })
}

/// Mọi tài khoản GitHub mà Windows đang giữ đăng nhập.
pub fn in_windows() -> Result<Vec<String>, String> {
    let out = git_global().args(["credential-manager", "github", "list"]).ok()?;
    Ok(out.lines().map(str::trim).filter(|l| check_username(l).is_ok()).map(String::from).collect())
}

pub fn list(added: &[String]) -> Result<Vec<Added>, String> {
    if added.is_empty() {
        return Ok(vec![]);
    }
    let windows = in_windows()?;
    Ok(added.iter().map(|n| Added { name: n.clone(), signed_in: has(&windows, n) }).collect())
}

/// Repo dùng được mạng ngay: không cần tài khoản GitHub, hoặc tài khoản của nó vẫn còn đăng nhập.
pub fn ready(repo: &Path, added: &[String]) -> Result<bool, String> {
    let Account { needed, username, .. } = account(repo, added)?;
    match username {
        _ if !needed => Ok(true),
        None => Ok(false),
        // URL chứa sẵn token.
        Some(name) if check_username(&name).is_err() => Ok(true),
        Some(name) => Ok(has(&in_windows()?, &name)),
    }
}

/// Thêm một tài khoản đã đăng nhập sẵn trong Windows. `file` là repos.json.
pub fn add(file: &Path, name: &str) -> Result<(), String> {
    if !has(&in_windows()?, name) {
        return Err(format!("SIGNED_OUT\t{name}"));
    }
    let mut list = repos::load(file)?;
    if !has(&list.accounts, name) {
        list.accounts.push(name.into());
    }
    repos::save(file, &list)
}

/// Chỉ gỡ khỏi app, Windows vẫn giữ đăng nhập cho các app khác.
pub fn remove(file: &Path, name: &str) -> Result<(), String> {
    let mut list = repos::load(file)?;
    list.accounts.retain(|n| n != name);
    repos::save(file, &list)
}

/// Đăng nhập trên trình duyệt rồi thêm vào app. Trả về các tên mới; trống nếu Windows đã có sẵn tài khoản đó.
pub fn login(file: &Path, r: &Running) -> Result<Vec<String>, String> {
    let before = in_windows()?;
    git_global().args(["credential-manager", "github", "login", "--web"]).running(r).ok()?;
    let new: Vec<_> = in_windows()?.into_iter().filter(|n| !has(&before, n)).collect();
    new.iter().try_for_each(|n| add(file, n))?;
    Ok(new)
}

/// Thử kết nối trước, được mới lưu vào cấu hình của repo.
pub fn set_account(repo: &Path, username: &str, r: &Running) -> Result<(), String> {
    check_username(username)?;
    let remotes = github_remotes(&config(repo)?);
    let remote = remotes.iter().find(|(n, _)| n == "origin").or(remotes.first());
    let (remote, _) = remote.ok_or("NOT_GITHUB")?;
    git(repo)
        .args(["-c", &format!("{KEY}={username}"), "ls-remote", "--heads", "--", remote])
        .env("GCM_INTERACTIVE", "never")
        .running(r)
        .ok()?;
    git(repo).args(["config", "--local", "--replace-all", KEY, username]).ok().map(drop)
}
