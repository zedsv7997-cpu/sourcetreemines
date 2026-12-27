mod common;
use common::{Repo, junction};
use std::fs;
use treemine_lib::{git::git, ops::*, read::*};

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

/// `git add -N` mới chỉ cho Git biết tên, chưa có bản nào để trở về: bỏ thay đổi là xóa tệp, không phải để lại một tệp rỗng.
#[test]
fn discard_a_file_git_only_knows_by_name_deletes_it() {
    let r = Repo::new();
    r.commit("cũ.txt", "một nội dung đủ dài để Git nhận ra là đổi tên\n", "một");
    r.write("mới.txt", "quý\n");
    r.git(&["add", "-N", "mới.txt"]);
    assert_eq!(st(&r), [" A mới.txt"]);
    discard(&r.path, &p(&["mới.txt"])).unwrap();
    assert!(st(&r).is_empty() && !r.exists("mới.txt"));

    // Tên cũ đã mất thì Git coi là đổi tên: tệp cũ trở lại.
    fs::rename(r.path.join("cũ.txt"), r.path.join("mới.txt")).unwrap();
    r.git(&["add", "-N", "mới.txt"]);
    assert_eq!(st(&r), [" R mới.txt"]);
    discard(&r.path, &p(&["mới.txt"])).unwrap();
    assert!(st(&r).is_empty() && !r.exists("mới.txt") && r.exists("cũ.txt"));
}

/// Tệp thành thư mục: lấy lại tệp là Git xóa luôn thư mục. Không chọn hết những gì trong đó thì không được đụng tới.
#[test]
fn discard_a_folder_that_replaced_a_file() {
    let r = Repo::new();
    r.commit("a", "gốc", "một");
    fs::remove_file(r.path.join("a")).unwrap();
    r.write("a/b", "1");
    r.write("c", "1");
    assert_eq!(discard(&r.path, &p(&["a", "c"])).unwrap_err(), "IN_THE_WAY\ta");
    assert!(r.exists("a/b") && r.exists("c"));
    discard(&r.path, &p(&["a", "a/b", "c"])).unwrap();
    assert!(st(&r).is_empty());
    assert_eq!(r.read("a"), "gốc");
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
    assert!(discard(&r.path, &p(&["lồng/"])).unwrap_err().starts_with("NESTED\t"));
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
    let l = log(&r.path, 500, LogView::ALL).unwrap();
    assert_eq!((l.len(), l[0].subject.as_str()), (1, "đúng"));
}

#[test]
fn failing_hook_returns_message() {
    let r = Repo::new();
    r.write(".git/hooks/pre-commit", "#!/bin/sh\necho 'lint hỏng' >&2\nexit 1\n");
    r.write("a.txt", "1");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    assert!(commit(&r.path, "x", false).unwrap_err().contains("lint hỏng"));
    assert!(log(&r.path, 500, LogView::ALL).unwrap().is_empty());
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
    resume(&r.path, Step::Abort).unwrap();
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
    assert_eq!(log(&r.path, 500, LogView::ALL).unwrap()[0].parents.len(), 2);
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
    assert!(stash_op(&r.path, 0, &seen.id, StashOp::Drop).unwrap_err().starts_with("STASH_CHANGED"));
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

fn names(r: &Repo) -> Vec<String> {
    log(&r.path, 500, LogView::ALL).unwrap().into_iter().map(|c| c.subject).collect()
}

#[test]
fn delete_branch_reports_what_is_lost() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.git(&["branch", "đã-gộp"]);
    r.git(&["switch", "-q", "-c", "feat/riêng"]);
    r.commit("a.txt", "2", "hai");
    r.commit("a.txt", "3", "ba");
    r.git(&["switch", "-q", "main"]);
    assert_eq!(only_on(&r.path, "feat/riêng", false).unwrap(), 2);
    assert_eq!(only_on(&r.path, "đã-gộp", false).unwrap(), 0);
    // Có tag giữ lại thì không mất.
    r.git(&["tag", "giữ", "feat/riêng~1"]);
    assert_eq!(only_on(&r.path, "feat/riêng", false).unwrap(), 1);
    delete_branch(&r.path, "feat/riêng").unwrap();
    assert!(delete_branch(&r.path, "main").is_err());
    let left: Vec<_> = branches(&r.path).unwrap().into_iter().map(|b| b.name).collect();
    assert_eq!(left, ["main", "đã-gộp"]);
}

