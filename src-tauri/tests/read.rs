mod common;
use common::Repo;
use std::{fs, path::Path};
use treemine_lib::{git::git, read::*};

#[test]
fn unborn_repo() {
    let r = Repo::new();
    r.write("a.txt", "x");
    assert!(log(&r.path, 500, LogView::ALL).unwrap().is_empty());
    assert!(branches(&r.path).unwrap().is_empty());
    assert!(stashes(&r.path).unwrap().is_empty());
    let s = status(&r.path).unwrap();
    assert_eq!((s.branch.as_deref(), s.oid), (Some("main"), None));
    assert!(s.files[0].untracked);
}

#[test]
fn vietnamese_names() {
    let r = Repo::new();
    r.commit("thư mục/tệp có dấu.txt", "một\n", "đầu tiên");
    r.write("thư mục/tệp có dấu.txt", "hai\n");
    assert_eq!(status(&r.path).unwrap().files[0].path, "thư mục/tệp có dấu.txt");
    let c = &log(&r.path, 500, LogView::ALL).unwrap()[0];
    assert_eq!((c.subject.as_str(), c.author.as_str()), ("đầu tiên", "Người Thử"));
    assert_eq!(commit_files(&r.path, &c.id).unwrap()[0].path, "thư mục/tệp có dấu.txt");
    assert!(r.diff("thư mục/tệp có dấu.txt", false).text.contains("-một\n+hai"));
}

#[test]
fn rename_has_orig() {
    let r = Repo::new();
    r.commit("cũ.txt", "1\n2\n3\n4\n", "a");
    r.git(&["mv", "cũ.txt", "mới.txt"]);
    let f = status(&r.path).unwrap().files.remove(0);
    assert_eq!((f.path.as_str(), f.orig.as_deref(), f.index), ("mới.txt", Some("cũ.txt"), 'R'));
    assert!(r.diff("mới.txt", true).text.contains("rename from"));
    r.git(&["commit", "-q", "-m", "đổi tên"]);
    let id = r.git(&["rev-parse", "HEAD"]);
    let f = commit_files(&r.path, &id).unwrap().remove(0);
    assert_eq!((f.status, f.path.as_str(), f.orig.as_deref()), ('R', "mới.txt", Some("cũ.txt")));
    assert!(r.diff_in(&id, "mới.txt").text.contains("rename from"));
}

#[test]
fn ahead_behind() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    let o = r.other();
    o.commit("b.txt", "1", "người khác");
    o.git(&["push", "-q"]);
    r.commit("c.txt", "1", "của tôi");
    r.commit("c.txt", "2", "của tôi 2");
    r.git(&["fetch", "-q"]);
    let s = status(&r.path).unwrap();
    assert_eq!((s.upstream.as_deref(), s.ahead, s.behind), (Some("origin/main"), 2, 1));
}

#[test]
fn upstream_gone() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["config", "branch.main.remote", "origin"]);
    r.git(&["config", "branch.main.merge", "refs/heads/main"]);
    let s = status(&r.path).unwrap();
    assert_eq!((s.upstream.as_deref(), s.ahead, s.behind), (Some("origin/main"), 0, 0));
}

#[test]
fn conflict_state() {
    let r = Repo::conflict();
    assert!(treemine_lib::git::git(&r.path).args(["merge", "b"]).ok().is_err());
    let s = status(&r.path).unwrap();
    assert_eq!(s.state.as_deref(), Some("merge"));
    assert!(s.files[0].conflict);
    assert_eq!(s.files[0].path, "a.txt");
    assert_eq!(s.merge_msg.as_deref(), Some("Merge branch 'b'"));
    assert!(r.diff("a.txt", false).text.contains("<<<<<<<"));
}

