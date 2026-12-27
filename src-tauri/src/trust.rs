//! Repo tải về dạng ZIP có thể mang sẵn .git/config và hook của người khác, Git sẽ chạy chương trình ghi trong đó
//! ngay ở lệnh `git status` đầu tiên. Nên phải xem trước, chỉ bằng những lệnh Git không chạy gì theo cấu hình.

use crate::{
    accounts::{host, on_github},
    git::{Cmd, git, git_global},
    lfs, ops,
    read::git_dir,
    repos,
};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

/// Phần cuối của tên các cài đặt chứa lệnh, chương trình, file cấu hình khác, hoặc nới lỏng việc chặn lệnh.
const RUNS: [&str; 29] = [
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
    // Kho của một submodule.
    "gitdir",
    "gitproxy",
    "hookspath",
    // Định dạng này viết ra danh sách rebase, xuống dòng là thêm được một dòng `exec`.
    "instructionformat",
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
    // Bỏ được những biến mà app đặt để chặn.
    "unsetenvvars",
    "uploadpack",
    "vcs",
];
/// Làm lộ đăng nhập hoặc code: bỏ kiểm tra chứng chỉ của máy chủ, chuyển sang máy chủ khác, tự gửi danh tính của Windows,
/// gửi kèm hay lưu lại cookie, chép một file trên máy vào cuối patch. Danh sách bundle, và remote mà máy chủ được tự thêm, thì
/// dẫn tiếp được tới một đường dẫn ở máy khác.
const LEAKS: [&str; 16] = [
    "acceptfromserverurl",
    "allowntlmauth",
    "bundleuri",
    "cookiefile",
    "delegation",
    "extraheader",
    "insteadof",
    "proxy",
    "proxysslcainfo",
    "pushinsteadof",
    "savecookies",
    "signaturefile",
    "sslautoclientcert",
    "sslcainfo",
    "sslcapath",
    "sslverify",
];

const BOOL: [&str; 9] = ["", "true", "false", "yes", "no", "on", "off", "1", "0"];
const YES: [&str; 4] = ["true", "yes", "on", "1"];
const NO: [&str; 4] = ["false", "no", "off", "0"];

/// Đường dẫn ở máy khác: chỉ cần đọc tới là Windows gửi thông tin đăng nhập cho máy đó. `\??\` cũng dẫn tới đó được.
pub fn far(mut path: &str) -> bool {
    // Như files:////may-la/x: phần sau là đường dẫn.
    if path.split_once("://").is_some_and(|(_, rest)| far(rest)) {
        return true;
    }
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

/// LFS đọc file mà đường nối trỏ tới, nên không xem được gì từ chính nó.
const LFS_LINK: &str = ".lfsconfig (symlink)";

/// `.lfsconfig` đi theo code. LFS đọc nó cả khi chỉ còn trong index hay commit, rồi tới nơi ghi ở đó để lấy và gửi file.
/// `config` là lệnh `git config` đã chỉ rõ đọc ở đâu.
fn lfs_away(config: Cmd) -> Result<Vec<String>, String> {
    // LFS đọc luôn file được kèm theo. Ở đây mà đi theo thì chính lệnh này đã đụng tới máy khác.
    let out = config.args(["--no-includes", "--list", "-z"]).run()?;
    // Viết sai thì LFS bỏ qua cả file. Lỗi khác là không đọc được, nên không biết trong đó có gì.
    if out.code != 0 && !out.stderr.contains("bad config line") {
        return Err(out.stderr);
    }
    let away = |(key, value): &(&str, &str)| far(value) || key.starts_with("include") || (key.ends_with("url") && folder(value));
    let list = String::from_utf8_lossy(&out.stdout);
    let entries = list.split('\0').filter_map(|entry| entry.split_once('\n')).filter(away);
    Ok(entries.map(|(key, value)| format!(".lfsconfig: {key} = {value}")).collect())
}

/// Những gì trong các commit này dẫn sang máy khác: file tên dạng `\\máy\x` nằm ngay ở ngoài cùng, và cài đặt của LFS. Đưa
/// chúng xuống đĩa thì Git hỏi tới file trước rồi mới từ chối tên, còn LFS tới đó lấy file, và Windows gửi thông tin đăng nhập
/// cho máy đó. `objects` là cây của commit, hoặc `:.lfsconfig` trong index. Trả về kèm những cái không tìm ra.
pub fn away<'a>(git: impl Fn() -> Cmd<'a>, objects: &[Vec<u8>]) -> Result<(Vec<String>, Vec<String>), String> {
    let out = git().args(["cat-file", "--batch"]).stdin([&objects.join(&b'\n')[..], b"\n"].concat()).run()?;
    // Gặp cái hỏng thì Git dừng giữa chừng, những cái sau chưa được xem.
    if out.code != 0 {
        return Err(out.stderr);
    }
    let (mut names, mut lfs, mut missing) = (BTreeSet::new(), BTreeSet::new(), Vec::new());
    let mut rest = &out.stdout[..];
    // Mỗi cái có một dòng "mã loại số-byte", rồi tới nội dung và một dấu xuống dòng.
    while let Some(end) = rest.iter().position(|b| *b == b'\n') {
        let line = String::from_utf8_lossy(&rest[..end]);
        rest = &rest[end + 1..];
        let [id, kind, size] = line.split(' ').collect::<Vec<_>>()[..] else {
            missing.extend(line.strip_suffix(" missing").map(String::from));
            continue;
        };
        let Some((mut tree, after)) = size.parse().ok().and_then(|size| rest.split_at_checked(size)) else { continue };
        rest = after.strip_prefix(b"\n").unwrap_or(after);
        if kind == "blob" {
            lfs.insert(id.to_string());
            continue;
        }
        // Mỗi mục trong cây là quyền, dấu cách, tên, byte 0, và mã ở dạng nhị phân.
        while let Some(end) = tree.iter().position(|b| *b == 0) {
            let next = end + 1 + id.len() / 2;
            let entry = String::from_utf8_lossy(&tree[..end]);
            let (mode, name) = entry.split_once(' ').unwrap_or_default();
            if name.starts_with(['/', '\\']) {
                names.insert(name.to_string());
            } else if name.eq_ignore_ascii_case(".lfsconfig") && mode == "120000" {
                names.insert(LFS_LINK.to_string());
            } else if name.eq_ignore_ascii_case(".lfsconfig") {
                lfs.insert(tree.get(end + 1..next).unwrap_or_default().iter().map(|b| format!("{b:02x}")).collect());
            }
            tree = tree.get(next..).unwrap_or_default();
        }
    }
    let mut list: Vec<_> = names.into_iter().collect();
    for id in lfs {
        list.extend(lfs_away(git().args(["config", "--blob", &id]))?);
    }
    Ok((list, missing))
}

