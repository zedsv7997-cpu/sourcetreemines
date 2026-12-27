mod common;
use common::{Repo, junction};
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
    assert!(b.contains(&Branch {
        name: "nhánh/x".into(),
        id: second,
        remote: false,
        current: true,
        upstream: None,
        target: None
    }));
    assert!(b.contains(&Branch {
        name: "origin/main".into(),
        id: first,
        remote: true,
        current: false,
        upstream: None,
        target: None
    }));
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
fn first_diff_follows_the_list() {
    let r = Repo::new();
    for name in ["b.txt", "c.txt"] {
        r.write(name, "1\n");
    }
    r.commit("d.txt", "1\n", "một");
    r.write("a.txt", "mới\n");
    r.write("b.txt", "2\n");
    let id = r.commit("c.txt", "2\n", "hai");
    let first = |path, order| first_diff(&r.path, &id, path, order).unwrap().unwrap();
    // Như giao diện: xếp theo trạng thái rồi tới tên, hoặc chỉ theo tên.
    assert_eq!(first(None, "UMA").0.path, "b.txt");
    assert_eq!(first(None, "").0.path, "a.txt");
    assert_eq!(first(Some("không có"), "UMA").0.path, "b.txt");
    let (file, diff) = first(Some("c.txt"), "");
    assert_eq!((file.path.as_str(), file.id.as_str()), ("c.txt", id.as_str()));
    assert_eq!(diff.text, diff_commit(&r.path, &file).unwrap().text);
    r.git(&["commit", "-q", "--allow-empty", "-m", "rỗng"]);
    assert!(first_diff(&r.path, &r.git(&["rev-parse", "HEAD"]), None, "").unwrap().is_none());
    assert!(first_diff(&r.path, "--output=x", None, "").is_err());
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
    assert_eq!(identity(&config(&r.path).unwrap()), "Người Thử <t@example.com>");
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

/// Một commit nén còn vài trăm KB có thể mang nội dung hàng trăm MB: đưa hết lên giao diện thì app treo mỗi lần mở kho.
#[test]
fn a_huge_message_is_cut_and_said_so() {
    const MOST: usize = 64 * 1024;
    const NAME: usize = 4 * 1024;
    let r = Repo::new();
    let before = r.commit("a.txt", "1", "trước\n\nthân bài");
    let author = "X <x@y> 1200000000 +0000";
    let read = || log(&r.path, 1, LogView::ALL).unwrap().remove(0);
    let small = |c: &Commit| c.subject.len() + c.body.len() <= MOST && c.author.len() <= NAME && c.email.len() <= NAME;

    // Cắt ở đâu cũng không làm vỡ một chữ có dấu.
    for start in ["", "a", "ab"] {
        r.raw_commit(author, "", &format!("dài\n\n{start}{}", "ệ".repeat(1 << 20)));
        let c = read();
        assert!(c.cut && small(&c) && c.body.len() > MOST - 200, "{}", c.body.len());
        assert_eq!((c.subject.as_str(), c.body.trim_start_matches(start).trim_matches('ệ')), ("dài", ""));
    }
    let long = "A".repeat(1 << 20);
    for (author, message, shown) in [
        (author.to_string(), format!("{long}\n\nthân"), (&long[..MOST], "")),
        (format!("{long} <x@y> 1200000000 +0000"), "tên dài\n\nthân".into(), ("tên dài", "thân")),
        (format!("X <{long}> 1200000000 +0000"), "email dài\n\nthân".into(), ("email dài", "thân")),
    ] {
        let id = r.raw_commit(&author, "", &message);
        let c = read();
        assert!(c.cut && small(&c));
        // Những phần đứng sau phần bị cắt vẫn đúng chỗ.
        assert!((c.subject.as_str(), c.body.as_str()) == shown);
        assert_eq!((c.id, c.date), (id, 1_200_000_000));
        assert_eq!(c.refs, [RefLabel { name: "main".into(), kind: "head" }]);
    }
    // Những commit khác vẫn nguyên, và tìm được qua các commit dài.
    let all = log(&r.path, 500, LogView::ALL).unwrap();
    let old = all.last().unwrap();
    assert_eq!((all.len(), &old.id, old.body.as_str(), old.cut), (7, &before, "thân bài", false));
    assert_eq!(search(&r.path, LogView::ALL, "thân bài", 9).unwrap()[0].id, before);
}

/// Mỗi commit đều trong giới hạn mà cả trang vẫn có thể rất nặng. Commit ngắn thì luôn nguyên vẹn.
#[test]
fn a_page_of_long_messages_stays_small() {
    let r = Repo::new();
    let who = |name: &str| format!("{name} X <x@y> 1200000000 +0000\n");
    let commit = |message: String| format!("commit refs/heads/main\n{}data {}\n{message}\n", who("committer"), message.len());
    let mut all = commit("ngắn\n\nthân bài".into());
    for _ in 0..200 {
        all += &commit(format!("dài\n\n{}", "A".repeat(60_000)));
    }
    git(&r.path).args(["fast-import", "--quiet"]).stdin(all.into_bytes()).ok().unwrap();
    let page = log(&r.path, 500, LogView::ALL).unwrap();
    let size: usize = page.iter().map(|c| c.subject.len() + c.body.len()).sum();
    assert!(page.len() == 201 && size < 6 << 20, "{size}");
    assert_eq!((page[0].body.len(), page[0].cut, page[199].cut), (60_000, false, true));
    assert_eq!((page[200].body.as_str(), page[200].cut), ("thân bài", false));
}

/// Git chép nội dung commit sang hai chỗ này, và app đọc cả hai mỗi lần làm mới.
#[test]
fn a_huge_message_copied_by_git_is_not_sent_either() {
    let r = Repo::conflict();
    r.git(&["switch", "-q", "b"]);
    r.write("a.txt", "từ b lần nữa\n");
    r.git(&["add", "-A"]);
    let id = r.raw_commit("X <x@y> 1200000000 +0000", "", &"A".repeat(1 << 20));
    r.write("a.txt", "đang sửa\n");
    r.git(&["stash", "push", "-q"]);
    let stash = stashes(&r.path).unwrap().remove(0);
    assert!(stash.message.starts_with("WIP on b: ") && stash.message.len() <= 4096, "{}", stash.message.len());

    r.git(&["switch", "-q", "main"]);
    assert_ne!(git(&r.path).args(["cherry-pick", &id]).run().unwrap().code, 0);
    let s = status(&r.path).unwrap();
    // Đang merge thì ô ghi commit lấy nội dung này rồi ghi lại, nên không đưa ra một phần.
    assert_eq!((s.state.as_deref(), s.merge_msg.map(|text| text.len())), (Some("cherry-pick"), None));
}

/// Danh sách commit cha cũng bị cắt được, nhưng không được sinh ra mã của một commit không có thật.
#[test]
fn a_cut_list_of_parents_holds_only_real_ones() {
    let r = Repo::new();
    let parent = r.commit("a.txt", "1", "một");
    let (tree, who) = (r.git(&["write-tree"]), "X <x@y> 1200000000 +0000");
    let parents = format!("parent {parent}\n").repeat(200);
    let text = format!("tree {tree}\n{parents}author {who}\ncommitter {who}\n\ngộp\n");
    let write = git(&r.path).args(["hash-object", "-t", "commit", "-w", "--stdin", "--literally"]);
    let id = write.stdin(text.into_bytes()).ok().unwrap();
    r.git(&["update-ref", "HEAD", id.trim()]);
    let c = log(&r.path, 1, LogView::ALL).unwrap().remove(0);
    assert!(c.cut && c.parents.len() > 90 && c.parents.iter().all(|id| *id == parent), "{:?}", c.parents.last());
}

/// Vừa đúng giới hạn thì không mất chữ nào.
#[test]
fn a_long_message_that_fits_is_whole() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    let body = "ệ".repeat(20_000);
    r.raw_commit("X <x@y> 1200000000 +0000", "", &format!("dài\n\n{body}"));
    let c = log(&r.path, 1, LogView::ALL).unwrap().remove(0);
    assert_eq!((c.body, c.cut), (body.clone(), false));
    assert_eq!(last_commit(&r.path).unwrap().message, format!("dài\n\n{body}"));
}

