mod common;
use common::Repo;
use sourcetreemine_lib::{ops::*, read::*};
use std::fs;

fn p(paths: &[&str]) -> Vec<String> {
    paths.iter().map(|s| s.to_string()).collect()
}

/// "XY đường dẫn" cho từng file, đã sắp xếp.
fn st(r: &Repo) -> Vec<String> {
    let mut v: Vec<_> = status(&r.path).unwrap().files.iter().map(|f| format!("{}{} {}", f.index, f.worktree, f.path)).collect();
    v.sort();
    v
}

#[test]
fn stage_only_literal_path() {
    let r = Repo::new();
    r.write("[id].txt", "1");
    r.write("i.txt", "1");
    r.write("tệp có dấu.txt", "1");
    stage(&r.path, &p(&["[id].txt", "tệp có dấu.txt"])).unwrap();
    assert_eq!(st(&r), [" ? i.txt", "A  [id].txt", "A  tệp có dấu.txt"]);
}

#[test]
fn stage_deleted_file() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    fs::remove_file(r.path.join("a.txt")).unwrap();
    stage(&r.path, &p(&["a.txt"])).unwrap();
    assert_eq!(st(&r), ["D  a.txt"]);
}

#[test]
fn discard_only_literal_path() {
    let r = Repo::new();
    r.write("[id].txt", "gốc");
    r.commit("i.txt", "gốc", "một");
    r.write("[id].txt", "sửa");
    r.write("i.txt", "sửa");
    discard(&r.path, &p(&["[id].txt"])).unwrap();
    assert_eq!((r.read("[id].txt").as_str(), r.read("i.txt").as_str()), ("gốc", "sửa"));
}

#[test]
fn discard_keeps_staged_part() {
    let r = Repo::new();
    r.commit("a.txt", "gốc", "một");
    r.write("a.txt", "đã stage");
    r.git(&["add", "a.txt"]);
    r.write("a.txt", "chưa stage");
    discard(&r.path, &p(&["a.txt"])).unwrap();
    assert_eq!(r.read("a.txt"), "đã stage");
}

#[test]
fn discard_untracked_deletes() {
    let r = Repo::new();
    r.write("mới.txt", "1");
    r.write("giữ.txt", "1");
    discard(&r.path, &p(&["mới.txt"])).unwrap();
    assert!(!r.exists("mới.txt") && r.exists("giữ.txt"));
}

#[test]
fn discard_unknown_path_changes_nothing() {
    let r = Repo::new();
    r.commit("a.txt", "gốc", "một");
    r.write("a.txt", "sửa");
    r.write("mới.txt", "1");
    assert!(discard(&r.path, &p(&["a.txt", "mới.txt", "../ngoài.txt"])).is_err());
    assert_eq!(r.read("a.txt"), "sửa");
    assert!(r.exists("mới.txt"));
}

#[test]
fn discard_nested_repo_refused() {
    let r = Repo::new();
    fs::create_dir(r.path.join("lồng")).unwrap();
    r.git(&["init", "-q", "lồng"]);
    r.write("lồng/a.txt", "1");
    assert_eq!(st(&r), [" ? lồng/"]);
    assert!(discard(&r.path, &p(&["lồng/"])).unwrap_err().contains("repo khác"));
    assert!(r.exists("lồng/a.txt"));
}

#[test]
fn unstage_on_unborn() {
    let r = Repo::new();
    r.write("a.txt", "1");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    unstage(&r.path, &p(&["a.txt"])).unwrap();
    assert_eq!(st(&r), [" ? a.txt"]);
}

#[test]
fn unstage_rename() {
    let r = Repo::new();
    r.commit("cũ.txt", "1\n2\n3\n", "một");
    r.git(&["mv", "cũ.txt", "mới.txt"]);
    unstage(&r.path, &p(&["mới.txt"])).unwrap();
    assert_eq!(st(&r), [" ? mới.txt", " D cũ.txt"]);
}

#[test]
fn commit_keeps_hash_line() {
    let r = Repo::new();
    r.write("a.txt", "1");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    commit(&r.path, "#12 sửa lỗi\n\n# ghi chú", false).unwrap();
    assert_eq!(last_commit(&r.path).unwrap().message, "#12 sửa lỗi\n\n# ghi chú");
}

#[test]
fn amend_replaces() {
    let r = Repo::new();
    r.commit("a.txt", "1", "sai");
    commit(&r.path, "đúng", true).unwrap();
    let l = log(&r.path, 0).unwrap();
    assert_eq!((l.len(), l[0].subject.as_str()), (1, "đúng"));
}

