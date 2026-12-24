mod common;

use common::{Repo, junction};
use std::{
    fs,
    path::{Path, PathBuf},
    thread,
    time::Instant,
};
use treemine_lib::{
    git::git,
    ops::{self, Step},
    patches::{self, Apply, Mode, Source},
    read::*,
};

fn how(mode: Mode) -> Apply {
    Apply { mode, dry: false, strip: 1, base: String::new() }
}

fn apply(repo: &Path, file: &Path, how: &Apply) -> Result<(), String> {
    patches::apply(repo, file, how, &|| Ok(()))
}

/// Đường dẫn của một file nằm cạnh repo.
fn beside(r: &Repo, name: &str) -> PathBuf {
    r.path.parent().unwrap().join(name)
}

fn put(r: &Repo, name: &str, text: impl AsRef<[u8]>) -> PathBuf {
    let file = beside(r, name);
    fs::write(&file, text).unwrap();
    file
}

/// Repo khác có cùng lịch sử, đóng vai người nhận patch.
fn twin(r: &Repo, name: &str) -> Repo {
    let t = Repo::new();
    t.git(&["fetch", "-q", r.path.to_str().unwrap(), &format!("{name}:refs/heads/main"), "--update-head-ok"]);
    t.git(&["reset", "-q", "--hard"]);
    t
}

fn files(paths: &[&str]) -> Source {
    Source::Files(paths.iter().map(|p| p.to_string()).collect())
}

fn rows(r: &Repo) -> Vec<String> {
    status(&r.path).unwrap().files.iter().map(|f| format!("{}{} {}", f.index, f.worktree, f.path)).collect()
}

#[test]
fn a_patch_of_the_working_copy_brings_every_change_along() {
    let r = Repo::new();
    for name in ["sua.txt", "da chon.txt", "nua.txt", "xoa.txt", "xoa-chon.txt", "[cu].txt"] {
        r.write(name, &format!("một\nhai\nba\n{name}\n"));
    }
    fs::write(r.path.join("anh.bin"), [0, 1, 2, 255, 0]).unwrap();
    r.git(&["add", "-A"]);
    r.git(&["commit", "-q", "-m", "gốc"]);

    r.write("da chon.txt", "một\nHAI\nba\nda chon.txt\n");
    r.write("nua.txt", "MỘT\nhai\nba\nnua.txt\n");
    r.write("vua-them-vua-bo.txt", "x\n");
    r.git(&["add", "-A"]);
    fs::remove_file(r.path.join("vua-them-vua-bo.txt")).unwrap();
    r.git(&["rm", "-q", "xoa-chon.txt"]);
    r.git(&["mv", "[cu].txt", "mới.txt"]);
    r.write("nua.txt", "MỘT\nhai\nBA\nnua.txt\n");
    r.write("sua.txt", "một\r\nhai\r\nbốn\r\n");
    r.write("thư mục/chưa theo dõi.txt", "chào\n");
    r.write("trống.txt", "");
    fs::remove_file(r.path.join("xoa.txt")).unwrap();
    fs::write(r.path.join("anh.bin"), [9, 0, 255]).unwrap();
    // Cài đặt xem khác biệt của người dùng không được làm hỏng patch.
    for (key, value) in [("diff.noprefix", "true"), ("color.ui", "always"), ("diff.external", "false"), ("diff.context", "0")] {
        r.git(&["config", key, value]);
    }

    let before = rows(&r);
    let all: Vec<_> = status(&r.path).unwrap().files.into_iter().map(|f| f.path).collect();
    let file = beside(&r, "x.patch");
    patches::create(&r.path, &file, &Source::Files(all), false).unwrap();
    assert_eq!(rows(&r), before, "tạo patch không được đụng tới phần đã stage");
    assert!(fs::read_dir(r.path.join(".git")).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().contains("treemine")));

    let t = twin(&r, "main");
    assert!(!patches::has_commit(&r.path, &file).unwrap());
    apply(&t.path, &file, &how(Mode::Files)).unwrap();
    for name in ["sua.txt", "da chon.txt", "nua.txt", "mới.txt", "thư mục/chưa theo dõi.txt", "trống.txt", "anh.bin"] {
        assert_eq!(fs::read(t.path.join(name)).unwrap(), fs::read(r.path.join(name)).unwrap(), "{name}");
    }
    for name in ["xoa.txt", "xoa-chon.txt", "[cu].txt", "vua-them-vua-bo.txt"] {
        assert!(!t.exists(name), "{name}");
    }
    assert!(rows(&t).iter().all(|row| row.starts_with(' ')), "chỉ sửa file trên đĩa: {:?}", rows(&t));
}