/// Amend ghi lại đúng nội dung này, nên thiếu một phần thì thà không đưa ra.
#[test]
fn amending_never_starts_from_part_of_a_message() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.raw_commit("X <x@y> 1200000000 +0000", "", &"A".repeat(1 << 20));
    assert_eq!(last_commit(&r.path).unwrap_err(), "LONG_MESSAGE");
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

/// Từng dòng dưới dạng "mã ngắn|người viết|nội dung"; dòng chưa ghi thì mã là "-".
fn blamed(r: &Repo, path: &str, id: Option<&str>) -> Vec<String> {
    let short = |id: &str| if id.trim_matches('0').is_empty() { "-".into() } else { r.git(&["log", "-1", "--format=%s", id]) };
    let lines = blame(&r.path, path, id).unwrap().lines;
    lines.iter().map(|l| format!("{}|{}|{}", short(&l.id), l.author, l.text)).collect()
}

#[test]
fn blame_tells_who_wrote_each_line() {
    let r = Repo::new();
    r.commit("thư mục/[a] có dấu.txt", "một\nauthor Kẻ Gian\nba\n", "đầu");
    r.git(&["config", "user.name", "Người Khác"]);
    r.commit("thư mục/[a] có dấu.txt", "một\nauthor Kẻ Gian\nBA\r\n", "sửa ba");
    r.git(&["mv", "thư mục/[a] có dấu.txt", "tên mới.txt"]);
    r.git(&["commit", "-q", "-m", "đổi tên"]);
    r.write("tên mới.txt", "không\nmột\nauthor Kẻ Gian\nBA\r\n");
    assert_eq!(
        blamed(&r, "tên mới.txt", None),
        ["-|Not Committed Yet|không", "đầu|Người Thử|một", "đầu|Người Thử|author Kẻ Gian", "sửa ba|Người Khác|BA"]
    );
}