#[test]
fn tags_roundtrip() {
    let r = Repo::new();
    let first = r.commit("a.txt", "1", "một");
    let second = r.commit("a.txt", "2", "hai");
    create_tag(&r.path, "v1", &first, "").unwrap();
    create_tag(&r.path, "v2", &second, "Bản có chú thích").unwrap();
    let mut list = tags(&r.path).unwrap();
    list.sort_by(|a, b| a.name.cmp(&b.name));
    // Tag có chú thích trỏ tới commit, không phải tới chính nó.
    assert_eq!(list, [Tag { name: "v1".into(), id: first.clone() }, Tag { name: "v2".into(), id: second }]);
    assert_eq!(r.git(&["cat-file", "-t", "v2"]), "tag");
    assert!(create_tag(&r.path, "v1", &first, "").unwrap_err().contains("already exists"));
    assert!(create_tag(&r.path, "-d", &first, "").is_err());
    assert!(create_tag(&r.path, "có cách", &first, "").is_err());
    delete_tag(&r.path, "v1").unwrap();
    assert_eq!(tags(&r.path).unwrap().len(), 1);
}

#[test]
fn rebase_clean() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.git(&["switch", "-q", "-c", "b"]);
    r.commit("b.txt", "1", "ở b");
    r.git(&["switch", "-q", "main"]);
    r.commit("c.txt", "1", "ở main");
    r.git(&["switch", "-q", "b"]);
    rebase(&r.path, "main").unwrap();
    assert_eq!(names(&r), ["ở b", "ở main", "một"]);
}

/// Hai commit trên b đều đụng main: đi hết đường tiếp tục, bỏ qua và hủy.
fn rebasing() -> Repo {
    let r = Repo::conflict();
    r.git(&["switch", "-q", "b"]);
    r.commit("a.txt", "từ b lần 2\n", "sửa ở b lần 2");
    assert!(rebase(&r.path, "main").unwrap_err().contains("CONFLICT"));
    r
}

#[test]
fn rebase_conflict_continue() {
    let r = rebasing();
    let s = status(&r.path).unwrap();
    assert_eq!((s.state.as_deref(), s.rebasing.as_deref(), s.step, s.branch), (Some("rebase"), Some("b"), Some((1, 2)), None));
    assert!(resume(&r.path, Step::Continue).is_err(), "còn xung đột thì chưa đi tiếp được");
    r.write("a.txt", "đã gộp\n");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    assert!(resume(&r.path, Step::Continue).unwrap_err().contains("CONFLICT"));
    assert_eq!(status(&r.path).unwrap().step, Some((2, 2)));
    r.write("a.txt", "đã gộp lần 2\n");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    resume(&r.path, Step::Continue).unwrap();
    let s = status(&r.path).unwrap();
    assert_eq!((s.state, s.rebasing, s.branch.as_deref()), (None, None, Some("b")));
    assert_eq!(names(&r), ["sửa ở b lần 2", "sửa ở b", "sửa ở main", "gốc"]);
}

#[test]
fn rebase_skip_and_abort() {
    let r = rebasing();
    assert!(resume(&r.path, Step::Skip).unwrap_err().contains("CONFLICT"));
    resume(&r.path, Step::Skip).unwrap();
    assert_eq!(names(&r), ["sửa ở main", "gốc"]);

    let r = rebasing();
    resume(&r.path, Step::Abort).unwrap();
    assert_eq!(r.read("a.txt"), "từ b lần 2\n");
    assert_eq!(status(&r.path).unwrap().branch.as_deref(), Some("b"));
    assert!(resume(&r.path, Step::Abort).unwrap_err().starts_with("NO_STATE"));
}

