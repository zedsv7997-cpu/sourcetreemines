//! Mỗi repo gắn một tài khoản GitHub; GitLab thì cả máy chỉ có một tài khoản, vì trình đăng nhập lưu chung một tên.
//! Token do Git Credential Manager giữ; ở đây chỉ có tên tài khoản.
//! App chỉ biết những tài khoản người dùng tự thêm, dù Windows còn giữ đăng nhập của tài khoản khác.

use crate::{
    git::{Cmd, Running, git, git_global},
    ops,
    read::{Config, config, identity, value},
    repos::{self, Nickname, Repos},
    trust, update,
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
    /// Chỉ tài khoản GitHub mới cần.
    pub nickname: Option<String>,
}

/// Tên GitHub dài tối đa 39 ký tự, nên token (từ 40 ký tự) không lọt qua.
pub fn check_username(name: &str) -> Result<(), String> {
    let ok = (1..=39).contains(&name.len())
        && !name.starts_with('-')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok { Ok(()) } else { Err("BAD_ACCOUNT".into()) }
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

/// Có remote gửi lên GitHub, bằng https hay SSH. Người có nhiều khóa SSH thường đặt tên riêng cho máy chủ trong ~/.ssh/config,
/// như `github-work` hay `github.com-work`.
fn uses_github(config: &Config) -> bool {
    let alias = |url: &str| {
        let host = host(url).to_ascii_lowercase();
        host.starts_with("github.com-") || (host.contains("github") && !host.contains('.'))
    };
    let remote = |key: &str| key.starts_with("remote.") && (key.ends_with(".url") || key.ends_with(".pushurl"));
    config.iter().any(|(key, url)| remote(key) && (on_github(url) || alias(url)))
}

/// Các remote https của máy chủ `at` trong đó: (tên remote, phần tài khoản ghi sẵn trong URL).
fn remotes_at(at: &str, config: &Config) -> Vec<(String, Option<String>)> {
    let remote = |(key, url): &(String, String)| {
        let name = key.strip_prefix("remote.")?.strip_suffix(".url")?;
        let (scheme, rest) = url.split_once("://")?;
        let host = authority(rest);
        let (user, host) = host.rsplit_once('@').map_or((None, host), |(u, h)| (Some(u), h));
        let here = scheme.eq_ignore_ascii_case("https") && host.eq_ignore_ascii_case(at);
        let user = user.map(|u| u.split(':').next().unwrap_or_default().to_string());
        here.then(|| (name.to_string(), user))
    };
    config.iter().filter_map(remote).collect()
}

/// Có remote https://gitlab.com mà URL không chứa sẵn token.
fn needs_gitlab(config: &Config) -> bool {
    let bare: Vec<_> = config.iter().filter(|(_, url)| !ops::has_secret(url)).cloned().collect();
    !remotes_at(GITLAB, &bare).is_empty()
}

/// GitHub không phân biệt hoa thường trong tên tài khoản.
fn has(names: &[String], name: &str) -> bool {
    names.iter().any(|n| n.eq_ignore_ascii_case(name))
}

/// Tên ghi trong cấu hình mà người dùng chưa thêm vào app thì coi như chưa chọn.
fn saved(config: &Config, added: &[String]) -> Option<String> {
    value(config, KEY).filter(|name| has(added, name)).map(String::from)
}

pub fn account(config: &Config, added: &[String]) -> Account {
    let remotes = remotes_at("github.com", config);
    if remotes.is_empty() {
        let gitlab = needs_gitlab(config);
        let username = match gitlab {
            true => has(added, GITLAB).then(|| "GitLab".into()),
            // SSH đăng nhập bằng khóa, tài khoản chỉ để biết commit mang nickname nào.
            false => saved(config, added).filter(|_| uses_github(config)),
        };
        return Account { needed: gitlab, username, gitlab };
    }
    let in_url = remotes.into_iter().find_map(|(_, user)| user).map(|user| match check_username(&user) {
        Ok(()) => user,
        Err(_) => "(URL)".into(),
    });
    Account { needed: true, username: in_url.or_else(|| saved(config, added)), gitlab: false }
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

pub fn list(list: &Repos) -> Result<Vec<Added>, String> {
    let added = &list.accounts;
    let windows = if added.iter().any(|n| n != GITLAB) { in_windows()? } else { vec![] };
    let signed_in = |n: &String| if n == GITLAB { gitlab_signed_in() } else { Ok(has(&windows, n)) };
    let nickname = |n: &String| list.nicknames.get(&n.to_ascii_lowercase()).map(|nick| nick.name.clone());
    added.iter().map(|n| Ok(Added { name: n.clone(), signed_in: signed_in(n)?, nickname: nickname(n) })).collect()
}

/// Có ít nhất một tài khoản dùng được, là điều kiện để thêm repo.
pub fn any_signed_in(added: &[String]) -> Result<bool, String> {
    let github = added.iter().any(|n| n != GITLAB) && in_windows()?.iter().any(|n| has(added, n));
    Ok(github || (has(added, GITLAB) && gitlab_signed_in()?))
}

/// Nơi repo cần mà chưa đăng nhập được: "github", "gitlab", hoặc None nếu dùng mạng được ngay.
pub fn missing(repo: &Path, added: &[String]) -> Result<Option<&'static str>, String> {
    let config = config(repo)?;
    let Account { needed, username, gitlab, .. } = account(&config, added);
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
    let lacking = needs_gitlab(&config) && !(has(added, GITLAB) && gitlab_signed_in()?);
    Ok(lacking.then_some("gitlab"))
}

fn remember(file: &Path, name: &str) -> Result<(), String> {
    let add = |list: &mut Repos| {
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
    let drop_it = |list: &mut Repos| {
        list.accounts.retain(|n| n != name);
        list.nicknames.remove(&name.to_ascii_lowercase());
    };
    repos::update(file, drop_it).map(drop)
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
    let config = config(repo)?;
    let remotes = remotes_at("github.com", &config);
    if let Some((remote, _)) = remotes.iter().find(|(n, _)| n == "origin").or(remotes.first()) {
        git(repo)
            .args(["-c", &format!("{KEY}={username}"), "ls-remote", "--heads", "--", remote])
            .env("GCM_INTERACTIVE", "never")
            .running(r)
            .ok()?;
    } else if !uses_github(&config) {
        return Err("NOT_GITHUB".into());
    }
    git(repo).args(["config", "--local", "--replace-all", KEY, username]).ok().map(drop)
}

/// Nickname không được là địa chỉ email, và phải còn chữ sau khi Git bỏ các dấu ở hai đầu.
pub fn check_nickname(name: &str) -> Result<(), String> {
    let letter = |c: char| !c.is_whitespace() && !c.is_ascii_punctuation();
    let ok = name.contains(letter) && !name.contains(['@', '<', '>']) && !name.contains(char::is_control);
    if ok { Ok(()) } else { Err("BAD_NICKNAME".into()) }
}

/// Địa chỉ ẩn của tài khoản. GitHub vẫn biết commit là của ai, còn email thật thì không ai thấy.
/// `user` là câu trả lời của GitHub về tài khoản đó.
pub fn hidden_email(account: &str, user: &[u8]) -> Result<String, String> {
    let user: serde_json::Value = serde_json::from_slice(user).map_err(|e| format!("NICKNAME_FAILED\t{e}"))?;
    let id = user["id"].as_u64().ok_or("NICKNAME_FAILED\t")?;
    Ok(format!("{id}+{account}@users.noreply.github.com"))
}

/// Hỏi GitHub số của tài khoản, chỉ gửi đi tên tài khoản.
pub async fn nickname(account: &str, name: &str) -> Result<Nickname, String> {
    check_username(account)?;
    let name = name.trim().to_string();
    check_nickname(&name)?;
    let email = match update::get(&format!("https://api.github.com/users/{account}"), 15).await {
        Ok(user) => hidden_email(account, &user)?,
        // Tài khoản do công ty quản lý không có trang công khai nên không hỏi được số.
        Err(e) if e.status().is_some_and(|s| s == 404) => format!("{account}@users.noreply.github.com"),
        Err(e) => return Err(format!("NICKNAME_FAILED\t{e}")),
    };
    Ok(Nickname { name, email })
}

/// Nhớ nickname rồi ghi luôn vào các repo trong danh sách đang dùng tài khoản đó.
pub fn set_nickname(file: &Path, account: &str, nickname: Nickname) -> Result<(), String> {
    let list = repos::update(file, |list| drop(list.nicknames.insert(account.to_ascii_lowercase(), nickname)))?;
    for repo in list.repos.iter().map(Path::new) {
        // Repo đã mất thư mục, chưa được tin hoặc chưa chọn tài khoản thì bỏ qua: tới lúc commit app xem lại.
        if trust::risks(repo, &list.trusted).is_ok_and(|risks| risks.is_empty()) {
            let _ = write_nickname(repo, &list);
        }
    }
    Ok(())
}

/// Nickname mà commit ở repo này phải mang, None nếu repo không gửi lên GitHub.
pub fn signer<'a>(config: &Config, list: &'a Repos) -> Result<Option<&'a Nickname>, String> {
    if !uses_github(config) {
        return Ok(None);
    }
    let Account { username, gitlab, .. } = account(config, &list.accounts);
    // URL chứa token thì không rõ là tài khoản nào, nên theo tài khoản đã chọn.
    let known = username.filter(|name| !gitlab && check_username(name).is_ok());
    let name = known.or_else(|| saved(config, &list.accounts)).ok_or("NO_ACCOUNT")?;
    list.nicknames.get(&name.to_ascii_lowercase()).map(Some).ok_or_else(|| format!("NO_NICKNAME\t{name}"))
}

fn put(repo: &Path, Nickname { name, email }: &Nickname) -> Result<(), String> {
    let set = |(key, value)| git(repo).args(["config", "--local", "--replace-all", key, value]).ok().map(drop);
    [("user.name", name.as_str()), ("user.email", email)].into_iter().try_for_each(set)
}

/// Ghi vào cấu hình của repo, nên commit bằng Git ở terminal cũng mang nickname.
pub fn write_nickname(repo: &Path, list: &Repos) -> Result<(), String> {
    signer(&config(repo)?, list)?.map_or(Ok(()), |nickname| put(repo, nickname))
}

/// Gọi trước mỗi lệnh tạo commit hoặc đưa commit lên. Repo đang mang đúng nickname thì không ghi gì.
pub fn ensure_nickname(repo: &Path, list: &Repos) -> Result<(), String> {
    let config = config(repo)?;
    match signer(&config, list)? {
        Some(nickname) if identity(&config) != nickname.to_string() => put(repo, nickname),
        _ => Ok(()),
    }
}