#[test]
fn a_patch_takes_only_the_chosen_files() {
    let r = Repo::new();
    r.commit("[ab].txt", "1\n", "gốc");
    // Kho chưa có commit nào thì mọi file đều là mới.
    let first = Repo::new();
    for (repo, new) in [(&r, false), (&first, true)] {
        repo.write("[ab].txt", "2\n");
        repo.write("a.txt", "a\n");
        repo.write("b.txt", "b\n");
        repo.git(&["add", "b.txt"]);
        let file = beside(repo, "x.patch");
        patches::create(&repo.path, &file, &files(&["[ab].txt"]), false).unwrap();
        let text = fs::read_to_string(file).unwrap();
        let names: Vec<_> = text.lines().filter(|l| l.starts_with("diff ")).collect();
        assert_eq!(names, ["diff --git a/[ab].txt b/[ab].txt"]);
        assert_eq!(text.contains("new file mode"), new);
    }
}

#[test]
fn a_patch_of_commits_brings_the_same_commits_back() {
    for crlf in ["false", "true"] {
        let r = Repo::new();
        r.git(&["config", "core.autocrlf", crlf]);
        r.commit("a.txt", "một\nhai\nba\n", "gốc");
        r.git(&["branch", "goc"]);
        r.write("a.txt", "một\nHAI\nba\n");
        fs::write(r.path.join("anh.bin"), [0, 1, 2, 255, 0]).unwrap();
        r.git(&["add", "-A"]);
        let message = "[UI] sửa chữ\n\nVì #12.\n- một\n\nKý: ai đó";
        r.git(&["commit", "-q", "--author=Người Khác <khac@example.com>", "-m", message]);
        let one = r.git(&["rev-parse", "HEAD"]);
        r.write("b.txt", "một\r\nhai\r\n");
        r.git(&["add", "-A"]);
        r.git(&["commit", "-q", "-m", "thêm b"]);
        r.write("b.txt", "một\r\nHAI\r\n");
        r.git(&["commit", "-q", "-a", "-m", "sửa b"]);
        let (two, three) = (r.git(&["rev-parse", "HEAD~1"]), r.git(&["rev-parse", "HEAD"]));
        r.git(&["config", "format.coverLetter", "true"]);
        r.git(&["config", "format.attach", "true"]);

        let file = beside(&r, "x.patch");
        patches::create(&r.path, &file, &Source::Commits(vec![one, two, three]), false).unwrap();
        assert!(patches::has_commit(&r.path, &file).unwrap());
        let t = twin(&r, "goc");
        t.git(&["config", "core.autocrlf", crlf]);
        apply(&t.path, &file, &how(Mode::Commit)).unwrap();
        let log = |r: &Repo| r.git(&["log", "--format=%T %an <%ae> %at%n%B"]);
        assert_eq!(log(&t), log(&r), "autocrlf={crlf}");
        assert!(status(&t.path).unwrap().files.is_empty());
        // Patch có commit vẫn áp dụng được như thay đổi thường, cả ba commit một lúc.
        let t = twin(&r, "goc");
        t.git(&["config", "core.autocrlf", crlf]);
        apply(&t.path, &file, &how(Mode::Files)).unwrap();
        assert_eq!(t.read("b.txt"), "một\r\nHAI\r\n");
        assert_eq!(t.git(&["log", "--format=%s"]), "gốc");
    }
}