/// `git am` ở terminal dừng giữa chừng thì cũng để lại thư mục rebase-apply, nhưng `git rebase` không làm tiếp được nó.
#[test]
fn applying_patches_can_be_finished_too() {
    let applying = || {
        let r = Repo::conflict();
        let patch = r.git(&["format-patch", "-1", "--stdout", "b"]) + "\n";
        assert!(git(&r.path).args(["am", "-3"]).stdin(patch.into_bytes()).ok().is_err());
        assert_eq!(status(&r.path).unwrap().state.as_deref(), Some("am"));
        r
    };
    let before = names(&Repo::conflict());
    for step in [Step::Abort, Step::Skip] {
        let r = applying();
        resume(&r.path, step).unwrap();
        assert_eq!((names(&r), status(&r.path).unwrap().state), (before.clone(), None));
    }
    let r = applying();
    r.write("a.txt", "đã sửa\n");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    resume(&r.path, Step::Continue).unwrap();
    assert_eq!((names(&r).len(), status(&r.path).unwrap().state), (before.len() + 1, None));
}

#[test]
fn rebase_with_local_changes_refused() {
    let r = Repo::conflict();
    r.write("a.txt", "chưa commit\n");
    assert!(rebase(&r.path, "b").is_err());
    assert_eq!(r.read("a.txt"), "chưa commit\n");
    assert_eq!(status(&r.path).unwrap().state, None);
}

#[test]
fn cherry_pick_clean_and_conflict() {
    let r = Repo::conflict();
    r.git(&["switch", "-q", "b"]);
    let extra = r.commit("b.txt", "1", "thêm b.txt");
    r.git(&["switch", "-q", "main"]);
    cherry_pick(&r.path, &extra).unwrap();
    assert!(r.exists("b.txt"));
    let clash = r.git(&["rev-parse", "b~1"]);
    assert!(cherry_pick(&r.path, &clash).unwrap_err().contains("CONFLICT"));
    let s = status(&r.path).unwrap();
    assert_eq!((s.state.as_deref(), s.branch.as_deref()), (Some("cherry-pick"), Some("main")));
    r.write("a.txt", "đã gộp\n");
    stage(&r.path, &p(&["a.txt"])).unwrap();
    resume(&r.path, Step::Continue).unwrap();
    assert_eq!(
        log(&r.path, 500, LogView::ALL).unwrap().iter().find(|c| c.refs.iter().any(|x| x.kind == "head")).unwrap().subject,
        "sửa ở b"
    );
}

#[test]
fn revert_commit_merge_and_conflict() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let second = r.commit("a.txt", "2\n", "hai");
    revert(&r.path, &second).unwrap();
    assert_eq!(r.read("a.txt"), "1\n");

    r.git(&["switch", "-q", "-c", "b"]);
    r.commit("b.txt", "1", "ở b");
    r.git(&["switch", "-q", "main"]);
    r.git(&["merge", "-q", "--no-ff", "--no-edit", "b"]);
    let merged = r.git(&["rev-parse", "HEAD"]);
    revert(&r.path, &merged).unwrap();
    assert!(!r.exists("b.txt") && r.exists("a.txt"));
    // Lấy lại đúng phần nhánh b mang vào.
    cherry_pick(&r.path, &merged).unwrap();
    assert!(r.exists("b.txt"));

    r.commit("a.txt", "5\n", "năm");
    assert!(revert(&r.path, &second).unwrap_err().contains("CONFLICT"));
    assert_eq!(status(&r.path).unwrap().state.as_deref(), Some("revert"));
    resume(&r.path, Step::Abort).unwrap();
    assert_eq!((status(&r.path).unwrap().state, r.read("a.txt").as_str()), (None, "5\n"));
}

#[test]
fn stash_files_include_untracked() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    r.write("a.txt", "2\n");
    r.write("mới có dấu.txt", "nội dung mới\n");
    stash_push(&r.path, "", true).unwrap();
    let id = stashes(&r.path).unwrap().remove(0).id;
    let files = stash_files(&r.path, &id).unwrap();
    assert_eq!(files.iter().map(|f| (f.status, f.path.as_str())).collect::<Vec<_>>(), [('M', "a.txt"), ('?', "mới có dấu.txt")]);
    assert!(diff_commit(&r.path, &files[0]).unwrap().text.contains("-1\n+2"));
    assert!(diff_commit(&r.path, &files[1]).unwrap().text.contains("+nội dung mới"));
    // Stash không gồm file mới thì không có phần đó.
    r.write("a.txt", "3\n");
    stash_push(&r.path, "", false).unwrap();
    let id = stashes(&r.path).unwrap().remove(0).id;
    assert_eq!(stash_files(&r.path, &id).unwrap().len(), 1);
}

