//! Danh sách repo và tài khoản đã thêm vào app. Chỉ có đường dẫn, tên tài khoản và nickname.

use crate::git::CANCELLED;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fmt, fs,
    io::ErrorKind,
    path::Path,
    sync::Mutex,
};
use windows_sys::Win32::{
    Foundation::HWND,
    UI::Shell::{FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_WANTNUKEWARNING, SHFILEOPSTRUCTW, SHFileOperationW},
};

/// Tên và email mà commit của một tài khoản GitHub mang, thay cho tên và email thật.
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Nickname {
    pub name: String,
    pub email: String,
}

/// Như Git ghi trong commit.
impl fmt::Display for Nickname {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{} <{}>", self.name, self.email)
    }
}

#[derive(Serialize, Deserialize, Default, Debug, PartialEq)]
pub struct Repos {
    pub repos: Vec<String>,
    /// Repo đã đóng tab, vẫn nằm trong `repos` để mở lại.
    #[serde(default)]
    pub closed: Vec<String>,
    pub last: Option<String>,
    #[serde(default)]
    pub accounts: Vec<String>,
    /// Theo tên tài khoản viết thường, vì GitHub không phân biệt hoa thường.
    #[serde(default)]
    pub nicknames: BTreeMap<String, Nickname>,
    /// Email mà người dùng đã nói là của người khác, để lúc push khỏi hỏi lại.
    #[serde(default)]
    pub others: BTreeSet<String>,
    /// Repo có cài đặt chạy chương trình mà người dùng đã tin, kèm mã của đúng những cài đặt đó (trust.rs).
    /// Tên trong file khác bản cũ, vì bản cũ ghi cả nội dung cài đặt: đọc rồi ghi lại là phần đó mất đi.
    #[serde(default, rename = "trustedIds")]
    pub trusted: BTreeMap<String, Vec<String>>,
}

impl Repos {
    /// Thêm nếu chưa có, mở tab, và ghi nhớ là repo mở gần nhất.
    pub fn open(&mut self, path: &str) {
        if !self.repos.iter().any(|r| r == path) {
            self.repos.push(path.into());
        }
        self.closed.retain(|r| r != path);
        self.last = Some(path.into());
    }

    pub fn close(&mut self, path: &str) {
        if !self.closed.iter().any(|r| r == path) {
            self.closed.push(path.into());
        }
        self.last.take_if(|l| l == path);
    }

    pub fn remove(&mut self, path: &str) {
        self.repos.retain(|r| r != path);
        self.closed.retain(|r| r != path);
        self.last.take_if(|l| l == path);
        self.trusted.remove(path);
    }
}

pub fn load(file: &Path) -> Result<Repos, String> {
    match fs::read(file) {
        Ok(data) => serde_json::from_slice(&data).map_err(|e| format!("BROKEN_LIST\t{}: {e}", file.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Repos::default()),
        Err(e) => Err(format!("{}: {e}", file.display())),
    }
}

/// Đọc, sửa rồi ghi lại, mỗi lúc một lệnh: hai lệnh chạy cùng lúc thì không cái nào mất phần sửa của cái kia.
pub fn update(file: &Path, change: impl FnOnce(&mut Repos)) -> Result<Repos, String> {
    static TURN: Mutex<()> = Mutex::new(());
    let _turn = TURN.lock().unwrap();
    let mut list = load(file)?;
    change(&mut list);
    save(file, &list)?;
    Ok(list)
}

/// Có người để cả ổ đĩa hay cả thư mục cá nhân `home` làm repo, những chỗ đó thì không xóa. Cả hai đều là đường dẫn thật,
/// vì cùng một thư mục có thể viết khác hoa thường, viết tắt hoặc đi qua đường nối.
pub fn deletable(dir: &Path, home: &Path) -> bool {
    dir.is_absolute() && dir.parent().is_some() && !home.starts_with(dir)
}

/// Xóa cả thư mục của repo trên máy rồi gỡ khỏi danh sách. Thư mục đã mất từ trước thì chỉ gỡ.
/// `owner`: cửa sổ nằm dưới các hộp của Windows, như hộp báo thư mục đang được dùng.
pub fn delete(file: &Path, path: &str, owner: HWND) -> Result<Repos, String> {
    let refused = || format!("NOT_DELETED\t{path}");
    let dir = Path::new(path);
    if !dir.is_absolute() || !load(file)?.repos.iter().any(|r| r == path) {
        return Err(refused());
    }
    if dir.try_exists().map_err(|_| refused())? {
        let home = env::var_os("USERPROFILE").and_then(|home| fs::canonicalize(home).ok()).ok_or_else(refused)?;
        let real = fs::canonicalize(dir).map_err(|_| refused())?;
        if !deletable(&real, &home) {
            return Err(refused());
        }
        recycle(dir, owner)?;
    }
    update(file, |list| list.remove(path))
}

/// Đưa vào Thùng rác. Thùng rác không chứa được thì Windows hỏi trước khi xóa hẳn.
fn recycle(dir: &Path, owner: HWND) -> Result<(), String> {
    let from: Vec<u16> = dir.to_string_lossy().replace('/', "\\").encode_utf16().chain([0, 0]).collect();
    let mut op = SHFILEOPSTRUCTW {
        hwnd: owner,
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_WANTNUKEWARNING) as u16,
        ..Default::default()
    };
    // SAFETY: `from` còn sống tới hết lời gọi và kết thúc bằng hai số 0 như hàm này đòi.
    let code = unsafe { SHFileOperationW(&mut op) };
    if op.fAnyOperationsAborted != 0 {
        return Err(CANCELLED.into());
    }
    if code != 0 || dir.exists() { Err(format!("NOT_DELETED\t{}", dir.display())) } else { Ok(()) }
}

/// Ghi file tạm rồi đổi tên, để mất điện giữa chừng không làm hỏng danh sách.
pub fn save(file: &Path, repos: &Repos) -> Result<(), String> {
    let write = || {
        fs::create_dir_all(file.parent().unwrap())?;
        let tmp = file.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(repos)?)?;
        fs::rename(&tmp, file)
    };
    write().map_err(|e| format!("{}: {e}", file.display()))
}