/// Worktree phụ và submodule có .git là một file ghi đường dẫn, đầy đủ hoặc tương đối.
#[test]
fn conflict_state_in_linked_worktree() {
    let r = Repo::conflict();
    let dir = r.path.parent().unwrap().join("phụ");
    r.git(&["worktree", "add", "-q", dir.to_str().unwrap(), "b"]);
    assert_eq!(status(&dir).unwrap().state, None);
    let _ = git(&dir).args(["merge", "main"]).run();
    let merging = || {
        let s = status(&dir).unwrap();
        assert_eq!(s.state.as_deref(), Some("merge"));
        assert!(s.merge_msg.unwrap().starts_with("Merge branch 'main'"));
    };
    merging();
    let link = fs::read_to_string(dir.join(".git")).unwrap();
    let name = Path::new(link.trim()).file_name().unwrap().to_str().unwrap().to_string();
    fs::write(dir.join(".git"), format!("gitdir: ../w/.git/worktrees/{name}\n")).unwrap();
    merging();
}

#[test]
fn log_on_unborn_branch_and_detached_head() {
    let r = Repo::new();
    let subjects = || log(&r.path, 500, LogView::ALL).unwrap().into_iter().map(|c| c.subject).collect::<Vec<_>>();
    r.commit("a.txt", "1", "gốc");
    r.git(&["switch", "-q", "--orphan", "moi"]);
    assert_eq!(subjects(), ["gốc"]);
    r.git(&["switch", "-q", "--detach", "main"]);
    r.commit("a.txt", "2", "rời nhánh");
    assert_eq!(subjects(), ["rời nhánh", "gốc"]);
}

#[test]
fn log_parents_and_refs() {
    let r = Repo::with_remote();
    let first = r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    r.git(&["tag", "v1"]);
    r.git(&["switch", "-q", "-c", "nhánh/x"]);
    let second = r.commit("a.txt", "2", "hai");
    let l = log(&r.path, 500, LogView::ALL).unwrap();
    assert_eq!((l[0].id.as_str(), &l[0].parents), (second.as_str(), &vec![first.clone()]));
    let refs = |i: usize| l[i].refs.iter().map(|x| (x.name.as_str(), x.kind)).collect::<Vec<_>>();
    assert_eq!(refs(0), [("nhánh/x", "head")]);
    let mut on_first = refs(1);
    on_first.sort();
    assert_eq!(on_first, [("main", "branch"), ("origin/main", "remote"), ("v1", "tag")]);
    assert_eq!(log(&r.path, 1, LogView::ALL).unwrap().len(), 1);
    let b = branches(&r.path).unwrap();
    assert!(b.contains(&Branch { name: "nhánh/x".into(), id: second, remote: false, current: true }));
    assert!(b.contains(&Branch { name: "origin/main".into(), id: first, remote: true, current: false }));
}

#[test]
fn log_skips_stash() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.write("a.txt", "2");
    r.git(&["stash", "push", "-q", "-m", "tạm cất"]);
    assert_eq!(log(&r.path, 500, LogView::ALL).unwrap().len(), 1);
    let s = stashes(&r.path).unwrap();
    assert_eq!((s.len(), s[0].index, s[0].message.as_str()), (1, 0, "On main: tạm cất"));
}

#[test]
fn merge_diff_uses_first_parent() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.git(&["switch", "-q", "-c", "b"]);
    r.commit("b.txt", "từ b\n", "ở b");
    r.git(&["switch", "-q", "main"]);
    r.commit("c.txt", "từ main\n", "ở main");
    r.git(&["merge", "-q", "--no-edit", "b"]);
    let id = r.git(&["rev-parse", "HEAD"]);
    let files = commit_files(&r.path, &id).unwrap();
    assert_eq!(files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["b.txt"]);
    assert!(r.diff_in(&id, "b.txt").text.contains("+từ b"));
}

#[test]
fn root_commit_diff() {
    let r = Repo::new();
    let id = r.commit("a.txt", "đầu\n", "một");
    assert_eq!(commit_files(&r.path, &id).unwrap()[0].status, 'A');
    assert!(r.diff_in(&id, "a.txt").text.contains("+đầu"));
    let bad = CommitFile { status: 'A', path: "a.txt".into(), orig: None, id: "--output=x".into() };
    assert!(commit_files(&r.path, &bad.id).is_err());
    assert!(diff_commit(&r.path, &bad).is_err());
}