/// Git chỉ ghi tên một lần, còn app chép nó vào từng dòng: tên 1 MB với 2.000 dòng là 2 GB.
#[test]
fn blame_does_not_repeat_a_huge_name() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.write("a.txt", &"x\n".repeat(2000));
    r.git(&["add", "-A"]);
    r.raw_commit(&format!("{} <x@y> 1200000000 +0000", "ệ".repeat(100_000)), "", "tên dài");
    let b = blame(&r.path, "a.txt", None).unwrap();
    assert_eq!((b.lines.len(), b.cut), (2000, false));
    assert!(b.lines.iter().all(|l| l.author.starts_with("ệệ") && l.author.len() <= 200), "{}", b.lines[0].author.len());
}

#[test]
fn blame_at_a_commit() {
    let r = Repo::new();
    r.commit("a.txt", "1\n2\n", "đầu");
    let first = r.git(&["rev-parse", "HEAD"]);
    r.commit("a.txt", "1\nhai\n", "sau");
    fs::remove_file(r.path.join("a.txt")).unwrap();
    assert_eq!(blamed(&r, "a.txt", Some(&first)), ["đầu|Người Thử|1", "đầu|Người Thử|2"]);
    assert_eq!(blame(&r.path, "a.txt", None).unwrap_err(), "GONE\ta.txt");
    assert_eq!(blame(&r.path, "a.txt", Some("HEAD")).unwrap_err(), "BAD_ID");
}