#[test]
fn failing_hook_returns_message() {
    let r = Repo::new();
    r.write(".git/hooks/pre-commit", "#!/bin/sh\necho 'lint hỏng' >&2\nexit 1\n");
    r.write("a.txt", "1");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    assert!(commit(&r.path, "x", false).unwrap_err().contains("lint hỏng"));
    assert!(log(&r.path, 0).unwrap().is_empty());
}

#[test]
fn branch_dash_refused() {
    let r = Repo::new();
    let id = r.commit("a.txt", "1", "một");
    assert!(create_branch(&r.path, "-x", &id).is_err());
    assert!(checkout(&r.path, "-", false).is_err());
    assert!(merge(&r.path, "--abort").is_err());
    create_branch(&r.path, "tính-năng/đẹp", &id).unwrap();
    assert_eq!(status(&r.path).unwrap().branch.as_deref(), Some("tính-năng/đẹp"));
}

#[test]
fn checkout_remote_twice() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "origin", "main", "main:feat/x"]);
    let o = r.other();
    checkout(&o.path, "origin/feat/x", true).unwrap();
    let s = status(&o.path).unwrap();
    assert_eq!((s.branch.as_deref(), s.upstream.as_deref()), (Some("feat/x"), Some("origin/feat/x")));
    checkout(&o.path, "main", false).unwrap();
    checkout(&o.path, "origin/feat/x", true).unwrap();
    assert_eq!(status(&o.path).unwrap().branch.as_deref(), Some("feat/x"));
}

#[test]
fn merge_conflict_then_abort() {
    let r = Repo::conflict();
    assert!(merge(&r.path, "b").unwrap_err().contains("CONFLICT"));
    merge_abort(&r.path).unwrap();
    assert_eq!(r.read("a.txt"), "từ main\n");
    assert_eq!(status(&r.path).unwrap().state, None);
}

#[test]
fn merge_conflict_then_commit() {
    let r = Repo::conflict();
    merge(&r.path, "b").unwrap_err();
    assert!(discard(&r.path, &p(&["a.txt"])).is_err());
    r.write("a.txt", "đã gộp\n");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    commit(&r.path, &status(&r.path).unwrap().merge_msg.unwrap(), false).unwrap();
    assert_eq!(log(&r.path, 0).unwrap()[0].parents.len(), 2);
}

#[test]
fn reset_modes() {
    for (mode, expect) in [(ResetMode::Soft, vec!["M  a.txt"]), (ResetMode::Mixed, vec![" M a.txt"]), (ResetMode::Hard, vec![])] {
        let r = Repo::new();
        let first = r.commit("a.txt", "1", "một");
        r.commit("a.txt", "2", "hai");
        reset(&r.path, &first, mode).unwrap();
        assert_eq!(st(&r), expect);
        assert_eq!(status(&r.path).unwrap().oid, Some(first));
    }
}

#[test]
fn stash_roundtrip() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.write("a.txt", "2");
    r.write("mới.txt", "1");
    stash_push(&r.path, "tạm cất", true).unwrap();
    assert!(st(&r).is_empty());
    let s = stashes(&r.path).unwrap();
    stash_op(&r.path, 0, &s[0].id, StashOp::Apply).unwrap();
    assert_eq!(st(&r), [" ? mới.txt", " M a.txt"]);
    assert_eq!(stashes(&r.path).unwrap().len(), 1);
    stash_op(&r.path, 0, &s[0].id, StashOp::Drop).unwrap();
    assert!(stashes(&r.path).unwrap().is_empty());
}

#[test]
fn stash_changed_is_refused() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.write("a.txt", "2");
    stash_push(&r.path, "của app", false).unwrap();
    let seen = stashes(&r.path).unwrap().remove(0);
    r.write("a.txt", "3");
    r.git(&["stash", "push", "-q", "-m", "từ terminal"]);
    assert!(stash_op(&r.path, 0, &seen.id, StashOp::Drop).unwrap_err().contains("đã thay đổi"));
    assert_eq!(stashes(&r.path).unwrap().len(), 2);
}

#[test]
fn stash_pop_conflict_keeps_stash() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    r.write("a.txt", "2\n");
    stash_push(&r.path, "", false).unwrap();
    r.commit("a.txt", "3\n", "ba");
    let s = stashes(&r.path).unwrap().remove(0);
    assert!(stash_op(&r.path, 0, &s.id, StashOp::Pop).is_err());
    assert_eq!(stashes(&r.path).unwrap().len(), 1);
    let s = status(&r.path).unwrap();
    assert!(s.files[0].conflict && s.state.is_none());
}
