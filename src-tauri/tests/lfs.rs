//! Git LFS: bật cho kho, theo dõi loại tệp, lấy về, dọn. Cần máy có git-lfs, đi kèm Git cho Windows.

mod common;
use common::{Repo, junction};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    net::TcpListener,
    process::Command,
    thread,
};
use tempfile::TempDir;
use treemine_lib::{
    git::{Running, git, git_global},
    lfs::*,
    ops,
    read::{commit_files, image_commit, image_file, status},
    trust,
};

fn risks_of(r: &Repo) -> Vec<String> {
    trust::risks(&r.path, &BTreeMap::new()).unwrap()
}

/// Kho đã gửi lên một tệp lớn `a.png` do LFS giữ.
fn sent() -> Repo {
    let r = Repo::with_remote();
    track(&r.path, &["*.png".into()]).unwrap();
    r.commit("a.png", "ảnh", "một");
    r.git(&["push", "-q", "origin", "main"]);
    r
}

fn pointer(r: &Repo, place: &str) -> bool {
    r.git(&["cat-file", "blob", place]).starts_with("version https://git-lfs.github.com/spec/v1\noid sha256:")
}

fn stored(r: &Repo) -> usize {
    let files = |dir: &str| fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path().to_str().unwrap().to_string());
    let top = r.path.join(".git/lfs/objects").to_str().unwrap().to_string();
    files(&top).flat_map(|dir| files(&dir).collect::<Vec<_>>()).flat_map(|dir| files(&dir).collect::<Vec<_>>()).count()
}

/// Git LFS tự ghi bốn hook này vào mọi kho có dùng nó, kể cả kho vừa clone.
#[test]
fn hooks_of_lfs_are_not_asked_about() {
    let r = Repo::new();
    assert!(!ready(&r.path).unwrap());
    init(&r.path).unwrap();
    assert!(ready(&r.path).unwrap());
    assert!(
        ["pre-push", "post-checkout", "post-commit", "post-merge"].iter().all(|name| r.exists(&format!(".git/hooks/{name}")))
    );
    assert_eq!(risks_of(&r), [""; 0]);

    // Khác một chữ, hoặc mang tên khác, thì không còn là hook đó.
    let text = r.read(".git/hooks/pre-push");
    for (name, text) in [
        ("pre-push", text.replace("exit 2", "exit 0")),
        ("pre-push", format!("{text}bay\n")),
        ("pre-push", text.replace("path. If", "path $(bay). If")),
        ("post-merge", text.clone()),
        ("pre-commit", text.replace("pre-push", "pre-commit")),
    ] {
        let file = format!(".git/hooks/{name}");
        let old = fs::read(r.path.join(&file)).ok();
        r.write(&file, &text);
        let risks = risks_of(&r);
        assert!(risks.len() == 1 && risks[0].starts_with(&file), "{risks:?}");
        match old {
            Some(old) => fs::write(r.path.join(&file), old).unwrap(),
            None => fs::remove_file(r.path.join(&file)).unwrap(),
        }
    }
    assert_eq!(risks_of(&r), [""; 0]);
}

#[test]
fn cloning_a_repo_that_uses_lfs_asks_nothing() {
    let up = sent();
    let to = TempDir::new().unwrap();
    let path = to.path().join("r");
    ops::clone(up.git(&["remote", "get-url", "origin"]).trim(), &path, None, &Running::default()).unwrap();
    assert_eq!(fs::read_to_string(path.join("a.png")).unwrap(), "ảnh");
    assert!(ready(&path).unwrap());
    assert_eq!(trust::risks(&path, &BTreeMap::new()).unwrap(), [""; 0]);
}

/// Hook người dùng tự viết thì không bị ghi đè.
#[test]
fn hooks_of_the_user_are_kept() {
    let r = Repo::new();
    r.write(".git/hooks/pre-push", "#!/bin/sh\necho của tôi\n");
    let failed = init(&r.path).unwrap_err();
    assert!(failed.contains("Hook already exists: pre-push"), "{failed}");
    assert_eq!(r.read(".git/hooks/pre-push"), "#!/bin/sh\necho của tôi\n");
    assert!(!ready(&r.path).unwrap());
    // Kho để hook ở chỗ khác.
    let r = Repo::new();
    r.git(&["config", "core.hooksPath", ".githooks"]);
    init(&r.path).unwrap();
    assert!(ready(&r.path).unwrap() && r.exists(".githooks/pre-push") && !r.exists(".git/hooks/pre-push"));
}

