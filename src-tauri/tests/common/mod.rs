#![allow(dead_code)]

use std::{
    fs,
    io::{Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    process::Command,
    thread,
};
use tempfile::TempDir;
use treemine_lib::{git::git, ops::Pull, read::*};

/// Thư mục nối (junction) kiểu Windows, tạo được mà không cần quyền quản trị.
pub fn junction(link: &Path, to: &Path) {
    let made = Command::new("cmd").args(["/C", "mklink", "/J"]).args([link, to]).output().unwrap();
    assert!(made.status.success(), "{made:?}");
}

/// Các kho này qua địa chỉ web trên chính máy này, kho "x" nằm ở `<địa chỉ>/x`. Git không cho lấy submodule từ một thư mục, nên
/// test cần địa chỉ thật.
pub fn serve(repos: &[(&str, &Repo)]) -> String {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", server.local_addr().unwrap());
    let repos: Vec<_> = repos.iter().map(|(name, r)| (format!("/{name}/"), r.path.clone())).collect();
    thread::spawn(move || {
        for mut stream in server.incoming().flatten() {
            let repos = repos.clone();
            thread::spawn(move || {
                let (mut head, mut byte) = (Vec::new(), [0]);
                while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).is_ok_and(|n| n == 1) {
                    head.push(byte[0]);
                }
                let head = String::from_utf8_lossy(&head);
                let asked = head.split([' ', '?']).nth(1).unwrap_or_default();
                let body = repos.iter().find_map(|(name, path)| {
                    let file = asked.strip_prefix(name.as_str())?;
                    if file == "info/refs" {
                        git(path).args(["update-server-info"]).ok().unwrap();
                    }
                    fs::read(path.join(".git").join(file)).ok()
                });
                let status = if body.is_some() { "200 OK" } else { "404 Not Found" };
                let body = body.unwrap_or_default();
                let head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(&[head.as_bytes(), &body].concat());
            });
        }
    });
    url
}

/// Hộp Pull khi không đổi lựa chọn nào.
pub fn pull_main() -> Pull {
    Pull { remote: "origin".into(), branch: "main".into(), rebase: false, commit: true, log: false, no_ff: false }
}

/// Repo tạm có sẵn người commit; tự xóa khi hết test.
pub struct Repo {
    _dir: TempDir,
    pub path: PathBuf,
}

impl Repo {
    pub fn new() -> Repo {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("w");
        fs::create_dir(&path).unwrap();
        let r = Repo { _dir: dir, path };
        r.git(&["init", "-q", "-b", "main"]);
        r.setup();
        r
    }

    fn setup(&self) {
        self.git(&["config", "user.name", "Người Thử"]);
        self.git(&["config", "user.email", "t@example.com"]);
        self.git(&["config", "core.autocrlf", "false"]);
    }

    /// Bare repo cạnh repo này, đã gắn làm origin.
    pub fn with_remote() -> Repo {
        let r = Repo::new();
        let bare = r.path.parent().unwrap().join("r.git");
        r.git(&["init", "-q", "--bare", "-b", "main", bare.to_str().unwrap()]);
        r.git(&["remote", "add", "origin", bare.to_str().unwrap()]);
        r
    }

    /// Bản clone thứ hai của origin, đóng vai người khác.
    pub fn other(&self) -> Repo {
        let bare = self.path.parent().unwrap().join("r.git");
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("c");
        self.git(&["clone", "-q", bare.to_str().unwrap(), path.to_str().unwrap()]);
        let r = Repo { _dir: dir, path };
        r.setup();
        r
    }

    pub fn git(&self, args: &[&str]) -> String {
        git(&self.path).args(args).ok().unwrap_or_else(|e| panic!("git {args:?}: {e}")).trim_end().to_string()
    }

