//! Danh sách repo và tài khoản đã thêm vào app. Chỉ có đường dẫn và tên tài khoản.

use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io::ErrorKind, path::Path, sync::Mutex};

#[derive(Serialize, Deserialize, Default, Debug, PartialEq)]
pub struct Repos {
    pub repos: Vec<String>,
    /// Repo đã đóng tab, vẫn nằm trong `repos` để mở lại.
    #[serde(default)]
    pub closed: Vec<String>,
    pub last: Option<String>,
    #[serde(default)]
    pub accounts: Vec<String>,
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