/// Máy chưa bật LFS thì phải ghi vào cài đặt chung của người dùng. Test tự chạy lại chính nó với cài đặt chung riêng, để không
/// đụng tới cài đặt thật.
#[test]
fn the_filters_are_installed_when_missing() {
    if let Ok(global) = std::env::var("GIT_CONFIG_GLOBAL") {
        let r = Repo::new();
        init(&r.path).unwrap();
        assert!(fs::read_to_string(global).unwrap().contains("process = git-lfs filter-process"));
        track(&r.path, &["*.png".into()]).unwrap();
        r.commit("a.png", "ảnh", "một");
        assert!(pointer(&r, "HEAD:a.png"));
        return;
    }
    let dir = TempDir::new().unwrap();
    let global = dir.path().join("cai-dat");
    fs::write(&global, "").unwrap();
    let mut test = Command::new(std::env::current_exe().unwrap());
    test.args(["--exact", "the_filters_are_installed_when_missing", "--nocapture"]);
    let done = test.env("GIT_CONFIG_GLOBAL", &global).env("GIT_CONFIG_NOSYSTEM", "1").output().unwrap();
    assert!(done.status.success(), "{}", String::from_utf8_lossy(&[done.stdout, done.stderr].concat()));
    assert!(fs::read_to_string(global).unwrap().contains("filter-process"));
}

#[test]
fn tracking_moves_files_to_lfs() {
    let r = Repo::new();
    r.commit("a b.psd", "ảnh", "một");
    r.commit("c.txt", "chữ", "hai");
    assert_eq!(patterns(&r.path).unwrap(), [""; 0]);
    assert!(!r.exists(".gitattributes"));
    let all = ["*.psd", "a b.txt", "#x.bin", "-la", "bản vẽ/**"].map(String::from);
    track(&r.path, &all).unwrap();
    let mut listed = patterns(&r.path).unwrap();
    listed.sort();
    let mut expected = all.to_vec();
    expected.sort();
    assert_eq!(listed, expected);
    assert!(ready(&r.path).unwrap());
    // Tệp có sẵn hiện là đã thay đổi, để còn commit lại nó.
    let changed: Vec<_> = status(&r.path).unwrap().files.into_iter().map(|f| f.path).collect();
    assert_eq!(changed, ["a b.psd", ".gitattributes"]);
    r.git(&["add", "-A"]);
    r.git(&["commit", "-q", "-m", "ba"]);
    assert!(pointer(&r, "HEAD:a b.psd") && !pointer(&r, "HEAD:c.txt"));

    for pattern in &all[1..] {
        untrack(&r.path, pattern).unwrap();
    }
    assert_eq!(patterns(&r.path).unwrap(), ["*.psd"]);
    // Mẫu trong thư mục con thì không sửa được từ đây nên không hiện, và phần loại trừ cũng vậy.
    r.write("trong/.gitattributes", "*.zip filter=lfs diff=lfs merge=lfs -text\n");
    r.write(".gitattributes", "*.psd filter=lfs diff=lfs merge=lfs -text lockable\nnho.psd !filter !diff !merge\n");
    assert_eq!(patterns(&r.path).unwrap(), ["*.psd"]);

    // LFS đọc file mà đường nối trỏ tới, còn Git thì không. Máy này không tạo được đường nối tới file nên thay bằng thư mục.
    for file in [".gitattributes", "trong/.gitattributes"] {
        let r = Repo::new();
        r.commit(file, "", "một");
        fs::remove_file(r.path.join(file)).unwrap();
        junction(&r.path.join(file.replace('/', "\\")), &r.path.join(".git"));
        let linked = Err(format!("LINKED\t{file}"));
        assert_eq!(track(&r.path, &["*.psd".into()]), linked);
        assert_eq!(untrack(&r.path, "*.psd"), linked);
        assert_eq!(patterns(&r.path).map(drop), linked);
    }
}

#[test]
fn bringing_the_large_files() {
    let up = sent();
    let to = TempDir::new().unwrap();
    let path = to.path().join("c");
    let url = up.git(&["remote", "get-url", "origin"]);
    git_global().env("GIT_LFS_SKIP_SMUDGE", "1").args(["clone", "-q", &url]).args([&path]).ok().unwrap();
    let run = Running::default();
    let here = |what, remote| content(&path, what, remote, &run);
    let text = || fs::read_to_string(path.join("a.png")).unwrap();
    assert!(text().starts_with("version https://git-lfs"));
    here(Content::Checkout, None).unwrap();
    assert!(text().starts_with("version https://git-lfs"));
    here(Content::Fetch, Some("origin")).unwrap();
    assert!(text().starts_with("version https://git-lfs"));
    here(Content::Checkout, None).unwrap();
    assert_eq!(text(), "ảnh");

    fs::remove_dir_all(path.join(".git/lfs/objects")).unwrap();
    fs::remove_file(path.join("a.png")).unwrap();
    git(&path).env("GIT_LFS_SKIP_SMUDGE", "1").args(["checkout", "-q", "."]).ok().unwrap();
    here(Content::Pull, Some("origin")).unwrap();
    assert_eq!(text(), "ảnh");
    assert_eq!(git(&path).args(["status", "--porcelain"]).ok().unwrap(), "");
    // Tên lạ thì LFS coi là một thư mục.
    assert_eq!(here(Content::Pull, Some("la")), Err("UNKNOWN_REMOTE\tla".into()));
    assert_eq!(here(Content::Fetch, Some("--all")), Err("BAD_NAME\t--all".into()));
}

