//! Submodule: một kho khác nằm trong kho này, kho ngoài chỉ ghi lại mã commit của nó.
//! .gitmodules đi theo code nên địa chỉ trong đó do người khác viết: không tới máy khác bằng đường dẫn mạng, không lấy từ thư
//! mục trên máy này, và commit nào cũng được xem trước khi chép ra đĩa, như khi clone.

use crate::{
    accounts::{self, no_prompt},
    git::{CANCELLED, Cmd, Running, git},
    ops, read,
    trust::{Again, far, stray},
};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};

type Done = Result<(), String>;

#[derive(Serialize, Debug, PartialEq)]
pub struct Submodule {
    pub path: String,
    /// Như trong .gitmodules, bỏ mật khẩu nếu có.
    pub url: String,
    /// Đã lấy về máy.
    pub open: bool,
}

#[derive(Default)]
struct Entry {
    name: String,
    path: String,
    url: String,
    /// Commit mà kho ngoài ghi.
    id: String,
    /// .gitmodules bảo để yên khi làm mọi submodule một lượt.
    skip: bool,
}

/// Các submodule có trong cả .gitmodules lẫn index.
fn entries(repo: &Path) -> Result<Vec<Entry>, String> {
    if !fs::symlink_metadata(repo.join(".gitmodules")).is_ok_and(|info| info.is_file()) {
        return Ok(vec![]);
    }
    let keys = r"^submodule\..*\.(path|url|update)$";
    let config = git(repo).read_only().args(["config", "-z", "--no-includes", "--file", ".gitmodules", "--get-regexp", keys]);
    let config = config.run()?;
    // Đang xung đột thì file này không đọc được, coi như không có.
    if config.code != 0 {
        return Ok(vec![]);
    }
    let mut found: BTreeMap<String, Entry> = BTreeMap::new();
    for (key, value) in String::from_utf8_lossy(&config.stdout).split('\0').filter_map(|entry| entry.split_once('\n')) {
        let Some((name, field)) = key.strip_prefix("submodule.").and_then(|key| key.rsplit_once('.')) else { continue };
        // Tên thành đường dẫn trong .git/modules.
        if stray(name) {
            continue;
        }
        let entry = found.entry(name.into()).or_insert_with(|| Entry { name: name.into(), ..Entry::default() });
        match field {
            "path" => entry.path = value.into(),
            "url" => entry.url = value.into(),
            _ => entry.skip = value == "none",
        }
    }
    let index = git(repo).read_only().args(["ls-files", "-s", "-z"]).ok()?;
    let recorded = |entry: &str| {
        let (info, path) = entry.split_once('\t')?;
        Some((path.to_string(), info.strip_prefix("160000 ")?.strip_suffix(" 0")?.to_string()))
    };
    let ids: BTreeMap<_, _> = index.split('\0').filter_map(recorded).collect();
    let mut list: Vec<_> = found.into_values().collect();
    list.retain_mut(|entry| ids.get(&entry.path).map(|id| entry.id = id.clone()).is_some());
    Ok(list)
}

pub fn list(repo: &Path) -> Result<Vec<Submodule>, String> {
    let shown =
        |s: Entry| Submodule { open: repo.join(&s.path).join(".git").exists(), url: ops::without_secret(&s.url), path: s.path };
    Ok(entries(repo)?.into_iter().map(shown).collect())
}

fn find(repo: &Path, path: &str) -> Result<Entry, String> {
    entries(repo)?.into_iter().find(|s| s.path == path).ok_or(format!("GONE\t{path}"))
}

/// Thư mục của submodule, không phải đường nối sang chỗ khác.
fn place(repo: &Path, path: &str) -> Result<PathBuf, String> {
    let dir = repo.join(path);
    if dir.is_symlink() || ops::linked(repo, path) { Err(format!("LINKED\t{path}")) } else { Ok(dir) }
}

fn setting(repo: &Path, key: &str) -> Result<Option<String>, String> {
    let out = git(repo).read_only().args(["config", "--get", key]).run()?;
    Ok((out.code == 0).then(|| String::from_utf8_lossy(&out.stdout).trim_end().to_string()))
}

/// Submodule dùng cùng tài khoản với kho ngoài.
fn clone_cmd<'a>(repo: &Path) -> Result<Cmd<'a>, String> {
    let user = setting(repo, accounts::KEY)?.map(|user| format!("{}={user}", accounts::KEY));
    Ok(ops::clone_cmd().args(user.iter().flat_map(|user| ["-c", user])))
}

fn submodule<'a>(repo: &Path, args: &[&str], path: &str) -> Cmd<'a> {
    no_prompt(repo).no_graph().args(["--literal-pathspecs", "submodule", "--quiet"]).args(args).args(["--", path])
}