/// Commit đã có sẵn nội dung đó thì không còn gì để thêm: Git dừng lại, "bỏ qua" phải thoát ra được.
#[test]
fn empty_cherry_pick_can_be_skipped() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let second = r.commit("a.txt", "2\n", "hai");
    assert!(cherry_pick(&r.path, &second).is_err());
    let s = status(&r.path).unwrap();
    assert_eq!((s.state.as_deref(), s.files.len()), (Some("cherry-pick"), 0));
    resume(&r.path, Step::Skip).unwrap();
    assert_eq!((status(&r.path).unwrap().state, names(&r).len()), (None, 2));

    revert(&r.path, &second).unwrap();
    assert!(revert(&r.path, &second).is_err());
    if status(&r.path).unwrap().state.is_some() {
        resume(&r.path, Step::Skip).unwrap();
    }
    assert_eq!((status(&r.path).unwrap().state, names(&r).len()), (None, 3));
}

/// Tag và nhánh cùng tên: thao tác với nhánh phải dùng đúng nhánh.
#[test]
fn branch_with_the_same_name_as_a_tag() {
    let r = Repo::new();
    let first = r.commit("a.txt", "1\n", "một");
    r.git(&["tag", "v1"]);
    create_branch(&r.path, "v1", &first).unwrap();
    let tip = r.commit("b.txt", "1\n", "chỉ có trên nhánh");
    checkout(&r.path, "main", false).unwrap();
    merge(&r.path, "v1").unwrap();
    assert_eq!(r.git(&["rev-parse", "HEAD"]), tip);
    r.git(&["reset", "-q", "--hard", &first]);
    r.commit("c.txt", "1\n", "của main");
    rebase(&r.path, "v1").unwrap();
    assert_eq!(r.git(&["rev-parse", "HEAD~1"]), tip);
    checkout(&r.path, "v1", false).unwrap();
    assert_eq!(status(&r.path).unwrap().branch.as_deref(), Some("v1"));
}

fn todo(id: &str, action: TodoAction, message: Option<&str>) -> Todo {
    Todo { id: id.into(), action, message: message.map(String::from) }
}

/// Một commit gốc rồi mỗi commit thêm một file cùng tên.
fn chain(names: &[&str]) -> (Repo, Vec<String>) {
    let r = Repo::new();
    r.commit("gốc", "1\n", "gốc");
    let ids = names.iter().map(|n| r.commit(n, "1\n", n)).collect();
    (r, ids)
}

fn subjects(r: &Repo) -> Vec<String> {
    r.git(&["log", "--format=%s"]).lines().map(String::from).collect()
}

#[test]
fn rearrange_moves_squashes_drops_and_renames() {
    use TodoAction::*;
    let (r, c) = chain(&["a", "b", "c", "d"]);
    // Hook của repo không được chặn việc đổi nội dung.
    r.write(".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");
    let text = "#9 gộp a và d\n\nthân \"có\" $dấu `lạ`\n# giữ dòng này";
    let list = [todo(&c[2], Pick, None), todo(&c[1], Drop, None), todo(&c[0], Pick, None), todo(&c[3], Fixup, Some(text))];
    rearrange(&r.path, &list).unwrap();
    assert_eq!(subjects(&r), ["#9 gộp a và d", "c", "gốc"]);
    assert_eq!(r.git(&["log", "-1", "--format=%B"]), text);
    assert_eq!(r.git(&["show", "--format=", "--name-only", "HEAD"]), "a\nd");
    assert!(!r.exists("b"));
    let s = status(&r.path).unwrap();
    assert_eq!((s.branch.as_deref(), s.state, s.files.len()), (Some("main"), None, 0));
    assert!(!r.exists(".git/treemine"));
}

#[test]
fn rearrange_can_reach_the_first_commit() {
    let (r, c) = chain(&["a"]);
    let root = r.git(&["rev-list", "--max-parents=0", "HEAD"]);
    rearrange(&r.path, &[todo(&c[0], TodoAction::Pick, Some("đứng đầu")), todo(&root, TodoAction::Pick, None)]).unwrap();
    assert_eq!(subjects(&r), ["gốc", "đứng đầu"]);
}