    pub fn write(&self, file: &str, text: &str) {
        let p = self.path.join(file);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    pub fn read(&self, file: &str) -> String {
        fs::read_to_string(self.path.join(file)).unwrap()
    }

    pub fn exists(&self, file: &str) -> bool {
        self.path.join(file).exists()
    }

    pub fn commit(&self, file: &str, text: &str, message: &str) -> String {
        self.write(file, text);
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", message]);
        self.git(&["rev-parse", "HEAD"])
    }

    /// Ghi thẳng một commit, để có những giá trị mà `git commit` không cho ghi. `author`: "Tên <email> giây +múi giờ".
    pub fn raw_commit(&self, author: &str, more: &str, message: &str) -> String {
        let (tree, parent) = (self.git(&["write-tree"]), self.git(&["rev-parse", "HEAD"]));
        let text =
            format!("tree {tree}\nparent {parent}\nauthor {author}\ncommitter X <x@y> 1200000000 +0000\n{more}\n{message}\n");
        let write = git(&self.path).args(["hash-object", "-t", "commit", "-w", "--stdin", "--literally"]);
        let id = write.stdin(text.into_bytes()).ok().unwrap().trim().to_string();
        self.git(&["update-ref", "HEAD", &id]);
        id
    }

    /// Repo có submodule "phu" đã được thêm commit mới, nên hiện là đã thay đổi.
    pub fn with_submodule() -> Repo {
        let (inner, r) = (Repo::new(), Repo::new());
        inner.commit("a.txt", "1\n", "một");
        r.git(&["-c", "protocol.file.allow=always", "submodule", "add", "-q", inner.path.to_str().unwrap(), "phu"]);
        r.git(&["commit", "-q", "-m", "submodule"]);
        r.sub("phu").commit("a.txt", "2\n", "hai");
        r
    }

    /// Submodule đang mở ở `path`, để chạy Git trong đó.
    pub fn sub(&self, path: &str) -> Repo {
        let sub = Repo { _dir: TempDir::new().unwrap(), path: self.path.join(path) };
        sub.setup();
        sub
    }

    /// Ghi vào kho một submodule ở `path` trỏ tới commit `id` của kho ở `url`, chưa mở.
    pub fn link(&self, path: &str, url: &str, id: &str) {
        for (key, value) in [("path", path), ("url", url)] {
            self.git(&["config", "--file", ".gitmodules", &format!("submodule.{path}.{key}"), value]);
        }
        self.point(path, id);
        // Có thư mục trống ở đó, như sau khi clone.
        fs::create_dir_all(self.path.join(path)).unwrap();
    }

    /// Đổi commit mà kho này ghi cho submodule.
    pub fn point(&self, path: &str, id: &str) {
        self.git(&["add", ".gitmodules"]);
        self.git(&["update-index", "--add", "--cacheinfo", &format!("160000,{id},{path}")]);
        self.git(&["commit", "-q", "-m", &format!("{path} tới {id}")]);
    }

    /// Khác biệt của một file như khi bấm vào nó trong phần Thay đổi. File không còn trong danh sách thì trống.
    pub fn diff(&self, path: &str, staged: bool) -> DiffText {
        let file = status(&self.path).unwrap().files.into_iter().find(|f| f.path == path);
        file.map_or(DiffText { text: String::new(), cut: false, hunks: vec![] }, |f| diff_file(&self.path, &f, staged).unwrap())
    }

    /// Như khi bấm vào một file của commit trong phần Lịch sử.
    pub fn diff_in(&self, id: &str, path: &str) -> DiffText {
        let file = commit_files(&self.path, id).unwrap().into_iter().find(|f| f.path == path).unwrap();
        diff_commit(&self.path, &file).unwrap()
    }

    /// main và nhánh "b" cùng sửa a.txt.
    pub fn conflict() -> Repo {
        let r = Repo::new();
        r.commit("a.txt", "gốc\n", "gốc");
        r.git(&["switch", "-q", "-c", "b"]);
        r.commit("a.txt", "từ b\n", "sửa ở b");
        r.git(&["switch", "-q", "main"]);
        r.commit("a.txt", "từ main\n", "sửa ở main");
        r
    }
}