/// Lấy commit về nếu chưa có, và xem trước những gì sắp được chép ra đĩa.
fn bring(dir: &Path, id: &str, r: &Running) -> Done {
    let has = || git(dir).read_only().args(["cat-file", "-e", &format!("{id}^{{commit}}")]).run().map(|out| out.code == 0);
    if !has()? {
        let remote = ops::default_remote(dir)?;
        let fetch = |what: &[&str]| {
            let cmd = no_prompt(dir).args(["fetch", "--no-recurse-submodules", "--", &remote]).args(what);
            cmd.running(r).ok().map(drop)
        };
        fetch(&[])?;
        // Commit này có khi không nằm ở nhánh nào, nên phải hỏi thẳng mã của nó.
        if !has()? {
            fetch(&[id])?;
        }
    }
    ops::check_trees(dir, [id])
}

fn go(dir: &Path, id: &str, r: &Running, again: Again) -> Done {
    bring(dir, id, r)?;
    no_prompt(dir).no_graph().args(["checkout", "-q", "--detach", id]).running(r).ok()?;
    again()
}

/// Mở submodule chưa có trong thư mục làm việc. Không xong thì trở lại như chưa mở.
fn open(repo: &Path, sub: &Entry, dir: &Path, r: &Running, again: Again) -> Done {
    let section = format!("submodule.{}", sub.name);
    let url = || setting(repo, &format!("{section}.url"));
    let had = url()?.is_some();
    let work = || {
        // Git ghi địa chỉ vào .git/config, địa chỉ tương đối thì tính từ remote của kho ngoài.
        submodule(repo, &["init"], &sub.path).ok()?;
        let store = read::git_dir(repo).join("modules").join(&sub.name);
        if store.join("HEAD").exists() {
            fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", sub.path))?;
            bring(&store, &sub.id, r)?;
            submodule(repo, &["update", "--no-fetch", "--checkout"], &sub.path).running(r).ok()?;
            return again();
        }
        let url = url()?.unwrap_or_default();
        if !had && far(&url) {
            return Err(format!("FAR_PATH\t.gitmodules: {section}.url = {}", sub.url));
        }
        // Nhờ biến này mà Git không lấy từ thư mục, như khi nó tự làm submodule.
        let cmd = clone_cmd(repo)?.env("GIT_PROTOCOL_FROM_USER", "0");
        ops::clone_then(cmd, &url, dir, r, || {
            go(dir, &sub.id, r, again)?;
            submodule(repo, &["absorbgitdirs"], &sub.path).ok().map(drop)
        })
    };
    let done = work();
    if done.is_err() && !had {
        git(repo).args(["config", "--remove-section", &section]).run()?;
    }
    done
}

fn set(repo: &Path, sub: &Entry, r: &Running, again: Again) -> Done {
    let dir = place(repo, &sub.path)?;
    if !dir.join(".git").exists() {
        return open(repo, sub, &dir, r, again);
    }
    let at = git(&dir).read_only().args(["rev-parse", "-q", "--verify", "HEAD"]).run()?.stdout;
    if at.trim_ascii_end() == sub.id.as_bytes() {
        return Ok(());
    }
    if !at.is_empty() && read::orphans(&dir)? > 0 {
        return Err(format!("SUB_ORPHANS\t{}", sub.path));
    }
    go(&dir, &sub.id, r, again)
}

/// Đưa submodule tới đúng commit mà kho này ghi, chưa có trên máy thì lấy về, rồi làm luôn những cái nằm trong nó.
/// Không nói `path` thì làm mọi submodule.
pub fn update(repo: &Path, path: Option<&str>, r: &Running, again: Again) -> Done {
    let list = match path {
        Some(path) => vec![find(repo, path)?],
        None => entries(repo)?.into_iter().filter(|s| !s.skip).collect(),
    };
    let mut done = Ok(());
    // Một cái hỏng thì vẫn làm những cái còn lại.
    for sub in list {
        let one = set(repo, &sub, r, again).and_then(|()| update(&repo.join(&sub.path), None, r, again));
        if one.as_ref().is_err_and(|e| e == CANCELLED || e == "UNTRUSTED") {
            return one;
        }
        done = done.and(one);
    }
    done
}

/// Những submodule đang mở mà đứng ở commit khác với commit kho này ghi.
fn moved(repo: &Path) -> Result<Vec<String>, String> {
    let out = git(repo).read_only().args(["diff-files", "-z", "--ignore-submodules=dirty"]).ok()?;
    let mut fields = out.split('\0');
    let mut list = Vec::new();
    while let (Some(info), Some(path)) = (fields.next(), fields.next()) {
        list.extend(info.starts_with(":160000 160000 ").then(|| path.to_string()));
    }
    Ok(list)
}