/// Dừng vì xung đột rồi mới tiếp tục: nội dung mới vẫn được dùng, và số bước không tính lệnh app chèn vào.
#[test]
fn rearrange_survives_a_conflict() {
    use TodoAction::*;
    let r = Repo::new();
    r.commit("a", "1\n", "gốc");
    let one = r.commit("a", "2\n", "một");
    let two = r.commit("a", "3\n", "hai");
    let three = r.commit("b", "1\n", "ba");
    let list = [todo(&two, Pick, Some("hai, viết lại")), todo(&one, Drop, None), todo(&three, Pick, Some("ba, viết lại"))];
    assert!(rearrange(&r.path, &list).unwrap_err().contains("CONFLICT"));
    let s = status(&r.path).unwrap();
    assert_eq!((s.state.as_deref(), s.rebasing.as_deref(), s.step), (Some("rebase"), Some("main"), Some((1, 3))));
    r.write("a", "3\n");
    stage(&r.path, &p(&["a"])).unwrap();
    resume(&r.path, Step::Continue).unwrap();
    assert_eq!(subjects(&r), ["ba, viết lại", "hai, viết lại", "gốc"]);
}

/// Repo tải về có thể để sẵn file ở đó, như `autostash` là bản cất mà Git tự lấy ra khi rebase xong.
#[test]
fn rearrange_ignores_what_was_already_there() {
    let (r, c) = chain(&["a"]);
    r.write("bay", "1\n");
    r.git(&["add", "bay"]);
    let stash = r.git(&["stash", "create"]);
    r.git(&["reset", "-q", "--hard"]);
    r.write(".git/treemine/autostash", &stash);
    rearrange(&r.path, &[todo(&c[0], TodoAction::Pick, Some("viết lại"))]).unwrap();
    assert_eq!(subjects(&r), ["viết lại", "gốc"]);
    assert!(!r.exists("bay"));
}

#[test]
fn rearrange_refuses_a_stale_or_merged_list() {
    use TodoAction::*;
    let (r, c) = chain(&["a", "b"]);
    let list = [todo(&c[1], Pick, None), todo(&c[0], Pick, None)];
    let newer = r.commit("c", "1\n", "thêm ở terminal");
    assert!(rearrange(&r.path, &list).unwrap_err().starts_with("BRANCH_CHANGED"));
    assert!(rearrange(&r.path, &[]).unwrap_err().starts_with("BRANCH_CHANGED"));
    assert_eq!(r.git(&["rev-parse", "HEAD"]), newer);

    r.git(&["switch", "-q", "-c", "b", &c[0]]);
    r.commit("d", "1\n", "ở b");
    r.git(&["switch", "-q", "main"]);
    r.git(&["merge", "-q", "--no-edit", "b"]);
    let head = r.git(&["rev-parse", "HEAD"]);
    assert!(rearrange(&r.path, &[todo(&newer, Pick, None), todo(&head, Pick, None)]).unwrap_err().starts_with("BRANCH_CHANGED"));
    assert_eq!(r.git(&["rev-parse", "HEAD"]), head);
}

#[test]
fn init_makes_a_repo_once() {
    let dir = tempfile::TempDir::new().unwrap();
    init(dir.path()).unwrap();
    assert_eq!(status(dir.path()).unwrap().oid, None);
    let config = dir.path().join(".git/config");
    let before = fs::read(&config).unwrap();
    init(dir.path()).unwrap();
    assert_eq!(fs::read(&config).unwrap(), before);
}

#[test]
fn web_address_of_remote() {
    let web = |url: &str| web_url(url);
    for url in
        ["https://github.com/a/b.git", "https://toi@github.com/a/b", "git@github.com:a/b.git", "ssh://git@github.com/a/b.git"]
    {
        assert_eq!(web(url).as_deref(), Some("https://github.com/a/b"), "{url}");
    }
    // Không phải trang web, hoặc có ký tự lạ có thể thành tham số của lệnh khác: không mở.
    for url in [
        "C:/kho/a",
        "../a",
        "file:///C:/a",
        "https://a.com/x&calc",
        "https://a.com/x y",
        "--upload-pack=calc",
        "http://a.com/b",
        "",
    ] {
        assert_eq!(web(url), None, "{url}");
    }
}