#[test]
fn untracked_diff() {
    let r = Repo::new();
    r.write("[id] mới.txt", "nội dung\n");
    assert!(r.diff("[id] mới.txt", false).text.contains("+nội dung"));
    // Đã bị xóa ngoài app mà danh sách chưa làm mới: phần khác biệt trống, không báo lỗi.
    let file = status(&r.path).unwrap().files.remove(0);
    fs::remove_file(r.path.join(&file.path)).unwrap();
    assert_eq!(diff_file(&r.path, &file, false).unwrap().text, "");
}

#[test]
fn binary_diff() {
    let r = Repo::new();
    r.write("a.bin", "a\0b");
    assert!(r.diff("a.bin", false).text.contains("Binary files"));
}

#[test]
fn long_diff_cut() {
    let r = Repo::new();
    r.write("a.txt", &"x\n".repeat(20_000));
    let d = r.diff("a.txt", false);
    assert!(d.cut);
    assert_eq!(d.text.lines().count(), 5000);
    r.write("b.txt", &"0123456789\n".repeat(1_000_000));
    assert!(r.diff("b.txt", false).cut);
}

#[test]
fn long_line_cut() {
    let r = Repo::new();
    r.write("a.txt", &"ệ".repeat(3_000_000));
    let d = r.diff("a.txt", false);
    assert!(d.cut);
    assert!(d.text.lines().all(|l| l.chars().count() <= 2000));
}

#[test]
fn last_commit_pushed() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một\n\nthân bài");
    assert!(!last_commit(&r.path).unwrap().pushed);
    r.git(&["push", "-q", "-u", "origin", "main"]);
    let l = last_commit(&r.path).unwrap();
    assert!(l.pushed);
    assert_eq!(l.message, "một\n\nthân bài");
    assert_eq!(log(&r.path, 500, LogView::ALL).unwrap()[0].body, "thân bài");
}

/// Đường dẫn do giao diện gửi xuống, không được đọc ra ngoài repo.
#[test]
fn diff_never_reads_outside_the_repo() {
    let r = Repo::new();
    r.write("trong.txt", "được");
    fs::write(r.path.parent().unwrap().join("mat.txt"), "bí mật").unwrap();
    let mut file = status(&r.path).unwrap().files.remove(0);
    assert!(diff_file(&r.path, &file, false).unwrap().text.contains("được"));
    let outside = r.path.parent().unwrap().join("mat.txt").to_str().unwrap().to_string();
    for path in ["../mat.txt".into(), "a/../../mat.txt".into(), outside.replace('\\', "/"), outside, "/mat.txt".into()] {
        file.path = path;
        assert_eq!(diff_file(&r.path, &file, false).err(), Some(format!("BAD_NAME\t{}", file.path)));
    }
}

#[test]
fn log_view_picks_branches_and_order() {
    let r = Repo::with_remote();
    let at = |day: u32, file: &str, subject: &str| {
        r.write(file, subject);
        r.git(&["add", "-A"]);
        let date = format!("2026-01-{day:02}T00:00:00+0000");
        treemine_lib::git::git(&r.path)
            .args(["commit", "-q", "-m", subject])
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .ok()
            .unwrap();
    };
    at(1, "a", "gốc");
    r.git(&["switch", "-q", "-c", "phu"]);
    at(2, "b", "phụ 1");
    at(4, "b", "phụ 2");
    r.git(&["push", "-q", "origin", "phu:xa"]);
    r.git(&["reset", "-q", "--hard", "HEAD~1"]);
    r.git(&["switch", "-q", "main"]);
    at(3, "a", "chính");
    let see = |all, remotes, date| {
        log(&r.path, 500, LogView { all, remotes, date }).unwrap().into_iter().map(|c| c.subject).collect::<Vec<_>>()
    };
    assert_eq!(see(true, true, true), ["phụ 2", "chính", "phụ 1", "gốc"]);
    assert_eq!(see(true, true, false), ["phụ 2", "phụ 1", "chính", "gốc"]);
    assert_eq!(see(true, false, true), ["chính", "phụ 1", "gốc"]);
    assert_eq!(see(false, true, true), ["chính", "gốc"]);
}

#[test]
fn author_email_and_identity() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    assert_eq!(log(&r.path, 1, LogView::ALL).unwrap()[0].email, "t@example.com");
    assert_eq!(identity(&r.path), "Người Thử <t@example.com>");
}