/// Làm `op`, rồi đưa theo những submodule đang mở và đang khớp với kho này. Cái nào người dùng để khác đi thì giữ nguyên.
/// `op` dừng vì xung đột thì kho này cũng đã ghi commit khác cho submodule, nên vẫn phải đưa theo.
pub fn follow(repo: &Path, r: &Running, again: Again, op: &dyn Fn() -> Done) -> Done {
    let open = |s: &Entry| place(repo, &s.path).is_ok_and(|dir| dir.join(".git").exists());
    let mut paths: Vec<_> = entries(repo)?.into_iter().filter(open).map(|s| s.path).collect();
    if paths.is_empty() {
        return op();
    }
    let loose = moved(repo)?;
    paths.retain(|path| !loose.contains(path));
    let mut done = op();
    again()?;
    let now = moved(repo)?;
    for sub in entries(repo)?.iter().filter(|s| paths.contains(&s.path) && now.contains(&s.path)) {
        let dir = repo.join(&sub.path);
        let one = follow(&dir, r, again, &|| go(&dir, &sub.id, r, again));
        if one.as_ref().is_err_and(|e| e == "UNTRUSTED") {
            return one;
        }
        done = done.and(one.map_err(|_| format!("SUB_LEFT\t{}", sub.path)));
    }
    done
}

/// Thêm submodule ở `path`, xong thì nó nằm sẵn trong phần đã stage. `branch` trống thì theo nhánh máy chủ chọn.
/// `inside`: mở luôn những submodule nằm trong nó.
pub fn add(repo: &Path, url: &str, path: &str, branch: &str, inside: bool, r: &Running, again: Again) -> Done {
    let url = url.trim();
    ops::check_url(url)?;
    let path = &path.trim().trim_end_matches(['/', '\\']).replace('\\', "/");
    if stray(path) || branch.starts_with('-') {
        return Err(format!("BAD_NAME\t{}", if stray(path) { path } else { branch }));
    }
    let dir = place(repo, path)?;
    if fs::read_dir(&dir).map_or(dir.exists(), |mut files| files.next().is_some()) {
        return Err(format!("EXISTS\t{path}"));
    }
    // Kho của submodule đã gỡ vẫn nằm trong .git/modules, có thể là của một địa chỉ khác, nên phải đặt tên khác.
    let modules = read::git_dir(repo).join("modules");
    let free = |name: &String| {
        !modules.join(name).exists() && !Path::new(name).ancestors().any(|up| modules.join(up).join("HEAD").exists())
    };
    let others = (2..).map(|i| format!("{}-{i}", path.replace('/', "-")));
    let name = [path.clone()].into_iter().chain(others).find(free).unwrap();
    let on: &[&str] = if branch.is_empty() { &[] } else { &["--branch", branch] };
    ops::clone_then(clone_cmd(repo)?.args(on), url, &dir, r, || {
        ops::check_out(&dir, r)?;
        again()?;
        git(repo).args(["submodule", "--quiet", "add", "--force", "--name", &name]).args(on).args(["--", url, path]).ok()?;
        submodule(repo, &["absorbgitdirs"], path).ok().map(drop)
    })?;
    if inside { update(&dir, None, r, again) } else { Ok(()) }
}

pub fn set_url(repo: &Path, path: &str, url: &str) -> Done {
    find(repo, path)?;
    ops::check_url(url)?;
    git(repo).args(["--literal-pathspecs", "submodule", "--quiet", "set-url", "--", path, url]).ok().map(drop)
}

/// Xóa thư mục của submodule và bỏ nó khỏi kho này, còn phải commit. Kho của nó vẫn nằm trong .git/modules.
/// Trong đó còn thay đổi, hoặc .gitmodules đang sửa dở, thì Git từ chối ngay ở lệnh đầu.
pub fn remove(repo: &Path, path: &str) -> Done {
    find(repo, path)?;
    place(repo, path)?;
    let rm = |how: &[&str], path: &str| {
        git(repo).args(["--literal-pathspecs", "rm", "-q"]).args(how).args(["--", path]).ok().map(drop)
    };
    let committed = |path: &str| {
        let find = git(repo).read_only().args(["rev-parse", "-q", "--verify", &format!("HEAD:{path}")]);
        find.run().map(|out| out.code == 0)
    };
    if committed(path)? {
        submodule(repo, &["deinit"], path).ok()?;
        return rm(&[], path);
    }
    // Vừa thêm thì Git không cho bỏ nếu không ép. Trước đó hỏi nó bằng `--cached`, khi ấy nó chỉ từ chối vì thay đổi ở trong.
    rm(&["-n", "--cached"], path)?;
    submodule(repo, &["deinit", "--force"], path).ok()?;
    rm(&["-f"], path)?;
    let unused = fs::read(repo.join(".gitmodules")).is_ok_and(|text| text.is_empty()) && !committed(".gitmodules")?;
    if unused { rm(&["-f"], ".gitmodules") } else { Ok(()) }
}