/// Thư mục nối (junction) trỏ ra ngoài kho: Git liệt kê file bên trong như file của kho, xóa là xóa file ở chỗ kia.
#[test]
fn discard_never_deletes_through_a_junction() {
    let r = Repo::new();
    r.commit("a.txt", "gốc", "một");
    r.write("a.txt", "sửa");
    let outside = r.path.parent().unwrap().join("ngoài");
    fs::create_dir_all(outside.join("sâu")).unwrap();
    fs::write(outside.join("sâu/quý.txt"), "quý").unwrap();
    junction(&r.path.join("nối"), &outside);
    assert_eq!(st(&r), [" ? nối/sâu/quý.txt", " M a.txt"]);
    assert_eq!(discard(&r.path, &p(&["a.txt", "nối/sâu/quý.txt"])), Err("LINKED\tnối/sâu/quý.txt".into()));
    assert!(outside.join("sâu/quý.txt").exists());
    assert_eq!(r.read("a.txt"), "sửa");
}

/// Git không đụng gì tới submodule mà vẫn báo xong, nên app phải nói rõ thay vì báo là đã bỏ.
#[test]
fn discard_submodule_refused() {
    let r = Repo::with_submodule();
    assert_eq!(discard(&r.path, &p(&["phu"])), Err("NESTED\tphu".into()));
}

#[test]
fn nested_repos_are_marked() {
    let r = Repo::with_submodule();
    r.git(&["init", "-q", "lồng"]);
    r.write("lồng/a.txt", "1");
    r.write("thường.txt", "1");
    let files = status(&r.path).unwrap().files;
    let mut nested: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.nested)).collect();
    nested.sort();
    assert_eq!(nested, [("lồng/", true), ("phu", true), ("thường.txt", false)]);
}

/// main và "b" xung đột đủ kiểu: cùng sửa, mỗi bên xóa một file, cùng thêm một file, mỗi bên đổi một file sang tên khác nhau.
fn all_conflicts() -> (Repo, Vec<String>) {
    let r = Repo::new();
    let names = p(&["[sửa].txt", "mình xóa.txt", "họ xóa.txt", "cùng thêm.txt", "tên cũ.txt", "tên b.txt", "tên main.txt"]);
    names[..3].iter().for_each(|f| r.write(f, "gốc\n"));
    r.write(&names[4], "đủ dài để Git nhận ra là đổi tên\n");
    r.commit("khác.txt", "gốc\n", "gốc");
    for (branch, gone, kept) in [("b", 2, [0, 1, 3]), ("main", 1, [0, 2, 3])] {
        r.git(&["switch", "-q", if branch == "b" { "-c" } else { "--no-guess" }, branch]);
        fs::remove_file(r.path.join(&names[gone])).unwrap();
        kept.iter().for_each(|i| r.write(&names[*i], &format!("từ {branch}\n")));
        fs::rename(r.path.join(&names[4]), r.path.join(format!("tên {branch}.txt"))).unwrap();
        r.git(&["add", "-A"]);
        r.git(&["commit", "-q", "-m", branch]);
    }
    merge(&r.path, "b").unwrap_err();
    (r, names)
}

#[test]
fn resolve_takes_one_side_whole() {
    for (side, tree) in [(Side::Mine, "HEAD^1^{tree}"), (Side::Theirs, "HEAD^2^{tree}")] {
        let (r, names) = all_conflicts();
        assert_eq!(status(&r.path).unwrap().files.iter().filter(|f| f.conflict).count(), 7);
        resolve(&r.path, &names, side).unwrap();
        assert!(status(&r.path).unwrap().files.iter().all(|f| !f.conflict && f.worktree == ' '));
        commit(&r.path, "gộp", false).unwrap();
        // Mọi thay đổi đều nằm ở các file xung đột, nên lấy một bên là ra đúng cả cây của bên đó.
        assert_eq!(r.git(&["rev-parse", "HEAD^{tree}"]), r.git(&["rev-parse", tree]), "{tree}");
        assert_eq!(st(&r), [""; 0]);
    }
}

