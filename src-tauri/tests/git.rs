mod common;
use common::Repo;
use sourcetreemine_lib::git::git;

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
    let id = git(&Repo::new().path).args(["hash-object", "--stdin"]).stdin(b"abc".to_vec()).ok().unwrap();
    assert_eq!(id.trim(), "f2ba8f84ab5c1bce84a7b441cb1959cfc7093b7f");
}