#[test]
fn blame_of_odd_files() {
    let r = Repo::new();
    r.commit("trống.txt", "", "một");
    assert!(blame(&r.path, "trống.txt", None).unwrap().lines.is_empty());
    r.write("mới.txt", "chưa ghi\nkhông xuống dòng");
    r.git(&["add", "mới.txt"]);
    assert_eq!(blamed(&r, "mới.txt", None), ["-|Not Committed Yet|chưa ghi", "-|Not Committed Yet|không xuống dòng"]);
    r.commit("dài.txt", &format!("{}\nngắn\n", "x".repeat(3000)), "hai");
    let long = blame(&r.path, "dài.txt", None).unwrap();
    assert_eq!((long.cut, long.lines[0].text.len(), long.lines[1].text.as_str()), (true, 2000, "ngắn"));
    assert!(!blame(&r.path, "mới.txt", None).unwrap().cut);
}

/// Xem ai viết cũng như xem diff: không chạy chương trình đổi nội dung mà kho cài, và không đọc ra ngoài kho.
#[test]
fn blame_runs_nothing_and_stays_inside() {
    let r = Repo::new();
    r.commit(".gitattributes", "*.txt diff=x\n", "một");
    r.commit("a.txt", "1\n", "hai");
    r.git(&["config", "diff.x.textconv", "touch chay.dau; cat"]);
    let head = r.git(&["rev-parse", "HEAD"]);
    assert_eq!(blamed(&r, "a.txt", None), ["hai|Người Thử|1"]);
    assert_eq!(blamed(&r, "a.txt", Some(&head)), ["hai|Người Thử|1"]);
    assert!(!r.exists("chay.dau"));
    let away = r.path.parent().unwrap().join("ngoài");
    fs::create_dir(&away).unwrap();
    fs::write(away.join("x.txt"), "bí mật").unwrap();
    junction(&r.path.join("nối"), &away);
    for (path, error) in [("../ngoài/x.txt", "GONE"), ("nối/x.txt", "LINKED"), (".git/config", "GONE")] {
        assert_eq!(blame(&r.path, path, None).unwrap_err(), format!("{error}\t{path}"));
        assert!(blame(&r.path, path, Some(&head)).is_err());
    }
}

/// Ảnh giả: chỉ cần có byte 0 để Git coi là nhị phân.
fn png(name: &str) -> String {
    format!("\u{0}PNG {name}")
}

/// Bản cũ và bản mới của tệp ở phần Thay đổi. Bản nào không có thì rỗng.
fn sides(r: &Repo, path: &str, staged: bool) -> [String; 2] {
    let file = status(&r.path).unwrap().files.into_iter().find(|f| f.path == path).unwrap();
    [true, false].map(|old| String::from_utf8(image_file(&r.path, &file, staged, old).unwrap()).unwrap())
}

#[test]
fn both_images_of_a_change() {
    let r = Repo::new();
    r.commit("ảnh/[1] cũ.png", &png("ghi"), "một");
    r.write("ảnh/[1] cũ.png", &png("chọn"));
    r.git(&["add", "."]);
    r.write("ảnh/[1] cũ.png", &png("đĩa"));
    r.write("mới.png", &png("mới"));
    assert_eq!(sides(&r, "ảnh/[1] cũ.png", true), [png("ghi"), png("chọn")]);
    assert_eq!(sides(&r, "ảnh/[1] cũ.png", false), [png("chọn"), png("đĩa")]);
    assert_eq!(sides(&r, "mới.png", false), [String::new(), png("mới")]);
    r.git(&["add", "mới.png"]);
    assert_eq!(sides(&r, "mới.png", true), [String::new(), png("mới")]);
    fs::remove_file(r.path.join("ảnh/[1] cũ.png")).unwrap();
    assert_eq!(sides(&r, "ảnh/[1] cũ.png", false), [png("chọn"), String::new()]);
    r.git(&["commit", "-q", "-a", "-m", "hai"]);
    r.git(&["mv", "mới.png", "tên khác.png"]);
    assert_eq!(sides(&r, "tên khác.png", true), [png("mới"), png("mới")]);
}