#[test]
fn one_file_per_commit_is_numbered_and_replaces_nothing() {
    let r = Repo::new();
    let one = r.commit("a.txt", "1\n", "một");
    let two = r.commit("a.txt", "2\n", "hai");
    let commits = || Source::Commits(vec![one.clone(), two.clone()]);
    patches::create(&r.path, &beside(&r, "sửa.v2.patch"), &commits(), true).unwrap();
    assert!(!beside(&r, "sửa.v2.patch").exists());
    // Commit đầu tiên của kho cũng làm thành patch được.
    let t = Repo::new();
    for name in ["sửa.v2-1.patch", "sửa.v2-2.patch"] {
        apply(&t.path, &beside(&r, name), &how(Mode::Commit)).unwrap();
    }
    assert_eq!(t.git(&["log", "--format=%s"]), "hai\nmột");

    put(&r, "x-2.patch", "của người dùng");
    let error = patches::create(&r.path, &beside(&r, "x.patch"), &commits(), true).unwrap_err();
    assert_eq!(error, "EXISTS\tx-2.patch");
    assert!(!beside(&r, "x-1.patch").exists());
    assert_eq!(fs::read_to_string(beside(&r, "x-2.patch")).unwrap(), "của người dùng");
}

/// Hỏi một commit gộp thì `git format-patch -1` lặng lẽ đưa ra một commit cũ hơn.
#[test]
fn what_changes_nothing_makes_no_patch() {
    let r = Repo::conflict();
    let head = |r: &Repo| r.git(&["rev-parse", "HEAD"]);
    let real = head(&r);
    r.git(&["merge", "-q", "-s", "ours", "-m", "gộp", "b"]);
    let merge = head(&r);
    r.git(&["commit", "-q", "--allow-empty", "-m", "trống"]);
    let commits = |ids: &[&String]| Source::Commits(ids.iter().map(|id| id.to_string()).collect());
    let file = beside(&r, "x.patch");
    for source in [commits(&[&merge]), commits(&[&real, &merge]), commits(&[&head(&r)]), files(&[]), files(&["a.txt"])] {
        assert_eq!(patches::create(&r.path, &file, &source, false), Err("EMPTY_PATCH".into()));
        assert!(!file.exists());
    }
}

const EDIT: &str = "--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-1\n+2\n";

#[test]
fn a_patch_can_go_to_the_index_or_only_be_tried() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    let file = put(&r, "x.patch", EDIT);
    apply(&r.path, &file, &Apply { dry: true, ..how(Mode::Files) }).unwrap();
    assert!(rows(&r).is_empty());
    apply(&r.path, &file, &how(Mode::Index)).unwrap();
    assert_eq!((r.git(&["show", ":a.txt"]), r.read("a.txt")), ("2".into(), "1\n".into()));
}

#[test]
fn names_in_a_patch_can_be_cut_and_put_under_a_folder() {
    let r = Repo::new();
    r.commit("trong/a.txt", "1\n", "gốc");
    let bare = put(&r, "x.patch", EDIT.replace("a/", "").replace("b/", ""));
    assert!(apply(&r.path, &bare, &how(Mode::Files)).is_err());
    for base in ["trong", "trong/", "trong\\"] {
        apply(&r.path, &bare, &Apply { strip: 0, base: base.into(), ..how(Mode::Files) }).unwrap();
        assert_eq!(r.read("trong/a.txt"), "2\n", "{base}");
        r.write("trong/a.txt", "1\n");
    }
    let deep = put(&r, "y.patch", EDIT.replace("a/", "x/y/trong/").replace("b/", "x/y/trong/"));
    apply(&r.path, &deep, &Apply { strip: 2, ..how(Mode::Files) }).unwrap();
    assert_eq!(r.read("trong/a.txt"), "2\n");
    for base in ["..", "trong/../..", "C:/Windows", "/x", ".git"] {
        let how = Apply { base: base.into(), ..how(Mode::Files) };
        assert_eq!(apply(&r.path, &bare, &how), Err(format!("BAD_NAME\t{base}")));
    }
}

