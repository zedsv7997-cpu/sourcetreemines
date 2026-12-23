mod common;
use common::Repo;
use sourcetreemine_lib::{ops::*, read::*};
use std::fs;

const X: &str = "x\n";

/// 60 dòng "dòng N", sửa các dòng được nêu.
fn lines(changed: &[usize]) -> String {
    (1..=60).map(|i| if changed.contains(&i) { format!("SỬA {i}\n") } else { format!("dòng {i}\n") }).collect()
}

fn hunks(r: &Repo, path: &str, staged: bool) -> Vec<String> {
    diff_file(&r.path, path, staged).unwrap().hunks
}

/// Nội dung file trong index.
fn index(r: &Repo, path: &str) -> String {
    r.git(&["show", &format!(":{path}")]) + "\n"
}

#[test]
fn stage_unstage_discard_one_hunk() {
    let r = Repo::new();
    r.commit("a.txt", &lines(&[]), "một");
    r.write("a.txt", &lines(&[5, 30, 55]));
    let h = hunks(&r, "a.txt", false);
    assert_eq!(h.len(), 3);

    hunk(&r.path, "a.txt", &h[1], HunkOp::Stage).unwrap();
    assert_eq!(index(&r, "a.txt"), lines(&[30]));
    assert_eq!(r.read("a.txt"), lines(&[5, 30, 55]));

    let left = hunks(&r, "a.txt", false);
    assert_eq!(left.len(), 2);
    hunk(&r.path, "a.txt", &left[1], HunkOp::Discard).unwrap();
    assert_eq!(r.read("a.txt"), lines(&[5, 30]));
    assert_eq!(index(&r, "a.txt"), lines(&[30]));

    hunk(&r.path, "a.txt", &hunks(&r, "a.txt", true)[0], HunkOp::Unstage).unwrap();
    assert_eq!(index(&r, "a.txt"), lines(&[]));
    assert_eq!(r.read("a.txt"), lines(&[5, 30]));
}

/// 40 khối 10 dòng giống hệt nhau; `odd` thì dòng thứ 6 của khối 30 khác các khối kia.
fn blocks(odd: bool) -> String {
    let line = |i: usize| if odd && i == 295 { "khác\n".to_string() } else { format!("b{}\n", i % 10) };
    (0..400).map(line).collect()
}

/// 100 dòng chèn ở đầu file đẩy mọi thứ xuống đúng 10 khối, nên chỗ sai trông giống hệt chỗ đúng.
#[test]
fn stage_right_place_when_lines_repeat() {
    let r = Repo::new();
    r.commit("a.txt", &blocks(false), "một");
    r.write("a.txt", &("mới\n".repeat(100) + &blocks(true)));
    let h = hunks(&r, "a.txt", false);
    assert_eq!(h.len(), 2);
    hunk(&r.path, "a.txt", &h[1], HunkOp::Stage).unwrap();
    assert!(index(&r, "a.txt") == blocks(true), "đoạn bị stage nhầm chỗ");
}

#[test]
fn unstage_and_discard_right_place_when_lines_repeat() {
    let top = "mới\n".repeat(100);
    for op in [HunkOp::Unstage, HunkOp::Discard] {
        let r = Repo::new();
        r.commit("a.txt", &blocks(true), "một");
        r.write("a.txt", &(top.clone() + &blocks(false)));
        let staged = op == HunkOp::Unstage;
        if staged {
            r.git(&["add", "a.txt"]);
        }
        let h = hunks(&r, "a.txt", staged);
        assert_eq!(h.len(), 2);
        hunk(&r.path, "a.txt", &h[1], op).unwrap();
        let now = if staged { index(&r, "a.txt") } else { r.read("a.txt") };
        assert!(now == top.clone() + &blocks(true), "đoạn bị gỡ nhầm chỗ");
    }
}

#[test]
fn stale_hunk_refused() {
    let r = Repo::new();
    r.commit("a.txt", &lines(&[]), "một");
    r.write("a.txt", &lines(&[5, 30]));
    let h = hunks(&r, "a.txt", false);
    r.write("a.txt", &lines(&[5, 31]));
    for op in [HunkOp::Stage, HunkOp::Discard] {
        assert!(hunk(&r.path, "a.txt", &h[1], op).unwrap_err().contains("đã thay đổi"));
    }
    assert_eq!(r.read("a.txt"), lines(&[5, 31]));
    assert_eq!(index(&r, "a.txt"), lines(&[]));
}

