//! Mỗi repo gắn một tài khoản GitHub; GitLab thì cả máy chỉ có một tài khoản, vì trình đăng nhập lưu chung một tên.
//! Token do Git Credential Manager giữ; ở đây chỉ có tên tài khoản.
//! App chỉ biết những tài khoản người dùng tự thêm, dù Windows còn giữ đăng nhập của tài khoản khác.

use crate::{
    git::{Cmd, Running, git, git_global},
    ops, repos,
};
use serde::Serialize;
use std::path::Path;

pub const KEY: &str = "credential.https://github.com.username";
/// Tài khoản GitLab trong danh sách của app. Tên GitHub không có dấu chấm nên không trùng được.
pub const GITLAB: &str = "gitlab.com";
/// Thiếu đăng nhập GitHub, GitLab thì báo lỗi, không bật cửa sổ hỏi. Máy chủ khác vẫn hỏi như thường.
pub const NO_PROMPT: [&str; 4] =
    ["-c", "credential.https://github.com.interactive=never", "-c", "credential.https://gitlab.com.interactive=never"];

pub fn no_prompt<'a>(repo: &Path) -> Cmd<'a> {
    git(repo).args(NO_PROMPT)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Account {
    /// Repo có remote https://github.com hoặc https://gitlab.com nên cần đăng nhập.
    pub needed: bool,
    pub username: Option<String>,
    /// Chỉ cần tài khoản GitLab.
    pub gitlab: bool,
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

/// Phần tài-khoản@máy-chủ của địa chỉ. Có dấu mà Git coi là hết tên máy chủ thì bỏ trống: Git sẽ nối tới "evil" trong
/// https://evil#@github.com.
fn authority(rest: &str) -> &str {
    rest.split('/').next().filter(|a| !a.contains(['#', '?', '\\'])).unwrap_or_default()
}

/// Máy chủ mà Git sẽ nối tới. Không có `://` thì nó nằm trước dấu hai chấm đầu tiên, thiếu cả dấu đó thì địa chỉ là một thư mục.
pub fn host(url: &str) -> &str {
    let place = url.split_once("://").map_or_else(|| url.split_once(':').unwrap_or_default().0, |(_, rest)| rest);
    authority(place).rsplit('@').next().unwrap_or_default().split(':').next().unwrap_or_default()
}

/// URL trỏ tới GitHub, cả dạng https://github.com/… lẫn dạng git@github.com:….
pub fn on_github(url: &str) -> bool {
    ["github.com", "ssh.github.com"].iter().any(|h| host(url).eq_ignore_ascii_case(h))
}

/// Các remote https của máy chủ `at` trong đó: (tên remote, phần tài khoản ghi sẵn trong URL).
fn remotes_at(at: &str, urls: &[(String, String)]) -> Vec<(String, Option<String>)> {
    let remote = |(key, url): &(String, String)| {
        let name = key.strip_prefix("remote.")?.strip_suffix(".url")?;
        let (scheme, rest) = url.split_once("://")?;
        let host = authority(rest);
        let (user, host) = host.rsplit_once('@').map_or((None, host), |(u, h)| (Some(u), h));
        let here = scheme.eq_ignore_ascii_case("https") && host.eq_ignore_ascii_case(at);
        let user = user.map(|u| u.split(':').next().unwrap_or_default().to_string());
        here.then(|| (name.to_string(), user))
    };
    urls.iter().filter_map(remote).collect()
}

/// Có remote https://gitlab.com mà URL không chứa sẵn token.
fn needs_gitlab(urls: &[(String, String)]) -> bool {
    let bare: Vec<_> = urls.iter().filter(|(_, url)| !ops::has_secret(url)).cloned().collect();
    !remotes_at(GITLAB, &bare).is_empty()
}

/// GitHub không phân biệt hoa thường trong tên tài khoản.
fn has(names: &[String], name: &str) -> bool {
    names.iter().any(|n| n.eq_ignore_ascii_case(name))
}

/// Tên ghi trong cấu hình mà người dùng chưa thêm vào app thì coi như chưa chọn.
pub fn account(repo: &Path, added: &[String]) -> Result<Account, String> {
    let (saved, urls): (Vec<_>, Vec<_>) = config(repo)?.into_iter().partition(|(key, _)| key == KEY);
    let remotes = remotes_at("github.com", &urls);
    if remotes.is_empty() {
        let gitlab = needs_gitlab(&urls);
        let username = (gitlab && has(added, GITLAB)).then(|| "GitLab".into());
        return Ok(Account { needed: gitlab, username, gitlab });
    }
    let in_url = remotes.into_iter().find_map(|(_, user)| user).map(|user| match check_username(&user) {
        Ok(()) => user,
        Err(_) => "(URL)".into(),
    });
    // Có ở nhiều nơi thì Git dùng giá trị cuối.
    let saved = saved.into_iter().next_back().map(|(_, name)| name).filter(|name| has(added, name));
    Ok(Account { needed: true, username: in_url.or(saved), gitlab: false })
}

/// Mọi tài khoản GitHub mà Windows đang giữ đăng nhập.
pub fn in_windows() -> Result<Vec<String>, String> {
    let out = git_global().args(["credential-manager", "github", "list"]).ok()?;
    Ok(out.lines().map(str::trim).filter(|l| check_username(l).is_ok()).map(String::from).collect())
}

const ASK_GITLAB: &str = "protocol=https\nhost=gitlab.com\n\n";

/// Trình đăng nhập hỏi lại GitLab xem token còn dùng được không. Token bị bỏ đi ngay, app không đọc.
fn gitlab_signed_in() -> Result<bool, String> {
    let ask = git_global().args(NO_PROMPT).args(["-c", "alias.treemine=!git credential fill >/dev/null", "treemine"]);
    Ok(ask.stdin(ASK_GITLAB.into()).run()?.code == 0)
}

pub fn list(added: &[String]) -> Result<Vec<Added>, String> {
    let windows = if added.iter().any(|n| n != GITLAB) { in_windows()? } else { vec![] };
    let signed_in = |n: &String| if n == GITLAB { gitlab_signed_in() } else { Ok(has(&windows, n)) };
    added.iter().map(|n| Ok(Added { name: n.clone(), signed_in: signed_in(n)? })).collect()
}

/// Có ít nhất một tài khoản dùng được, là điều kiện để thêm repo.
pub fn any_signed_in(added: &[String]) -> Result<bool, String> {
    let github = added.iter().any(|n| n != GITLAB) && in_windows()?.iter().any(|n| has(added, n));
    Ok(github || (has(added, GITLAB) && gitlab_signed_in()?))
}

/// Nơi repo cần mà chưa đăng nhập được: "github", "gitlab", hoặc None nếu dùng mạng được ngay.
pub fn missing(repo: &Path, added: &[String]) -> Result<Option<&'static str>, String> {
    let Account { needed, username, gitlab, .. } = account(repo, added)?;
    if needed && !gitlab {
        let ok = match username {
            None => false,
            // URL chứa sẵn token.
            Some(name) if check_username(&name).is_err() => true,
            Some(name) => has(&in_windows()?, &name),
        };
        if !ok {
            return Ok(Some("github"));
        }
    }
    let lacking = needs_gitlab(&config(repo)?) && !(has(added, GITLAB) && gitlab_signed_in()?);
    Ok(lacking.then_some("gitlab"))
}

fn remember(file: &Path, name: &str) -> Result<(), String> {
    let add = |list: &mut repos::Repos| {
        if !has(&list.accounts, name) {
            list.accounts.push(name.into());
        }
    };
    repos::update(file, add).map(drop)
}

/// Thêm một tài khoản đã đăng nhập sẵn trong Windows. `file` là repos.json.
pub fn add(file: &Path, name: &str) -> Result<(), String> {
    if !has(&in_windows()?, name) {
        return Err(format!("SIGNED_OUT\t{name}"));
    }
    remember(file, name)
}

/// Chỉ gỡ khỏi app, Windows vẫn giữ đăng nhập cho các app khác.
pub fn remove(file: &Path, name: &str) -> Result<(), String> {
    repos::update(file, |list| list.accounts.retain(|n| n != name)).map(drop)
}

/// Đăng nhập trên trình duyệt rồi thêm vào app. Trả về các tên mới; trống nếu Windows đã có sẵn tài khoản đó.
pub fn login(file: &Path, r: &Running) -> Result<Vec<String>, String> {
    let before = in_windows()?;
    git_global().args(["credential-manager", "github", "login", "--web"]).running(r).ok()?;
    let new: Vec<_> = in_windows()?.into_iter().filter(|n| !has(&before, n)).collect();
    new.iter().try_for_each(|n| add(file, n))?;
    Ok(new)
}

/// Windows đã có đăng nhập GitLab thì dùng luôn, chưa có thì mở trình duyệt. Token đi thẳng từ lệnh này sang lệnh kia.
pub fn login_gitlab(file: &Path, r: &Running) -> Result<(), String> {
    let modes = "credential.https://gitlab.com.gitLabAuthModes=browser";
    let save = "alias.treemine=!git credential fill | git credential approve";
    let login = git_global().args(["-c", modes, "-c", save, "treemine"]).stdin(ASK_GITLAB.into()).running(r).run()?;
    if !gitlab_signed_in()? {
        return Err(format!("LOGIN_FAILED\t{}", login.stderr));
    }
    remember(file, GITLAB)
}

/// Thử kết nối trước, được mới lưu vào cấu hình của repo.
pub fn set_account(repo: &Path, username: &str, r: &Running) -> Result<(), String> {
    check_username(username)?;
    let remotes = remotes_at("github.com", &config(repo)?);
    let remote = remotes.iter().find(|(n, _)| n == "origin").or(remotes.first());
    let (remote, _) = remote.ok_or("NOT_GITHUB")?;
    git(repo)
        .args(["-c", &format!("{KEY}={username}"), "ls-remote", "--heads", "--", remote])
        .env("GCM_INTERACTIVE", "never")
        .running(r)
        .ok()?;
    git(repo).args(["config", "--local", "--replace-all", KEY, username]).ok().map(drop)
}