#[test]
fn a_patch_that_does_not_fit_changes_nothing() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    r.commit("b.txt", "1\n", "thêm b");
    let good = r.commit("a.txt", "2\n", "được");
    let bad = r.commit("b.txt", "2\n", "hỏng");
    let file = beside(&r, "x.patch");
    patches::create(&r.path, &file, &Source::Commits(vec![good, bad]), false).unwrap();
    r.git(&["reset", "-q", "--hard", "HEAD~2"]);
    r.commit("b.txt", "khác\n", "khác");
    r.commit("c.txt", "1\n", "thêm c");
    r.write("c.txt", "đang sửa\n");
    r.write("mới.txt", "chưa theo dõi\n");
    let head = r.git(&["rev-parse", "HEAD"]);

    for mode in [Mode::Files, Mode::Index, Mode::Commit] {
        for staged in [false, true] {
            if staged {
                r.git(&["add", "c.txt"]);
            }
            let before = rows(&r);
            let error = apply(&r.path, &file, &how(mode)).unwrap_err();
            assert!(error.contains("b.txt") || error.contains("Dirty index"), "{error}");
            assert_eq!((r.git(&["rev-parse", "HEAD"]), rows(&r)), (head.clone(), before));
            assert_eq!((r.read("a.txt"), r.read("b.txt"), r.read("c.txt")), ("1\n".into(), "khác\n".into(), "đang sửa\n".into()));
            assert_eq!(status(&r.path).unwrap().state, None);
            r.git(&["reset", "-q", "c.txt"]);
        }
    }
}

/// Áp dụng như commit mà hỏng thì app tự hủy: không được hủy nhầm việc người dùng đang làm dở.
#[test]
fn what_was_already_in_progress_stays() {
    let r = Repo::conflict();
    let file = beside(&r, "x.patch");
    patches::create(&r.path, &file, &Source::Commits(vec![r.git(&["rev-parse", "b"])]), false).unwrap();
    for start in [&["merge", "b"][..], &["rebase", "b"], &["cherry-pick", "b"], &["am", file.to_str().unwrap()]] {
        assert_ne!(git(&r.path).args(start).run().unwrap().code, 0, "{start:?}");
        let before = (status(&r.path).unwrap().state, rows(&r), r.read("a.txt"));
        assert!(before.0.is_some());
        assert_eq!(apply(&r.path, &file, &how(Mode::Commit)), Err("UNFINISHED".into()), "{start:?}");
        assert_eq!((status(&r.path).unwrap().state, rows(&r), r.read("a.txt")), before, "{start:?}");
        match start[0] {
            "am" => r.git(&["am", "--abort"]),
            _ => ops::resume(&r.path, Step::Abort).map(|()| String::new()).unwrap(),
        };
    }
}

/// Patch tạo file `\\192.0.2.98\x`.
const BASE64: &str = "ZGlmZiAtLWdpdCBhL1xcMTkyLjAuMi45OFx4IGIvXFwxOTIuMC4yLjk4XHgKbmV3IGZpbGUgbW9kZSAxMDA2NDQK";

fn new_file(name: &str) -> String {
    format!("--- /dev/null\n+++ {name}\n@@ -0,0 +1 @@\n+x\n")
}

