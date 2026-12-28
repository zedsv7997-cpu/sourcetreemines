//! Chạy git.exe trên máy, không hiện cửa sổ console.

use std::{
    io::{BufRead, BufReader, Read, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, ChildStdout, Command, Stdio},
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    thread,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Không có cả console ẩn, mà dựng nó tốn hơn 10 ms mỗi lần. Chỉ dùng khi gọi thẳng git thật: nó tự lo để chương trình con của
/// nó không mở cửa sổ, còn vỏ `git` thì không.
const DETACHED_PROCESS: u32 = 0x8;

/// Lỗi do app tự báo là một mã viết hoa, có thể kèm một tham số sau dấu tab; giao diện dịch sang chữ (text.ts).
/// Còn lại là nguyên văn của Git. Hai mã này được xử lý riêng: hiện màn hình khác, và bỏ qua.
pub const GIT_NOT_FOUND: &str = "GIT_NOT_FOUND";
pub const CANCELLED: &str = "CANCELLED";

/// Thao tác mạng đang chạy, để nút Hủy dừng được.
#[derive(Default)]
pub struct Running {
    pid: Mutex<Option<u32>>,
    cancelled: AtomicBool,
}

impl Running {
    /// Giết cả cây tiến trình: git gọi tiếp git-remote-https và trình đăng nhập.
    pub fn cancel(&self) {
        if let Some(pid) = *self.pid.lock().unwrap() {
            self.cancelled.store(true, Ordering::SeqCst);
            let _ = Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }
}

pub struct Out {
    pub code: i32,
    pub stdout: Vec<u8>,
    pub stderr: String,
    /// Kết quả dài hơn giới hạn nên đã bị cắt.
    pub cut: bool,
}

impl Out {
    /// Nguyên văn lời của Git, Git không nói gì thì là mã thoát.
    pub fn error(self) -> String {
        if self.stderr.is_empty() { format!("EXIT\t{}", self.code) } else { self.stderr }
    }
}

pub struct Cmd<'a> {
    cmd: Command,
    stdin: Option<Vec<u8>>,
    limit: usize,
    running: Option<&'a Running>,
}

/// Git không gắn với repo nào (clone, danh sách tài khoản). Đứng ở thư mục Windows, vì app có thể được mở từ trong một repo
/// và Git sẽ đọc cài đặt của repo đó.
pub fn git_global<'a>() -> Cmd<'a> {
    let mut cmd = Command::new("git");
    cmd.current_dir(std::env::var("SystemRoot").unwrap_or("C:\\Windows".into()));
    // Người dùng bật xem chữ ký thì `git log` chạy gpg và in lời của nó vào giữa kết quả.
    cmd.args(["-c", "core.quotepath=off", "-c", "log.showSignature=false"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", ":")
        .creation_flags(CREATE_NO_WINDOW);
    Cmd { cmd, stdin: None, limit: usize::MAX, running: None }
}

/// Không bao giờ làm luôn trong submodule: submodule chưa mở, hoặc nhánh sắp chuyển tới mới có, thì chưa ai xem cài đặt của nó.
pub fn git<'a>(repo: &Path) -> Cmd<'a> {
    let mut c = git_global();
    c.cmd.args(["-c", "submodule.recurse=false", "-C"]).arg(repo);
    c
}

/// `git` trong PATH thường chỉ là vỏ mở tiếp git thật, thành ra mỗi lệnh tốn hai tiến trình. Đây là git thật, không tìm ra thì thôi.
fn real() -> Option<&'static Path> {
    static REAL: OnceLock<Option<PathBuf>> = OnceLock::new();
    // Các chương trình con của nó nằm ở <gốc>/libexec/git-core.
    let find =
        || Some(Path::new(git_global().args(["--exec-path"]).ok().ok()?.trim_end()).ancestors().nth(2)?.join("bin/git.exe"));
    // Git có thể được cập nhật sang thư mục khác trong lúc app đang mở.
    REAL.get_or_init(find).as_deref().filter(|exe| exe.is_file())
}

impl<'a> Cmd<'a> {
    pub fn args<S: AsRef<std::ffi::OsStr>>(mut self, args: impl IntoIterator<Item = S>) -> Self {
        self.cmd.args(args);
        self
    }

    pub fn env(mut self, key: &str, value: &str) -> Self {
        self.cmd.env(key, value);
        self
    }

    /// Lệnh chỉ đọc: không giành khóa index với Git ở terminal, và không bật cửa sổ đăng nhập khi repo thiếu file phải hỏi
    /// máy chủ. App chạy chúng liên tục nên gọi thẳng git thật.
    pub fn read_only(mut self) -> Self {
        if let Some(exe) = real() {
            let mut cmd = Command::new(exe);
            cmd.args(self.cmd.get_args()).envs(self.cmd.get_envs().filter_map(|(key, value)| Some((key, value?))));
            cmd.current_dir(self.cmd.get_current_dir().unwrap()).creation_flags(DETACHED_PROCESS);
            self.cmd = cmd;
        }
        self.env("GIT_OPTIONAL_LOCKS", "0").env("GCM_INTERACTIVE", "never")
    }

    /// Có lại console ẩn, cho lệnh mở nhiều chương trình con như Git LFS: dùng chung một cái thì chúng khỏi dựng mỗi cái một cái.
    pub fn console(mut self) -> Self {
        self.cmd.creation_flags(CREATE_NO_WINDOW);
        self
    }

    /// Lệnh đưa commit xuống đĩa, và lệnh xem trước chúng: chỉ đọc chính commit. Không thì Git tin file commit-graph hơn, mà file
    /// đó trong repo tải về có thể ghi một cây khác với cây app đã xem.
    pub fn no_graph(self) -> Self {
        self.args(["-c", "core.commitGraph=false"])
    }

    pub fn stdin(mut self, data: Vec<u8>) -> Self {
        self.stdin = Some(data);
        self
    }

    pub fn limit(mut self, bytes: usize) -> Self {
        self.limit = bytes;
        self
    }

    pub fn running(mut self, r: &'a Running) -> Self {
        self.running = Some(r);
        self
    }

    pub fn run(self) -> Result<Out, String> {
        let limit = self.limit;
        let mut stdout = Vec::new();
        let out = self.stream(|from| {
            let _ = from.take(limit as u64).read_to_end(&mut stdout);
            stdout.len() == limit && matches!(from.read(&mut [0]), Ok(1))
        })?;
        Ok(Out { stdout, ..out })
    }

    /// Mở Git và ghi lại để `cancel` dừng được nó.
    fn start(&mut self, stdin: Stdio) -> Result<Child, String> {
        let spawned = self.cmd.stdin(stdin).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn();
        let child = spawned.map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => GIT_NOT_FOUND.to_string(),
            _ => e.to_string(),
        })?;
        if let Some(r) = self.running {
            r.cancelled.store(false, Ordering::SeqCst);
            *r.pid.lock().unwrap() = Some(child.id());
        }
        Ok(child)
    }

    /// Gọi khi Git đã dừng. Dừng vì người dùng bấm Hủy thì báo CANCELLED.
    fn ended(&self) -> Result<(), String> {
        let Some(r) = self.running else { return Ok(()) };
        *r.pid.lock().unwrap() = None;
        if r.cancelled.load(Ordering::SeqCst) { Err(CANCELLED.into()) } else { Ok(()) }
    }

    /// Như `run`, nhưng `read` tự đọc dần kết quả nên `stdout` để trống. Nó trả lời true là không cần phần còn lại, và Git bị dừng.
    pub fn stream(mut self, read: impl FnOnce(&mut BufReader<ChildStdout>) -> bool) -> Result<Out, String> {
        let stdin = if self.stdin.is_some() { Stdio::piped() } else { Stdio::null() };
        let mut child = self.start(stdin)?;
        let input = self.stdin.take().zip(child.stdin.take());
        let mut stdout = BufReader::new(child.stdout.take().unwrap());
        let mut stderr = child.stderr.take().unwrap();
        let (err, cut) = thread::scope(|s| {
            if let Some((data, mut pipe)) = input {
                s.spawn(move || pipe.write_all(&data));
            }
            let err = s.spawn(move || {
                let mut buf = Vec::new();
                let _ = stderr.read_to_end(&mut buf);
                buf
            });
            let cut = read(&mut stdout);
            drop(stdout);
            if cut {
                let _ = child.kill();
            }
            (err.join().unwrap(), cut)
        });

        let status = child.wait();
        self.ended()?;
        Ok(Out {
            code: status.map_err(|e| e.to_string())?.code().unwrap_or(-1),
            stdout: Vec::new(),
            stderr: String::from_utf8_lossy(&err).trim().to_string(),
            cut,
        })
    }

    /// Giữ một tiến trình cho cả loạt việc, khi phải có kết quả này mới làm được việc sau mà mở riêng cho từng việc thì quá chậm.
    /// Mỗi lần `work` gọi hàm được đưa là gửi một dòng và nhận lại một dòng.
    pub fn talk<T>(
        mut self,
        work: impl FnOnce(&mut dyn FnMut(&str) -> Result<String, String>) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut child = self.start(Stdio::piped())?;
        let (mut stdin, mut stdout) = (child.stdin.take().unwrap(), BufReader::new(child.stdout.take().unwrap()));
        let done = work(&mut |line| {
            let mut answer = String::new();
            let read = writeln!(stdin, "{line}").and_then(|()| stdout.read_line(&mut answer));
            // Git dừng giữa chừng thì không còn gì để đọc, lý do nằm ở stderr.
            read.ok().filter(|n| *n > 0).map(|_| answer.trim_end().to_string()).ok_or_else(String::new)
        });
        drop(stdin);
        let out = child.wait_with_output();
        self.ended()?;
        let out = out.map_err(|e| e.to_string())?;
        done.map_err(|e| if e.is_empty() { String::from_utf8_lossy(&out.stderr).trim().to_string() } else { e })
    }

    /// Mã thoát khác 0 thì trả nguyên văn thông báo của Git.
    pub fn ok(self) -> Result<String, String> {
        let out = self.run()?;
        let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
        if out.code == 0 {
            return Ok(stdout);
        }
        let msg = format!("{}\n{}", out.stderr, stdout.trim()).trim().to_string();
        Err(if msg.is_empty() { format!("EXIT\t{}", out.code) } else { msg })
    }
}