/// Máy chủ LFS không có tệp nào.
fn empty_server() -> String {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", server.local_addr().unwrap());
    thread::spawn(move || {
        for mut stream in server.incoming().flatten() {
            let mut asked = String::new();
            let mut part = [0; 4096];
            // Yêu cầu là một dòng JSON, có mã của từng tệp.
            while !asked.trim_end().ends_with('}') {
                let n = stream.read(&mut part).unwrap();
                asked.push_str(&String::from_utf8_lossy(&part[..n]));
            }
            let oid = asked.split("\"oid\":\"").nth(1).unwrap()[..64].to_string();
            let body = format!(r#"{{"objects":[{{"oid":"{oid}","size":1,"error":{{"code":404,"message":"không có"}}}}]}}"#);
            let head = "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.git-lfs+json\r\nConnection: close\r\nContent-Length:";
            stream.write_all(format!("{head} {}\r\n\r\n{body}", body.len()).as_bytes()).unwrap();
        }
    });
    url
}

/// Chỉ bỏ bản cũ khi chắc chắn nơi chứa kho cũng có.
#[test]
fn pruning_only_drops_what_the_remote_has() {
    let r = Repo::with_remote();
    track(&r.path, &["*.png".into()]).unwrap();
    for (text, date) in [("cũ", "2020-01-01T00:00:00Z"), ("mới", "2020-02-01T00:00:00Z")] {
        r.write("a.png", text);
        r.git(&["add", "-A"]);
        git(&r.path).env("GIT_COMMITTER_DATE", date).args(["commit", "-q", "-m", text]).ok().unwrap();
    }
    r.git(&["push", "-q", "origin", "main"]);
    assert_eq!(stored(&r), 2);
    r.git(&["config", "lfs.url", &empty_server()]);
    let failed = content(&r.path, Content::Prune, None, &Running::default()).unwrap_err();
    assert!(failed.contains("missing on remote"), "{failed}");
    assert_eq!(stored(&r), 2);
    r.git(&["config", "--unset", "lfs.url"]);
    content(&r.path, Content::Prune, None, &Running::default()).unwrap();
    assert_eq!((stored(&r), r.read("a.png")), (1, "mới".into()));
}

/// Trong commit chỉ có mã của ảnh, app phải hiện chính ảnh đó.
#[test]
fn images_kept_by_lfs_are_shown() {
    let r = Repo::new();
    track(&r.path, &["*.png".into()]).unwrap();
    let id = r.commit("a.png", "cũ", "một");
    let two = r.commit("a.png", "mới", "hai");
    let file = |id: &str| commit_files(&r.path, id).unwrap().into_iter().find(|f| f.path == "a.png").unwrap();
    let text = |bytes: Vec<u8>| String::from_utf8(bytes).unwrap();
    let of = |id: &str, old| text(image_commit(&r.path, &file(id), old).unwrap());
    assert_eq!([of(&two, true), of(&two, false), of(&id, true)], ["cũ", "mới", ""]);
    r.write("a.png", "đang sửa");
    r.git(&["add", "a.png"]);
    let staged = status(&r.path).unwrap().files.remove(0);
    let side = |old| text(image_file(&r.path, &staged, true, old).unwrap());
    assert_eq!([side(true), side(false)], ["mới", "đang sửa"]);
    // Chưa lấy về thì chỉ có mã.
    fs::remove_dir_all(r.path.join(".git/lfs/objects")).unwrap();
    assert!(of(&two, false).starts_with("version https://git-lfs"));
    let big = r.commit("a.png", &"x".repeat(20 * 1024 * 1024 + 1), "to");
    assert_eq!(image_commit(&r.path, &file(&big), false), Err("BIG_IMAGE".into()));
}

/// Chỉ lấy vài dòng của phần chữ thay cho tệp thật thì thành phần chữ hỏng, tệp trên đĩa mất theo. Nên chỉ làm nguyên tệp.
#[test]
fn files_kept_by_lfs_are_not_split_into_hunks() {
    let r = Repo::new();
    let line = "version https://git-lfs.github.com/spec/v1\n";
    track(&r.path, &["*.psd".into(), "*.bin".into()]).unwrap();
    r.write("a.psd", "một\n");
    r.write("d.bin", "một\n");
    r.write("b.csv", "1\n");
    r.write("c.md", &format!("1\n2\n3\n{line}5\n6\n7\n"));
    r.git(&["add", "-A"]);
    r.git(&["commit", "-q", "-m", "một"]);
    r.write("a.psd", "hai\n");
    // Tệp vừa được giao cho LFS, tệp vừa rời LFS, và tệp chữ chỉ nhắc tới LFS.
    track(&r.path, &["*.csv".into()]).unwrap();
    untrack(&r.path, "*.bin").unwrap();
    r.write("d.bin", "hai\n");
    r.write("b.csv", "2\n");
    r.write("c.md", &format!("1\n2\n3\n{line}5\n6\n8\n"));
    for staged in [false, true] {
        for (path, count) in [("a.psd", 0), ("b.csv", 0), ("d.bin", 0), ("c.md", 1)] {
            let diff = r.diff(path, staged);
            assert!(diff.text.contains(line), "{path}");
            assert_eq!(diff.hunks.len(), count, "{path} {staged}");
        }
        r.git(&["add", "-A"]);
    }
}