#[test]
fn resolve_only_the_chosen_files() {
    let (r, names) = all_conflicts();
    resolve(&r.path, &names[..1], Side::Theirs).unwrap();
    assert_eq!(r.read(&names[0]), "từ b\n");
    assert_eq!(status(&r.path).unwrap().files.iter().filter(|f| f.conflict).count(), 6);
    // Có một file không còn xung đột thì không đụng file nào.
    let error = resolve(&r.path, &p(&["cùng thêm.txt", "khác.txt"]), Side::Mine).unwrap_err();
    assert_eq!(error, "RESOLVED\tkhác.txt");
    assert!(r.read("cùng thêm.txt").contains("<<<<<<<"));
}

#[test]
fn resolve_leaves_submodules_alone() {
    let r = Repo::with_submodule();
    let id = r.git(&["rev-parse", "HEAD:phu"]);
    let mut index = format!("0 {}\tphu\n", "0".repeat(id.len()));
    (1..=3).for_each(|stage| index += &format!("160000 {id} {stage}\tphu\n"));
    git(&r.path).args(["update-index", "--index-info"]).stdin(index.into_bytes()).ok().unwrap();
    assert_eq!(resolve(&r.path, &p(&["phu"]), Side::Theirs), Err("NESTED\tphu".into()));
}

#[test]
fn resolve_never_writes_through_a_junction() {
    let r = Repo::new();
    r.commit("d/a.txt", "gốc\n", "gốc");
    r.git(&["switch", "-q", "-c", "b"]);
    r.commit("d/a.txt", "từ b\n", "b");
    r.git(&["switch", "-q", "main"]);
    r.commit("d/a.txt", "từ main\n", "main");
    merge(&r.path, "b").unwrap_err();
    let outside = r.path.parent().unwrap().join("ngoài");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("a.txt"), "quý").unwrap();
    fs::remove_dir_all(r.path.join("d")).unwrap();
    junction(&r.path.join("d"), &outside);
    assert_eq!(resolve(&r.path, &p(&["d/a.txt"]), Side::Theirs), Err("LINKED\td/a.txt".into()));
    assert_eq!(fs::read_to_string(outside.join("a.txt")).unwrap(), "quý");
}

#[test]
fn rename_branch_keeps_its_upstream() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    rename_branch(&r.path, "main", "chính").unwrap();
    let s = status(&r.path).unwrap();
    assert_eq!((s.branch.as_deref(), s.upstream.as_deref()), (Some("chính"), Some("origin/main")));
    r.git(&["branch", "khác"]);
    assert!(rename_branch(&r.path, "chính", "khác").unwrap_err().contains("already exists"));
    for (name, to) in [("chính", "-m"), ("-m", "x"), ("chính", "")] {
        assert!(rename_branch(&r.path, name, to).unwrap_err().starts_with("BAD_NAME"), "{name} {to}");
    }
}

/// Không ở nhánh nào mà ghi thêm commit thì chuyển đi là không còn thấy chúng, nên phải đếm được để báo trước.
#[test]
fn checkout_commit_and_count_what_only_it_holds() {
    let r = Repo::new();
    let one = r.commit("a.txt", "1", "một");
    r.commit("a.txt", "2", "hai");
    checkout_commit(&r.path, &one).unwrap();
    let s = status(&r.path).unwrap();
    assert_eq!((s.branch, s.oid), (None, Some(one)));
    assert_eq!(orphans(&r.path).unwrap(), 0);
    r.commit("b.txt", "1", "lạc");
    r.commit("b.txt", "2", "lạc nữa");
    assert_eq!(orphans(&r.path).unwrap(), 2);
    r.git(&["tag", "giữ"]);
    assert_eq!(orphans(&r.path).unwrap(), 0);
    for id in ["--orphan", "main"] {
        assert_eq!(checkout_commit(&r.path, id), Err("BAD_ID".into()));
    }
}