#[test]
fn both_images_of_a_commit() {
    let r = Repo::new();
    let sides = |id: &str, path: &str| {
        let file = commit_files(&r.path, id).unwrap().into_iter().find(|f| f.path == path).unwrap();
        [true, false].map(|old| String::from_utf8(image_commit(&r.path, &file, old).unwrap()).unwrap())
    };
    r.commit("a.png", &png("một"), "một");
    let first = r.git(&["rev-parse", "HEAD"]);
    r.commit("a.png", &png("hai"), "hai");
    let second = r.git(&["rev-parse", "HEAD"]);
    r.git(&["mv", "a.png", "b.png"]);
    r.git(&["commit", "-q", "-m", "ba"]);
    let third = r.git(&["rev-parse", "HEAD"]);
    r.git(&["rm", "-q", "b.png"]);
    r.git(&["commit", "-q", "-m", "bốn"]);
    let last = r.git(&["rev-parse", "HEAD"]);
    assert_eq!(sides(&first, "a.png"), [String::new(), png("một")]);
    assert_eq!(sides(&second, "a.png"), [png("một"), png("hai")]);
    assert_eq!(sides(&third, "b.png"), [png("hai"), png("hai")]);
    assert_eq!(sides(&last, "b.png"), [png("hai"), String::new()]);
    // Tệp chưa theo dõi trong một bản cất nằm ở commit riêng, commit đó không có cha.
    r.write("cất.png", &png("cất"));
    r.git(&["stash", "-q", "-u"]);
    let stash = stashes(&r.path).unwrap().remove(0);
    let file = stash_files(&r.path, &stash.id).unwrap().remove(0);
    assert_eq!(file.status, '?');
    assert!(image_commit(&r.path, &file, true).unwrap().is_empty());
    assert_eq!(image_commit(&r.path, &file, false).unwrap(), png("cất").into_bytes());
}

/// Khi có xung đột thì hai bản là của hai bên, để biết nên lấy bên nào.
#[test]
fn both_images_of_a_conflict() {
    let r = Repo::new();
    r.commit("a.png", &png("gốc"), "gốc");
    r.git(&["switch", "-q", "-c", "b"]);
    r.commit("a.png", &png("bên kia"), "b");
    r.git(&["switch", "-q", "main"]);
    r.commit("a.png", &png("bên này"), "main");
    assert!(git(&r.path).args(["merge", "b"]).ok().is_err());
    assert_eq!(sides(&r, "a.png", false), [png("bên này"), png("bên kia")]);
}

#[test]
fn images_stay_inside_the_repo_and_small() {
    let r = Repo::new();
    r.write("trong.png", &png("được"));
    let away = r.path.parent().unwrap().join("ngoài");
    fs::create_dir(&away).unwrap();
    fs::write(away.join("x.png"), "bí mật").unwrap();
    junction(&r.path.join("nối"), &away);
    let mut file = status(&r.path).unwrap().files.into_iter().find(|f| f.path == "trong.png").unwrap();
    for (path, error) in [("../ngoài/x.png", "GONE"), ("nối/x.png", "LINKED"), (".git/config", "GONE")] {
        file.path = path.into();
        assert_eq!(image_file(&r.path, &file, false, false).unwrap_err(), format!("{error}\t{path}"));
    }
    let big = vec![0; 21 * 1024 * 1024];
    fs::write(r.path.join("to.png"), &big).unwrap();
    file.path = "to.png".into();
    assert_eq!(image_file(&r.path, &file, false, false).unwrap_err(), "BIG_IMAGE");
    r.git(&["add", "to.png"]);
    r.git(&["commit", "-q", "-m", "to"]);
    let file = CommitFile { status: 'A', path: "to.png".into(), orig: None, id: r.git(&["rev-parse", "HEAD"]) };
    assert_eq!(image_commit(&r.path, &file, false).unwrap_err(), "BIG_IMAGE");
    assert_eq!(image_commit(&r.path, &CommitFile { id: "HEAD".into(), ..file }, false).unwrap_err(), "BAD_ID");
}