/// Git hỏi tới file trước rồi mới từ chối tên, nên phải xem trước khi đưa patch cho Git. Có gọi ra ngoài thì mất 21 giây.
#[test]
fn a_patch_never_contacts_another_machine() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    let q = |name: &str| format!("\"b/{}\"", name.replace('\\', "\\\\"));
    let far = |n: u8| format!(r"\\192.0.2.{n}\x\a.txt");
    let git_new = |name: &str| format!("diff --git a/{name} b/{name}\nnew file mode 100644\n");
    let moved = |word: [&str; 2], name: &str| {
        format!("diff --git a/{name} b/b.txt\nsimilarity index 100%\n{} {name}\n{} b.txt\n", word[0], word[1])
    };
    let cases = [
        new_file(&format!("b/{}", far(83))),
        new_file(&far(84)),
        new_file(&q(&far(85))),
        new_file(r#""b/\134\134192.0.2.86\134x\134a.txt""#),
        new_file(r#""b/\057\057192.0.2.87/x/a.txt""#),
        new_file("b//\\192.0.2.88/x/a.txt"),
        new_file(r"b/\??\UNC\192.0.2.89\x\a.txt"),
        new_file(r"b/x/y/\\192.0.2.90\x\a.txt"),
        git_new("//192.0.2.91/x/a.txt"),
        git_new(r"\\192.0.2.92\x/a.txt"),
        moved(["rename from", "rename to"], &far(93)),
        moved(["rename old", "rename new"], &far(94)),
        moved(["copy from", "copy to"], &far(95)),
        format!("diff --git a/a.txt b/x\nsimilarity index 100%\nrename from a.txt\nrename to {}\n", far(96)),
        new_file("b/.lfsconfig"),
        new_file("b/.LFSConfig"),
        git_new(".lfsconfig"),
    ];
    let mail = |patch: &str| {
        format!("From {:040} Mon Sep 17 00:00:00 2001\nFrom: A <a@b.c>\nSubject: [PATCH] x\n\n---\n{patch}-- \n2.1\n", 1)
    };
    let began = Instant::now();
    let refused = |i: usize, patch: &String| {
        for text in [patch.clone(), patch.replace('\n', "\r\n"), mail(patch)] {
            let file = put(&r, &format!("{i}.patch"), &text);
            for (mode, strip) in [(Mode::Files, 0), (Mode::Files, 1), (Mode::Files, 3), (Mode::Index, 1), (Mode::Commit, 1)] {
                let error = apply(&r.path, &file, &Apply { strip, ..how(mode) }).unwrap_err();
                assert!(error.starts_with("FAR_PATCH\t"), "{i}, -p{strip}: {error}");
            }
            assert!(patches::has_commit(&r.path, &file).unwrap_err().starts_with("FAR_PATCH\t"), "{i}");
        }
    };
    let refused = &refused;
    thread::scope(|s| cases.iter().enumerate().for_each(|(i, patch)| drop(s.spawn(move || refused(i, patch)))));
    assert!(began.elapsed().as_secs() < 15, "{:?}", began.elapsed());
}

/// `git am` giải mã thư rồi mới tìm tên file, nên tên có thể không hiện ra trong nguyên văn.
#[test]
fn a_name_hidden_in_the_letter_is_found_too() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    let head = "From: A <a@b.c>\nSubject: [PATCH] x\nContent-Type: text/plain; charset=";
    let plain = new_file(r"b/\\192.0.2.97\x\a.txt");
    let cases = [
        // Đoạn "@@" ở lời nhắn đòi 500 dòng, để tên file ở ngay sau trông như nội dung.
        format!("{head}UTF-8\n\nlời nhắn\n@@ -1,500 +1,500 @@\n---\n{plain}"),
        format!("{head}UTF-8\nContent-Transfer-Encoding: quoted-printable\n\n{}", plain.replace('\\', "=5C")),
        format!("{head}UTF-8\nContent-Transfer-Encoding:\n base64\n\n{BASE64}\n"),
        format!("{head}UTF-7\n\n+AGQ-iff --git a/+AFwAXA-192.0.2.99+AFw-x b/+AFwAXA-192.0.2.99+AFw-x\nnew file mode 100644\n"),
    ];
    let began = Instant::now();
    let refused = &|i: usize, mail: &str| {
        let file = put(&r, &format!("{i}.patch"), mail);
        let error = apply(&r.path, &file, &how(Mode::Commit)).unwrap_err();
        assert!(error.starts_with("FAR_PATCH\t"), "{i}: {error}");
        assert!(patches::has_commit(&r.path, &file).unwrap_err().starts_with("FAR_PATCH\t"), "{i}");
    };
    thread::scope(|s| cases.iter().enumerate().for_each(|(i, mail)| drop(s.spawn(move || refused(i, mail)))));
    assert!(began.elapsed().as_secs() < 15, "{:?}", began.elapsed());
}

