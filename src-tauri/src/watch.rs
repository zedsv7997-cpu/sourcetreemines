//! Báo khi tệp trong kho đổi, để giao diện tự làm mới.

use crate::{git::git, read::git_dir};
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::Error,
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
    path::Path,
    ptr::null_mut,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{Receiver, Sender, channel},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{
    Foundation::ERROR_NOTIFY_ENUM_DIR,
    Storage::FileSystem::{
        FILE_ACTION_MODIFIED, FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE_DIR_NAME,
        FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE, ReadDirectoryChangesW,
    },
    System::IO::CancelIoEx,
};

/// Yên được chừng này thì báo.
const QUIET: Duration = Duration::from_millis(300);
/// Đổi liên tục thì cũng chỉ gom tới chừng này.
const LONGEST: Duration = Duration::from_secs(2);

/// `at`: lúc nhận được, tính bằng mili giây từ 1970. `path` rỗng: nhiều thay đổi tới mức Windows không ghi hết được tên.
struct Change {
    at: u64,
    path: String,
    modified: bool,
}

/// Đang theo dõi một kho, bỏ giá trị này đi là thôi.
pub struct Watch {
    stop: Arc<AtomicBool>,
    threads: Vec<(Arc<File>, JoinHandle<()>)>,
}

impl Drop for Watch {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        for (dir, thread) in &self.threads {
            // Luồng có thể đang ở giữa hai lần chờ, lúc đó chưa có gì để hủy.
            while !thread.is_finished() {
                // SAFETY: `dir` còn mở, và không truyền con trỏ nào.
                unsafe { CancelIoEx(dir.as_raw_handle(), null_mut()) };
                thread::sleep(Duration::from_millis(1));
            }
        }
    }
}

/// `writing` trả lời có phải chính app đang ghi vào kho, `trusted` trả lời kho còn được chạy Git không. `changed` nhận lúc
/// của thay đổi cuối cùng, tính như `Change`, và `false` nếu chỉ có tệp với index đổi, còn nhánh, lịch sử và cài đặt thì không.
pub fn watch(
    repo: &Path,
    writing: impl Fn() -> bool + Send + 'static,
    trusted: impl Fn() -> bool + Send + 'static,
    changed: impl Fn(u64, bool) + Send + 'static,
) -> Result<Watch, String> {
    let (send, changes) = channel();
    let stop = Arc::new(AtomicBool::new(false));
    let mut watch = Watch { stop: stop.clone(), threads: Vec::new() };
    let mut dirs = vec![(repo.to_path_buf(), "")];
    let mut own = repo.join(".git");
    // Worktree phụ và submodule để dữ liệu Git ở chỗ khác; nhánh của worktree phụ thì nằm chung với kho chính.
    if own.is_file() {
        let dir = git_dir(repo);
        own = fs::read_to_string(dir.join("commondir")).map_or(dir.clone(), |common| dir.join(common.trim()));
        dirs.push((own.clone(), ".git/"));
    }
    let config = own.join("config");
    for (dir, at) in dirs {
        let open = OpenOptions::new().access_mode(FILE_LIST_DIRECTORY).custom_flags(FILE_FLAG_BACKUP_SEMANTICS).open(dir);
        let dir = Arc::new(open.map_err(|e| e.to_string())?);
        let (send, stop, here) = (send.clone(), stop.clone(), dir.clone());
        watch.threads.push((dir, thread::spawn(move || listen(&here, at, &stop, &send))));
    }
    let repo = repo.to_path_buf();
    thread::spawn(move || {
        while let Some(list) = gather(&changes) {
            // App đang ghi thì khỏi xem từng tệp: có khi là hàng nghìn, mà xong việc giao diện cũng đọc lại hết. File tạm của Git
            // thì vẫn bỏ, vì có việc giữ quyền ghi rất lâu, như đăng nhập, mà giao diện không dừng làm mới.
            let last = || list.iter().filter(|c| inside(&c.path).is_none_or(|name| tells(&name))).map(|c| (c.at, true)).max();
            let told = if writing() { last() } else { latest(&repo, &config, &list, &trusted) };
            if let Some((at, git)) = told.filter(|_| !stop.load(Ordering::SeqCst)) {
                changed(at, git);
            }
        }
    });
    Ok(watch)
}

/// Chờ thay đổi trong `dir` và gửi đi cho tới khi bị dừng, hoặc không nghe được nữa (thư mục bị xóa, ổ mạng không hỗ trợ).
fn listen(dir: &File, prefix: &str, stop: &AtomicBool, send: &Sender<Vec<Change>>) {
    // 64 KB: lớn hơn nữa thì thư mục trên ổ mạng không nhận.
    let mut buf = vec![0u32; 1 << 14];
    while !stop.load(Ordering::SeqCst) {
        let what = FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_DIR_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE;
        let mut got = 0;
        // SAFETY: `buf` thẳng hàng 4 byte, dài đúng số đã báo, và sống tới khi lời gọi này xong vì nó chạy đồng bộ.
        let ok = unsafe {
            let (buf, len) = (buf.as_mut_ptr().cast(), (buf.len() * 4) as u32);
            ReadDirectoryChangesW(dir.as_raw_handle(), buf, len, 1, what, &mut got, null_mut(), None)
        };
        if ok == 0 && Error::last_os_error().raw_os_error() != Some(ERROR_NOTIFY_ENUM_DIR as i32) {
            return;
        }
        let at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
        let known = ok != 0 && got > 0;
        let list = if known { read(&buf, at, prefix) } else { vec![Change { at, path: String::new(), modified: false }] };
        if send.send(list).is_err() {
            return;
        }
    }
}

