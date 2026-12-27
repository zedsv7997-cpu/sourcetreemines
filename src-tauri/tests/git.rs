mod common;
use common::Repo;
use treemine_lib::git::{git, git_global};

#[test]
fn ok_returns_stdout() {
    assert_eq!(git(&Repo::new().path).args(["rev-parse", "--is-inside-work-tree"]).ok().unwrap().trim(), "true");
}

#[test]
fn ok_err_has_git_message() {
    let dir = tempfile::tempdir().unwrap();
    let err = git(dir.path()).args(["status"]).ok().unwrap_err();
    assert!(err.contains("not a git repository"), "{err}");
}

#[test]
fn limit_cuts_output() {
    let r = Repo::new();
    r.commit("a.txt", &"x\n".repeat(200_000), "dài");
    let out = git(&r.path).args(["show", "HEAD:a.txt"]).limit(1000).run().unwrap();
    assert!(out.cut);
    assert_eq!(out.stdout.len(), 1000);
    let all = git(&r.path).args(["show", "HEAD:a.txt"]).limit(400_000).run().unwrap();
    assert!(!all.cut);
}

#[test]
fn stdin_reaches_git() {
    let out = git(&Repo::new().path).args(["stripspace"]).stdin(b"abc  \n\n\n".to_vec()).ok().unwrap();
    assert_eq!(out, "abc\n");
}

/// Bộ test chạy trong thư mục của chính repo này, cũng như app có thể được mở từ trong một repo cài bẫy.
#[test]
fn global_commands_ignore_the_folder_the_app_was_started_in() {
    let err = git_global().args(["rev-parse", "--git-dir"]).ok().unwrap_err();
    assert!(err.contains("not a git repository"), "{err}");
}

/// Repo thiếu file thì cả lệnh chỉ đọc cũng gọi máy chủ ghi trong repo, nhưng không được bật cửa sổ đăng nhập.
#[test]
fn reading_never_opens_a_login_window() {
    let show = ["-c", "alias.x=!echo $GCM_INTERACTIVE", "x"];
    let r = Repo::new();
    assert_eq!(git(&r.path).read_only().args(show).ok().unwrap().trim(), "never");
    assert_eq!(git(&r.path).args(show).ok().unwrap().trim(), "");
}

/// App chạy hàng chục lệnh chỉ đọc mỗi lần làm mới, gọi qua vỏ thì tốn gấp đôi số tiến trình.
#[test]
fn reading_skips_the_launcher_in_path() {
    let r = Repo::new();
    let out = git(&r.path).read_only().env("GIT_TRACE2_EVENT", "1").args(["rev-parse", "--git-dir"]).run().unwrap();
    assert!(out.stderr.contains("bin/git.exe"), "{}", out.stderr);
}