/// Kho cũ hay do công cụ khác tạo có thể mang ngày Git không đọc được: khi đó Git coi là 1970.
#[test]
fn broken_dates_are_still_dates() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    for (when, seconds) in [
        ("1200000000 +0700", 1_200_000_000),
        ("1200000000 +51800", 1_200_000_000),
        ("1200000000 -7500", 1_200_000_000),
        ("9999999999999 +0000", 0),
        ("-5 +0700", 0),
        ("hôm qua", 0),
        ("", 0),
    ] {
        r.raw_commit(&format!("X <x@y> {when}"), "", "ngày lạ");
        assert_eq!(log(&r.path, 1, LogView::ALL).unwrap()[0].date, seconds, "{when}");
    }
}

/// Tên người viết là do người gửi commit đặt, không được lấn sang ngày, nhãn hay tiêu đề.
#[test]
fn an_author_name_cannot_forge_the_other_fields() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    let name = "X\x1fgia@mao\x1f1\x1ftag: refs/tags/v9\x1fTiêu đề giả\x1f";
    let id = r.raw_commit(&format!("{name} <x@y> 1200000000 +0000"), "", "thật\n\nthân bài");
    let c = log(&r.path, 1, LogView::ALL).unwrap().remove(0);
    assert_eq!((c.id, c.author.as_str(), c.email.as_str()), (id, name, "x@y"));
    assert_eq!((c.date, c.subject.as_str(), c.body.as_str()), (1_200_000_000, "thật", "thân bài"));
    assert_eq!(c.refs, [RefLabel { name: "main".into(), kind: "head" }]);
}

/// `log.showSignature` in thêm lời của gpg vào giữa kết quả, và chạy chương trình ghi trong gpg.program.
#[test]
fn signed_commits_do_not_spill_gpg_output() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.write("gpg.sh", "#!/bin/sh\necho 'gpg: khong co khoa' >&2\ntouch da-chay\nexit 1\n");
    r.git(&["config", "gpg.program", r.path.join("gpg.sh").to_str().unwrap()]);
    r.git(&["config", "log.showSignature", "true"]);
    let sig = "gpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEz\n -----END PGP SIGNATURE-----\n";
    let id = r.raw_commit("X <x@y> 1200000000 +0000", sig, "đã ký");
    assert_eq!(log(&r.path, 1, LogView::ALL).unwrap()[0].id, id);
    assert_eq!(last_commit(&r.path).unwrap().message, "đã ký");
    assert!(!r.exists("da-chay"));
}

/// Submodule chỉ là một con trỏ tới commit nên không có đoạn nào để chọn riêng.
#[test]
fn submodule_change_is_shown_whole() {
    let r = Repo::with_submodule();
    for style in ["short", "log", "diff"] {
        r.git(&["config", "diff.submodule", style]);
        let d = r.diff("phu", false);
        assert!(d.text.contains("\n-Subproject commit ") && d.text.contains("\n+Subproject commit "), "{style}: {}", d.text);
        assert_eq!(d.hunks, [""; 0]);
    }
}

#[test]
fn search_covers_the_whole_history() {
    let r = Repo::new();
    r.commit("a.txt", "1", "Kim trong đáy BỂ\n\nthân có chữ lạ");
    for i in 0..6 {
        r.commit("a.txt", &format!("{i}!"), &format!("việc {i}"));
    }
    let id = r.raw_commit("Đỗ Ánh <anh@y> 1200000000 +0000", "", "khác");
    let find = |text: &str, count| -> Vec<String> {
        search(&r.path, LogView::ALL, text, count).unwrap().into_iter().map(|c| c.subject).collect()
    };
    assert_eq!(find("đáy bể", 9), ["Kim trong đáy BỂ"]);
    assert_eq!(find("chữ LẠ", 9), ["Kim trong đáy BỂ"]);
    assert_eq!(find("đỗ ánh", 9), ["khác"]);
    assert_eq!(find("anh@Y", 9), ["khác"]);
    assert_eq!(find(&id[..9].to_uppercase(), 9), ["khác"]);
    assert_eq!(find("việc", 2), ["việc 5", "việc 4"]);
    assert_eq!(find("--all", 9), [""; 0]);
}