/// Đọc danh sách FILE_NOTIFY_INFORMATION: khoảng cách tới mục sau, việc xảy ra, số byte của tên, rồi tới tên.
fn read(buf: &[u32], at: u64, prefix: &str) -> Vec<Change> {
    let mut list = Vec::new();
    let mut from = 0;
    loop {
        let [next, action, bytes] = [buf[from], buf[from + 1], buf[from + 2]];
        let units = buf[from + 3..].iter().flat_map(|word| [*word as u16, (*word >> 16) as u16]);
        let name: Vec<u16> = units.take(bytes as usize / 2).collect();
        let path = format!("{prefix}{}", String::from_utf16_lossy(&name).replace('\\', "/"));
        list.push(Change { at, path, modified: action == FILE_ACTION_MODIFIED });
        if next == 0 {
            return list;
        }
        from += next as usize / 4;
    }
}

/// Gom các thay đổi liền nhau làm một. `None`: đã thôi theo dõi.
fn gather(changes: &Receiver<Vec<Change>>) -> Option<Vec<Change>> {
    let mut list = changes.recv().ok()?;
    let began = Instant::now();
    while began.elapsed() < LONGEST
        && let Ok(more) = changes.recv_timeout(QUIET)
    {
        list.extend(more);
    }
    Some(list)
}

/// Phần sau `.git/` của đường dẫn, của chính thư mục đó thì rỗng.
fn inside(path: &str) -> Option<String> {
    let path = format!("/{path}/");
    path.rsplit_once("/.git/").map(|(_, inside)| inside.trim_end_matches('/').into())
}

/// Lúc của thay đổi cuối cùng làm khác thứ app đang hiện, nếu có, và có phải không chỉ tệp với index đổi. `config` là file cài
/// đặt của kho.
fn latest(repo: &Path, config: &Path, list: &[Change], trusted: &impl Fn() -> bool) -> Option<(u64, bool)> {
    // Thêm hay bớt một tệp thì thư mục chứa nó cũng "bị sửa", điều đó không nói thêm gì.
    let is_dir = |c: &Change| c.modified && fs::symlink_metadata(repo.join(&c.path)).is_ok_and(|m| m.is_dir());
    let (mut told, mut git_changed, mut files) = (None, false, Vec::new());
    for c in list {
        match inside(&c.path) {
            Some(name) if tells(&name) && !is_dir(c) => {
                told = told.max(Some(c.at));
                // Index của worktree phụ nằm ở worktrees/<tên>/index.
                let own = name.strip_prefix("worktrees/").and_then(|rest| rest.split_once('/')).map_or(&*name, |(_, own)| own);
                git_changed |= own != "index";
            }
            Some(name) if !name.is_empty() => {}
            None if c.path.is_empty() => {
                told = told.max(Some(c.at));
                git_changed = true;
            }
            _ => files.push(c),
        }
    }
    // Có kèm file khác thì file đó có khi nằm trong thư mục làm việc, nên tệp đổi cũng có thể là cài đặt đổi.
    let includes = || fs::read(config).is_ok_and(|text| String::from_utf8_lossy(&text).to_lowercase().contains("include"));
    git_changed = git_changed || (!files.is_empty() && includes());
    files.retain(|c| Some(c.at) > told && !is_dir(c));
    if files.is_empty() {
        return told.map(|at| (at, git_changed));
    }
    // Không hỏi Git được thì coi như không tệp nào bị bỏ qua.
    let paths = files.iter().map(|c| c.path.as_str()).collect::<Vec<_>>().join("\0");
    let ask = || git(repo).read_only().args(["check-ignore", "-z", "--stdin"]).stdin(paths.into_bytes()).run().ok();
    let ignored = trusted().then(ask).flatten().map(|out| String::from_utf8_lossy(&out.stdout).into_owned()).unwrap_or_default();
    let ignored: HashSet<&str> = ignored.split('\0').collect();
    told = told.max(files.iter().filter(|c| !ignored.contains(c.path.as_str())).map(|c| c.at).max());
    told.map(|at| (at, git_changed))
}

/// Tệp trong .git cho biết nhánh, index hay cài đặt đã khác. Còn lại là dữ liệu và file tạm: fsmonitor và LFS ghi vào đó cả khi
/// app chỉ xem trạng thái, báo theo chúng thì app làm mới mãi không thôi.
fn tells(inside: &str) -> bool {
    let name = inside.rsplit('/').next().unwrap_or_default();
    let part = |part| ["refs", "reftable", "rebase-merge", "rebase-apply"].contains(&part);
    !name.ends_with(".lock")
        && (["index", "config", "packed-refs"].contains(&name) || name.ends_with("HEAD") || inside.split('/').any(part))
}
