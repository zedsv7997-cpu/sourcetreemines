//! Bản mới của app. Bộ cài không có chữ ký, nên app chỉ tin nhánh `releases` của đúng repo dưới đây, tải qua HTTPS.

use semver::Version;
use std::{fmt::Display, process::Command, time::Duration};

const RELEASES: &str = "https://raw.githubusercontent.com/zedsv7997-cpu/sourcetreemines/releases";

fn failed(e: impl Display) -> String {
    format!("UPDATE_FAILED\t{e}")
}

pub async fn get(url: &str, seconds: u64) -> reqwest::Result<Vec<u8>> {
    let client =
        reqwest::Client::builder().https_only(true).user_agent("TreeMine").timeout(Duration::from_secs(seconds)).build()?;
    Ok(client.get(url).send().await?.error_for_status()?.bytes().await?.into())
}

/// Số phiên bản ghi trong `latest.json`, chỉ khi lớn hơn bản đang chạy.
pub fn newer(latest: &[u8], current: &Version) -> Result<Option<Version>, String> {
    let latest: serde_json::Value = serde_json::from_slice(latest).map_err(failed)?;
    let version = Version::parse(latest["version"].as_str().unwrap_or_default()).map_err(failed)?;
    Ok((version > *current).then_some(version))
}

pub async fn check(current: &Version) -> Result<Option<Version>, String> {
    newer(&get(&format!("{RELEASES}/latest.json"), 15).await.map_err(failed)?, current)
}

pub async fn download(version: &Version) -> Result<Vec<u8>, String> {
    get(&format!("{RELEASES}/TreeMine_{version}_x64-setup.exe"), 60).await.map_err(failed)
}

/// Mở được bộ cài thì app tắt ngay ở đây, cài xong bộ cài mở lại app.
pub fn install(setup: &[u8]) -> Result<(), String> {
    // Thư mục mới tinh: bộ cài nạp DLL nằm cạnh nó, nên không được để chung với file của ai khác.
    let dir = tempfile::tempdir().map_err(failed)?;
    let path = dir.path().join("TreeMine-setup.exe");
    std::fs::write(&path, setup).map_err(failed)?;
    // Chỉ hiện thanh tiến độ, cài đè chứ không gỡ bản cũ, xong thì mở lại app.
    Command::new(path).args(["/P", "/UPDATE", "/R"]).spawn().map_err(failed)?;
    std::process::exit(0)
}
