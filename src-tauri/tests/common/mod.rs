#![allow(dead_code)]

use std::{fs, path::PathBuf};
use tempfile::TempDir;
use treemine_lib::{git::git, read::*};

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
        let sub = Repo { _dir: TempDir::new().unwrap(), path: r.path.join("phu") };
        sub.setup();
        sub.commit("a.txt", "2\n", "hai");
        r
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