/// Cây của một commit, theo cách gọi của Git.
pub fn tree(rev: impl AsRef<[u8]>) -> Vec<u8> {
    [rev.as_ref(), b"^{tree}"].concat()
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

/// Remote gửi lên máy chủ khác với nơi lấy về, tức là địa chỉ đầu tiên của nó. Gửi vào ổ đĩa máy này thì không sao.
fn diverted(key: &str, url: &str, entries: &[(bool, &str, &str)]) -> bool {
    let Some(name) = key.strip_suffix(".pushurl").or(key.strip_suffix(".url")).filter(|k| k.starts_with("remote.")) else {
        return false;
    };
    let from = entries.iter().find(|(_, k, _)| k.strip_suffix(".url") == Some(name)).map_or("", |(.., from)| from);
    !drive(url) && !host(url).eq_ignore_ascii_case(host(from)) && !(on_github(url) && on_github(from))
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
        // LFS cũng tới thư mục ghi ở đây. Nó giải mã địa chỉ, như %2F, nên chỉ xem đầu địa chỉ có phải `//` không là chưa đủ.
        ("remote", "url" | "pushurl" | "lfsurl" | "lfspushurl") | ("lfs", "url" | "pushurl") => folder(value),
        // LFS tự xóa file cũ trong thư mục `tmp` ở đây, kể cả khi app chỉ xem trạng thái.
        ("lfs", "storage") => true,
        ("branch", "remote" | "pushremote") | ("remote", "pushdefault") => {
            value != "." && !remotes.contains(&value) && !on_github(value)
        }
        // `git fetch origin` thấy nhóm trùng tên thì ghép từng tên trong nhóm vào dòng lệnh.
        ("remotes", _) => value.split([' ', '\t', '\n']).any(|name| !name.is_empty() && !remotes.contains(&name)),
        // Repo thiếu file thì Git chạy `git fetch <giá trị>`.
        ("extensions", "partialclone") => !remotes.contains(&value),
        // Khi rebase, Git chạy `git-merge-<giá trị>`: có dấu gạch chéo thì thành một file trong repo.
        ("pull", "twohead") => value.contains(['/', '\\']),
        // Danh sách rebase được đổi sang bảng mã này, có bảng mã biến ký tự lạ thành dấu xuống dòng.
        ("i18n", "commitencoding" | "logoutputencoding") => !["utf-8", "utf8"].contains(&lower.as_str()),
        // Có thể kèm `-F file`.
        ("branch", "mergeoptions") => value.contains(['/', '\\']),
        // Đổi được mã viết tắt trong danh sách rebase sang một commit khác với commit mà app đã xem.
        ("core", "disambiguate") => true,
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
    ["include", ":///", "://\\"].iter().any(|t| config.contains(t)) || config.split('=').skip(1).any(odd)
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

/// Kho của các submodule trong thư mục `dir`, là .git/modules: (đường dẫn, tên để hiện). Tên submodule có thể có dấu gạch chéo.
/// Thư mục trong file nén lồng sâu được tới mức gọi đệ quy thì tràn ngăn xếp, còn đi hết thì mất hàng chục giây ở mỗi lệnh. Không
/// có repo thật nào như vậy nên từ chối.
fn stores(dir: &Path, shown: &str) -> Result<Vec<(PathBuf, String)>, String> {
    let mut list = Vec::new();
    let mut dirs = vec![(dir.to_path_buf(), shown.to_string())];
    while let Some((dir, shown)) = dirs.pop() {
        if shown.matches('/').count() > 50 {
            return Err(format!("BAD_NAME\t{shown}"));
        }
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            let (path, shown) = (entry.path(), format!("{shown}/{}", entry.file_name().to_string_lossy()));
            if path.is_file() || path.join("HEAD").exists() { &mut list } else { &mut dirs }.push((path, shown));
        }
    }
    Ok(list)
}

/// Cây của những commit sẽ xuống đĩa khi làm tiếp, bỏ qua hay hủy việc đang dở.
pub fn pending(dir: &Path) -> Vec<Vec<u8>> {
    let mut trees = Vec::new();
    for (path, name) in ["rebase-merge", "rebase-apply", "sequencer"].iter().flat_map(|d| files(&dir.join(d), d)) {
        // Danh sách việc thì xem mọi dòng, trong đó gọi được cả tên nhánh và nhãn. File khác thì mã nằm ở dòng đầu.
        let lines = if name.ends_with("todo") { usize::MAX } else { 1 };
        let data = fs::read(path).unwrap_or_default();
        let lines = data.split(|b| *b == b'\n').take(lines).filter(|line| !line.starts_with(b"#"));
        for word in lines.flat_map(|line| line.split(|b| b" \t\r".contains(b))) {
            trees.extend([tree(word), tree([b"refs/rewritten/", word].concat())]);
        }
    }
    trees
}

/// Mỗi dòng là một cài đặt, một hook hoặc một chỗ khác trong .git, của repo rồi tới từng submodule: `git status` chạy cả cấu
/// hình của submodule đang mở, còn gộp và gửi lên thì mở cả kho của submodule đang đóng. Cấu hình chung của người dùng thì
/// không tính.
/// `at` đứng đầu mọi dòng. Có chỗ dẫn ra ngoài mà chưa nằm trong `known` thì chỉ trả về những chỗ đó.
fn found(repo: &Path, at: &str, known: &[String]) -> Result<Vec<String>, String> {
    let mut list: Vec<_> = elsewhere(repo)?.iter().map(|line| format!("{at}{line}")).collect();
    if !all_known(&list, known) {
        return Ok(list);
    }
    // Submodule đang đóng thì chỉ còn kho, không có thư mục làm việc.
    let place: &[&str] = if repo.join(".git").exists() { &[] } else { &["--git-dir=.", "--work-tree=."] };
    // Thiếu file thì Git tự đi lấy về, bằng chương trình ghi trong cài đặt của repo.
    let git_here = || {
        let git = git(repo).read_only().env("GIT_NO_LAZY_FETCH", "1");
        git.args(["-c", "core.fsmonitor=false"]).args(place)
    };
    let ask = |args: &[&str]| git_here().args(args).ok();
    let (config, dirs, index, commits, lfs) = thread::scope(|s| {
        let dirs = ["--show-toplevel", "--git-dir", "--git-common-dir", "--git-path", "hooks"];
        // Sau các thư mục là mã của commit đang đứng và bản cất mà việc gộp đang dở sẽ lấy lại, cái nào có thì mới in ra.
        let heads = ["--revs-only", "HEAD", "MERGE_AUTOSTASH"];
        let dirs = s.spawn(move || ask(&[&["rev-parse", "--path-format=absolute"][..], &dirs, &heads].concat()));
        let index = s.spawn(move || ask(&["ls-files", "-s", "-z"]));
        let commits = s.spawn(move || {
            let mut objects = vec![tree("HEAD"), tree("MERGE_AUTOSTASH"), b":.lfsconfig".to_vec()];
            // Việc đang dở trong submodule thì app không làm tiếp.
            objects.extend(at.is_empty().then(|| pending(&git_dir(repo))).into_iter().flatten());
            away(git_here, &objects)
        });
        let lfs = s.spawn(move || {
            let file = repo.join(".lfsconfig");
            match fs::symlink_metadata(&file) {
                Ok(info) if info.is_symlink() => Ok(vec![LFS_LINK.to_string()]),
                Ok(info) if info.is_file() => lfs_away(git_here().args(["config", "--file"]).args([file])),
                _ => Ok(vec![]),
            }
        });
        let config = ask(&["config", "--includes", "--show-scope", "--list", "-z"]);
        (config, dirs.join().unwrap(), index.join().unwrap(), commits.join().unwrap(), lfs.join().unwrap())
    });
    let (config, dirs, index, (commits, missing)) = (config?, dirs?, index?, commits?);
    let [top, own, common, used, ref heads @ ..] = dirs.lines().map(Path::new).collect::<Vec<_>>()[..] else { return Err(dirs) };
    for line in lfs?.into_iter().chain(commits) {
        let line = if line.starts_with(".lfsconfig") { format!("{at}{line}") } else { format!("{at}commit = {line}") };
        if !list.contains(&line) {
            list.push(line);
        }
    }
    // `git status` cũng đọc file này, và theo đường nối tới bất cứ đâu.
    if repo.join(".gitmodules").is_symlink() {
        list.push(format!("{at}.gitmodules (symlink)"));
    }
    // LFS tự xóa file cũ trong thư mục tạm của nó, nên là đường nối thì mất file ở nơi khác. `lfs` đã là đường nối thì không hỏi tới
    // bên trong, vì có khi nó dẫn sang máy khác.
    if let Some(place) = ["lfs", "lfs/tmp"].iter().find(|place| common.join(place).is_symlink()) {
        let to = fs::read_link(common.join(place)).unwrap_or_default();
        list.push(format!("{at}.git/{place} = {}", to.display()));
    }
    // Có mà không đọc được thì chưa biết trong đó có gì, còn Git tới lúc cần sẽ tự đi lấy về.
    let lost = missing.iter().filter(|name| ["HEAD^{tree}", "MERGE_AUTOSTASH^{tree}"].contains(&name.as_str())).count();
    if heads.len() + lost > 2 {
        list.extend(heads.iter().map(|id| format!("{at}commit = {}", id.display())));
    }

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
        let odd = risky(key, value, &remotes) || diverted(key, value, &entries) || (moved && *key == "core.worktree");
        if odd && !list.contains(&line) {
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

    // Rebase và `git am` luôn để lại một trong hai file này. Thiếu cả hai mà làm tiếp thì Git áp dụng thẳng bản vá nằm trong đó.
    let patches = own.join("rebase-apply");
    if patches.exists() && !["rebasing", "applying"].iter().any(|name| patches.join(name).exists()) {
        list.push(format!("{at}.git/rebase-apply"));
    }

    // Hai thư mục sau là cách khai báo remote đời cũ, Git vẫn còn đọc.
    let mut hooks: Vec<_> =
        ["hooks", "remotes", "branches"].iter().flat_map(|d| files(&common.join(d), &format!(".git/{d}"))).collect();
    if used != common.join("hooks") && (own_hooks || used.starts_with(top)) {
        hooks.extend(files(used, &used.strip_prefix(top).unwrap_or(used).to_string_lossy()));
    }
    hooks.retain(|(path, _)| !lfs::is_hook(path));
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
            subs.push((top.join(name), name.to_string()));
        }
    }
    let real = |(dir, _): &(PathBuf, String)| {
        let to = text(dir.join(".git"));
        let to = to.trim_start_matches("gitdir:").trim_start();
        near(to).then(|| fs::canonicalize(dir.join(to)).ok())?
    };
    let open: Vec<_> = subs.iter().filter_map(real).collect();
    for (path, shown) in stores(&own.join("modules"), ".git/modules")? {
        if path.is_file() {
            // Git cũng đi theo dòng `gitdir:` trong đó.
            list.push(format!("{at}{shown} = {}", text(path)));
        } else if !fs::canonicalize(&path).is_ok_and(|path| open.contains(&path)) {
            subs.push((path, shown));
        }
    }
    let inner: Vec<_> = thread::scope(|s| {
        let all: Vec<_> = subs.iter().map(|(dir, name)| s.spawn(move || found(dir, &format!("{at}{name}: "), known))).collect();
        all.into_iter().map(|t| t.join().unwrap()).collect()
    });
    for inner in inner {
        match inner {
            // Kho hỏng của submodule đang đóng: Git cũng không mở được nên không có gì trong đó chạy được.
            Err(e) if e == "fatal: not a git repository: '.'" => {}
            inner => list.extend(inner?),
        }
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

/// Xem lại repo, chưa ổn thì là lỗi UNTRUSTED. Cài đặt có khi nằm trong một file đổi theo commit, nên việc gồm nhiều lệnh Git
/// phải gọi nó sau mỗi lệnh đổi file, rồi mới chạy lệnh tiếp.
pub type Again<'a> = &'a dyn Fn() -> Result<(), String>;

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