#[test]
fn ordinary_names_and_comments_are_not_mistaken_for_another_machine() {
    let r = Repo::new();
    let old = "-- xem https://example.com//x\n-- a // b\n++ c:\\\\d\n// \\\\may\\x\n-- \\\\may\\x\ngiữ\n";
    r.write("a.sql", old);
    r.write("thư mục/có \"ngoặc\".txt".replace('"', "'").as_str(), "1\n");
    r.git(&["add", "-A"]);
    r.git(&["commit", "-q", "-m", "gốc"]);
    r.write("a.sql", "giữ\n-- http://example.com//y\n");
    r.write("thư mục/có 'ngoặc'.txt", "2\n");
    r.git(&["commit", "-q", "-a", "-m", "sửa"]);
    let file = beside(&r, "x.patch");
    patches::create(&r.path, &file, &Source::Commits(vec![r.git(&["rev-parse", "HEAD"])]), false).unwrap();
    r.git(&["reset", "-q", "--hard", "HEAD~1"]);
    apply(&r.path, &file, &how(Mode::Commit)).unwrap();
    assert_eq!((r.read("a.sql"), r.read("thư mục/có 'ngoặc'.txt")), ("giữ\n-- http://example.com//y\n".into(), "2\n".into()));
}

/// Git xóa và sửa xuyên qua thư mục nối, tức là đụng tới file ở ngoài kho.
#[test]
fn a_patch_never_goes_through_a_folder_link() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    let away = beside(&r, "ngoai");
    fs::create_dir(&away).unwrap();
    fs::write(away.join("cu.txt"), "1\n").unwrap();
    junction(&r.path.join("noi"), &away);
    let delete = "--- a/noi/cu.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-1\n".to_string();
    let rename =
        "diff --git a/noi/cu.txt b/moi.txt\nsimilarity index 100%\nrename from noi/cu.txt\nrename to moi.txt\n".to_string();
    for patch in [delete, rename, EDIT.replace("a.txt", "noi/cu.txt"), new_file("b/noi/moi.txt")] {
        let file = put(&r, "x.patch", &patch);
        for mode in [Mode::Files, Mode::Index, Mode::Commit] {
            let error = apply(&r.path, &file, &how(mode)).unwrap_err();
            assert!(error.starts_with("LINKED\tnoi/"), "{error}");
        }
    }
    let inside: Vec<_> = fs::read_dir(&away).unwrap().flatten().map(|e| e.file_name()).collect();
    assert_eq!(inside, ["cu.txt"]);
    assert_eq!(fs::read_to_string(away.join("cu.txt")).unwrap(), "1\n");
}

#[test]
fn what_is_not_a_patch_is_named_so() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    for text in ["", "chào\n", "--- a\n+++ b\n", "\u{feff}"] {
        let file = put(&r, "x.txt", text);
        assert_eq!(patches::has_commit(&r.path, &file), Err("NOT_A_PATCH".into()), "{text:?}");
        assert_eq!(apply(&r.path, &file, &how(Mode::Files)), Err("NOT_A_PATCH".into()), "{text:?}");
    }
    let error = patches::has_commit(&r.path, &beside(&r, "không có.patch")).unwrap_err();
    assert!(error.contains("không có.patch"), "{error}");
}