#[test]
fn ignore_writes_lines_git_understands() {
    let r = Repo::new();
    let odd = ["thư mục/[a]/x#1 !.log", "#đầu.txt", "!than.txt"];
    for f in odd.iter().chain(&["a.txt", "b.log", "thư mục/c.log", "đệm/d.tmp", "đệm/sâu/e.txt", "đệm/sâu/f.txt"]) {
        r.write(f, "1");
    }
    let left = || {
        let mut v: Vec<_> = status(&r.path).unwrap().files.into_iter().map(|f| f.path).collect();
        v.sort();
        v
    };
    ignore(&r.path, &Ignore::Paths(p(&odd))).unwrap();
    let rest = [".gitignore", "a.txt", "b.log", "thư mục/c.log", "đệm/d.tmp", "đệm/sâu/e.txt", "đệm/sâu/f.txt"];
    assert_eq!(left(), rest);
    ignore(&r.path, &Ignore::Paths(p(&["đệm/sâu/"]))).unwrap();
    assert_eq!(left(), rest[..5]);
    ignore(&r.path, &Ignore::Extensions(p(&["log"]))).unwrap();
    assert_eq!(left(), [".gitignore", "a.txt", "đệm/d.tmp"]);
    ignore(&r.path, &Ignore::Pattern("đệm/*.tmp".into())).unwrap();
    assert_eq!(left(), [".gitignore", "a.txt"]);
}

#[test]
fn ignore_keeps_what_the_file_already_has() {
    let r = Repo::new();
    for (had, now) in [
        ("", "/x\n"),
        ("*.a", "*.a\n/x\n"),
        ("*.a\n", "*.a\n/x\n"),
        ("*.a\r\n*.b\r\n", "*.a\r\n*.b\r\n/x\r\n"),
        ("*.a\r\n*.b", "*.a\r\n*.b\r\n/x\r\n"),
    ] {
        r.write(".gitignore", had);
        ignore(&r.path, &Ignore::Paths(p(&["x"]))).unwrap();
        assert_eq!(r.read(".gitignore"), now);
    }
}

#[test]
fn stop_tracking_keeps_the_file() {
    let r = Repo::new();
    r.write("[id].txt", "1");
    r.commit("i.txt", "1", "một");
    stop_tracking(&r.path, &p(&["[id].txt"])).unwrap();
    assert_eq!(st(&r), [" ? [id].txt", "D  [id].txt"]);
    assert_eq!(r.read("[id].txt"), "1");
    // File lúc này hiện ở cả hai danh sách: bỏ thay đổi là xóa bản chưa được theo dõi.
    discard(&r.path, &p(&["[id].txt"])).unwrap();
    assert_eq!(st(&r), ["D  [id].txt"]);
}

#[test]
fn file_is_opened_only_from_the_repo() {
    let r = Repo::new();
    r.commit("xóa.txt", "1", "một");
    fs::remove_file(r.path.join("xóa.txt")).unwrap();
    r.write("có dấu/[x].txt", "1");
    let outside = r.path.parent().unwrap().join("ngoài");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("quý.txt"), "quý").unwrap();
    junction(&r.path.join("nối"), &outside);
    assert_eq!(file(&r.path, "có dấu/[x].txt"), Ok(r.path.join("có dấu/[x].txt")));
    assert_eq!(file(&r.path, "nối/quý.txt"), Err("LINKED\tnối/quý.txt".into()));
    for path in ["xóa.txt", "../ngoài/quý.txt", ".git/config"] {
        assert_eq!(file(&r.path, path), Err(format!("GONE\t{path}")));
    }
}

/// Từ 100 tệp trở lên thì Git ghi bằng nhiều tiến trình cùng lúc, một đường khác với các test ở trên.
#[test]
fn checkout_of_many_files_writes_every_one() {
    let r = Repo::new();
    r.commit("gốc.txt", "1\n", "gốc");
    r.git(&["switch", "-q", "-c", "nhiều"]);
    let name = |i: usize| format!("thư mục {}/tệp {i}.txt", i % 7);
    (0..300).for_each(|i| r.write(&name(i), &format!("dòng {i}\n")));
    r.git(&["add", "-A"]);
    r.git(&["commit", "-q", "-m", "nhiều tệp"]);
    checkout(&r.path, "main", false).unwrap();
    assert!(!r.exists(&name(0)));
    checkout(&r.path, "nhiều", false).unwrap();
    assert!((0..300).all(|i| r.read(&name(i)) == format!("dòng {i}\n")));
    assert!(status(&r.path).unwrap().files.is_empty());
}
