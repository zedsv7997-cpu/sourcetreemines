//! Danh sách repo đã thêm vào app. Chỉ có đường dẫn.

use serde::{Deserialize, Serialize};
use std::{fs, io::ErrorKind, path::Path};

#[derive(Serialize, Deserialize, Default, Debug, PartialEq)]
pub struct Repos {
    pub repos: Vec<String>,
    pub last: Option<String>,
}

pub fn load(file: &Path) -> Result<Repos, String> {
    match fs::read(file) {
        Ok(data) => serde_json::from_slice(&data).map_err(|e| format!("File danh sách repo bị hỏng ({}): {e}", file.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Repos::default()),
        Err(e) => Err(format!("{}: {e}", file.display())),
    }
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