/// Máy này bật core.autocrlf: file trên đĩa là CRLF, trong Git là LF.
#[test]
fn crlf_files_keep_their_line_endings() {
    let crlf = |t: String| t.replace('\n', "\r\n");
    let r = Repo::new();
    r.git(&["config", "core.autocrlf", "true"]);
    r.commit("a.txt", &crlf(lines(&[])), "một");
    r.write("a.txt", &crlf(lines(&[5, 30])));
    let h = hunks(&r, "a.txt", false);
    hunk(&r.path, "a.txt", &h[0], HunkOp::Discard).unwrap();
    assert_eq!(r.read("a.txt"), crlf(lines(&[30])));
    hunk(&r.path, "a.txt", &hunks(&r, "a.txt", false)[0], HunkOp::Stage).unwrap();
    assert_eq!(index(&r, "a.txt"), lines(&[30]));
    assert!(status(&r.path).unwrap().files.iter().all(|f| f.worktree == ' '));
}

#[test]
fn odd_names_bytes_and_config() {
    let r = Repo::new();
    let name = "thư mục/[id] có dấu.txt";
    r.commit("thư mục/i có dấu.txt", "khác\n", "một");
    let bytes = |mid: &[u8]| [b"a\nb\nc\nd\n", mid, b"\ne\nf\ng\nh"].concat();
    fs::write(r.path.join(name), bytes(b"caf\xe9")).unwrap();
    r.git(&["add", "-A"]);
    r.git(&["commit", "-q", "-m", "hai"]);
    for (key, val) in
        [("diff.noprefix", "true"), ("diff.mnemonicPrefix", "true"), ("diff.context", "0"), ("apply.whitespace", "error")]
    {
        r.git(&["config", key, val]);
    }
    fs::write(r.path.join(name), bytes(b"th\xe9 \t")).unwrap();
    let h = hunks(&r, name, false);
    hunk(&r.path, name, &h[0], HunkOp::Stage).unwrap();
    let s = status(&r.path).unwrap();
    assert_eq!((s.files.len(), s.files[0].index, s.files[0].worktree), (1, 'M', ' '));
}

#[test]
fn only_plain_edits_offer_hunks() {
    let r = Repo::conflict();
    r.commit("đổi.txt", &lines(&[]), "hai");
    r.write("mới.txt", "1\n");
    assert!(hunks(&r, "mới.txt", false).is_empty());
    r.git(&["add", "mới.txt"]);
    assert!(hunks(&r, "mới.txt", true).is_empty());
    r.git(&["mv", "đổi.txt", "tên khác.txt"]);
    r.write("tên khác.txt", &lines(&[5]));
    assert_eq!(hunks(&r, "tên khác.txt", false).len(), 1);
    r.git(&["add", "-A"]);
    assert!(hunks(&r, "tên khác.txt", true).is_empty());
    r.git(&["reset", "-q", "--hard"]);
    merge(&r.path, "b").unwrap_err();
    assert!(hunks(&r, "a.txt", false).is_empty());
}

/// Diff dài bị cắt: đoạn nào không hiện trọn vẹn thì không có nút.
#[test]
fn cut_hunks_are_not_offered() {
    let r = Repo::new();
    r.commit("a.txt", &(lines(&[]) + &X.repeat(20)), "một");
    r.write("a.txt", &(lines(&[5]) + &X.repeat(20) + &"thêm\n".repeat(9000)));
    let d = diff_file(&r.path, "a.txt", false).unwrap();
    assert!(d.cut);
    assert_eq!((d.text.matches("\n@@ ").count(), d.hunks.len()), (2, 1));
    hunk(&r.path, "a.txt", &d.hunks[0], HunkOp::Stage).unwrap();
    assert_eq!(index(&r, "a.txt"), lines(&[5]) + &X.repeat(20));
}

#[test]
fn last_line_without_newline() {
    let r = Repo::new();
    let text = |n: &[usize]| lines(n).trim_end().to_string();
    r.commit("a.txt", &text(&[]), "một");
    r.write("a.txt", &text(&[3, 60]));
    let h = hunks(&r, "a.txt", false);
    hunk(&r.path, "a.txt", &h[1], HunkOp::Stage).unwrap();
    assert_eq!(r.git(&["show", ":a.txt"]), text(&[60]));
    hunk(&r.path, "a.txt", &hunks(&r, "a.txt", false)[0], HunkOp::Discard).unwrap();
    assert_eq!(r.read("a.txt"), text(&[60]));
}
