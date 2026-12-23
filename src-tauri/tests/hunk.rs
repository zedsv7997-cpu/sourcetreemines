mod common;
use common::Repo;
use sourcetreemine_lib::{git::git, ops::*, read::*};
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
    git(&r.path).args(["show", &format!(":{path}")]).ok().unwrap()
}

#[test]
fn stage_unstage_discard_one_hunk() {
    let r = Repo::new();
    r.commit("a.txt", &lines(&[]), "một");
    r.write("a.txt", &lines(&[5, 30, 55]));
    let h = hunks(&r, "a.txt", false);
    assert_eq!(h.len(), 3);

    hunk(&r.path, "a.txt", &h[1], None, HunkOp::Stage).unwrap();
    assert_eq!(index(&r, "a.txt"), lines(&[30]));
    assert_eq!(r.read("a.txt"), lines(&[5, 30, 55]));

    let left = hunks(&r, "a.txt", false);
    assert_eq!(left.len(), 2);
    hunk(&r.path, "a.txt", &left[1], None, HunkOp::Discard).unwrap();
    assert_eq!(r.read("a.txt"), lines(&[5, 30]));
    assert_eq!(index(&r, "a.txt"), lines(&[30]));

    hunk(&r.path, "a.txt", &hunks(&r, "a.txt", true)[0], None, HunkOp::Unstage).unwrap();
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
    hunk(&r.path, "a.txt", &h[1], None, HunkOp::Stage).unwrap();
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
        hunk(&r.path, "a.txt", &h[1], None, op).unwrap();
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
        assert!(hunk(&r.path, "a.txt", &h[1], None, op).unwrap_err().contains("CHANGED"));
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
    hunk(&r.path, "a.txt", &h[0], None, HunkOp::Discard).unwrap();
    assert_eq!(r.read("a.txt"), crlf(lines(&[30])));
    hunk(&r.path, "a.txt", &hunks(&r, "a.txt", false)[0], None, HunkOp::Stage).unwrap();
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
    hunk(&r.path, name, &h[0], None, HunkOp::Stage).unwrap();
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
    hunk(&r.path, "a.txt", &d.hunks[0], None, HunkOp::Stage).unwrap();
    assert_eq!(index(&r, "a.txt"), lines(&[5]) + &X.repeat(20));
}

#[test]
fn last_line_without_newline() {
    let r = Repo::new();
    let text = |n: &[usize]| lines(n).trim_end().to_string();
    r.commit("a.txt", &text(&[]), "một");
    r.write("a.txt", &text(&[3, 60]));
    let h = hunks(&r, "a.txt", false);
    hunk(&r.path, "a.txt", &h[1], None, HunkOp::Stage).unwrap();
    assert_eq!(r.git(&["show", ":a.txt"]), text(&[60]));
    hunk(&r.path, "a.txt", &hunks(&r, "a.txt", false)[0], None, HunkOp::Discard).unwrap();
    assert_eq!(r.read("a.txt"), text(&[60]));
}

/// Bật vài dòng trong đoạn đầu tiên.
fn pick(r: &Repo, path: &str, staged: bool, lines: &[usize], op: HunkOp) {
    hunk(&r.path, path, &hunks(r, path, staged)[0], Some(lines), op).unwrap();
}

#[test]
fn stage_unstage_discard_some_lines() {
    let r = Repo::new();
    r.commit("a.txt", "a\nb\nc\n", "một");
    r.write("a.txt", "a\nB\nB2\nc\nd\n");
    // Thân đoạn: " a", "-b", "+B", "+B2", " c", "+d"
    pick(&r, "a.txt", false, &[3, 5], HunkOp::Stage);
    assert_eq!(index(&r, "a.txt"), "a\nb\nB2\nc\nd\n");
    assert_eq!(r.read("a.txt"), "a\nB\nB2\nc\nd\n");
    // " a", " b", "+B2", " c", "+d"
    pick(&r, "a.txt", true, &[4], HunkOp::Unstage);
    assert_eq!(index(&r, "a.txt"), "a\nb\nB2\nc\n");
    // " a", "-b", "+B", " B2", " c", "+d"
    pick(&r, "a.txt", false, &[1], HunkOp::Discard);
    assert_eq!(r.read("a.txt"), "a\nb\nB\nB2\nc\nd\n");
    assert_eq!(index(&r, "a.txt"), "a\nb\nB2\nc\n");
}

/// Dòng cuối không có dấu xuống dòng, chỉ lấy dòng thêm phía sau nó.
#[test]
fn some_lines_after_a_last_line_without_newline() {
    let r = Repo::new();
    r.commit("a.txt", "a\nb", "một");
    r.write("a.txt", "a\nB\nc\n");
    // " a", "-b", "\\", "+B", "+c"
    pick(&r, "a.txt", false, &[4], HunkOp::Stage);
    assert_eq!(r.git(&["show", ":a.txt"]), "a\nb\nc");
    r.git(&["reset", "-q"]);
    r.write("a.txt", "a\nB");
    // " a", "-b", "\\", "+B", "\\": lấy lại dòng b mà vẫn giữ B
    pick(&r, "a.txt", false, &[1], HunkOp::Discard);
    assert_eq!(r.read("a.txt"), "a\nb\nB");
}

#[test]
fn some_lines_of_a_file_that_was_or_becomes_empty() {
    let r = Repo::new();
    r.commit("a.txt", "", "một");
    r.write("a.txt", "1\n2\n3\n");
    pick(&r, "a.txt", false, &[1], HunkOp::Stage);
    assert_eq!(index(&r, "a.txt"), "2\n");
    r.git(&["add", "a.txt"]);
    pick(&r, "a.txt", true, &[0, 2], HunkOp::Unstage);
    assert_eq!(index(&r, "a.txt"), "2\n");
    r.git(&["add", "a.txt"]);
    r.git(&["commit", "-q", "-m", "hai"]);
    r.write("a.txt", "");
    pick(&r, "a.txt", false, &[0], HunkOp::Stage);
    assert_eq!(index(&r, "a.txt"), "2\n3\n");
    pick(&r, "a.txt", false, &[1], HunkOp::Discard);
    assert_eq!(r.read("a.txt"), "3\n");
}

/// Chọn dòng ngẫu nhiên trên file ngẫu nhiên có nhiều dòng giống nhau, so với cách tính từng dòng ở đây.
#[test]
fn random_lines_match_a_simple_model() {
    let mut seed = 20261223u64;
    let mut rnd = |n: usize| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (seed >> 33) as usize % n
    };
    let r = Repo::new();
    r.commit("gốc.txt", "gốc\n", "gốc");
    let mut tried = 0;
    for round in 0..24 {
        let old: Vec<String> = (0..rnd(40)).map(|_| format!("d{}\n", rnd(4))).collect();
        let mut new = Vec::new();
        for line in &old {
            match rnd(8) {
                0 => {}
                1 => new.push(format!("s{}\n", rnd(4))),
                2 => new.extend([line.clone(), format!("t{}\n", rnd(3))]),
                _ => new.push(line.clone()),
            }
        }
        new.extend((0..rnd(3)).map(|_| format!("c{}\n", rnd(3))));
        let end = |mut lines: Vec<String>, bare: bool| {
            if bare && let Some(l) = lines.last_mut() {
                l.pop();
            }
            lines
        };
        let (old, new) = (end(old, rnd(3) == 0), end(new, rnd(3) == 0));
        if old == new {
            continue;
        }
        let op = [HunkOp::Stage, HunkOp::Unstage, HunkOp::Discard][round % 3];
        let file = format!("{round}.txt");
        r.write(&file, &old.concat());
        r.git(&["add", &file]);
        if op == HunkOp::Unstage {
            r.git(&["commit", "-q", "-m", "x"]);
        }
        r.write(&file, &new.concat());
        if op == HunkOp::Unstage {
            r.git(&["add", &file]);
        }
        let d = diff_file(&r.path, &file, op == HunkOp::Unstage).unwrap();
        let which = rnd(d.hunks.len());
        let hunk_text = d.text.split("\n@@ ").nth(which + 1).unwrap();
        let (header, body) = hunk_text.split_once('\n').unwrap();
        let body: Vec<&str> = body.lines().collect();
        let lines: Vec<usize> = (0..body.len()).filter(|i| body[*i].starts_with(['+', '-']) && rnd(2) == 0).collect();
        if lines.is_empty() {
            continue;
        }

        // Phía đang có trong file/index là `has`; đi từng dòng của đoạn, dòng được chọn thì đảo.
        let (base, has) = if op == HunkOp::Stage { (&old, '-') } else { (&new, '+') };
        let range = header.split(' ').nth((op != HunkOp::Stage) as usize).unwrap();
        let (start, count) = range[1..].split_once(',').unwrap_or((&range[1..], "1"));
        let (start, count): (usize, usize) = (start.parse().unwrap(), count.parse().unwrap());
        let from = if count == 0 { start } else { start - 1 };
        let mut want: Vec<String> = base[..from].to_vec();
        let mut at = from;
        for (i, line) in body.iter().enumerate() {
            let bare = body.get(i + 1).is_some_and(|l| l.starts_with('\\'));
            let sign = line.chars().next().unwrap();
            if sign == '\\' {
                continue;
            }
            let there = sign == ' ' || sign == has;
            if there != (sign != ' ' && lines.contains(&i)) {
                want.push(if there { base[at].clone() } else { format!("{}{}", &line[1..], if bare { "" } else { "\n" }) });
            }
            at += there as usize;
        }
        assert_eq!(at, from + count);
        want.extend_from_slice(&base[at..]);
        // Dòng không còn đứng cuối thì phải có dấu xuống dòng.
        let last = want.len().saturating_sub(1);
        want[..last].iter_mut().filter(|l| !l.ends_with('\n')).for_each(|l| l.push('\n'));

        hunk(&r.path, &file, &d.hunks[which], Some(&lines), op).unwrap_or_else(|e| panic!("vòng {round}: {e}\n{}", d.text));
        let now = match op {
            HunkOp::Discard => r.read(&file),
            _ => index(&r, &file),
        };
        assert_eq!(now, want.concat(), "vòng {round}, dòng {lines:?}\n{}", d.text);
        tried += 1;
    }
    assert!(tried > 15, "chỉ thử được {tried} vòng");
}

/// CRLF trên đĩa, LF trong Git; và file trong Git vốn đã là CRLF.
#[test]
fn some_lines_of_crlf_files() {
    for autocrlf in ["true", "false"] {
        let r = Repo::new();
        r.git(&["config", "core.autocrlf", autocrlf]);
        r.commit("a.txt", "a\r\nb\r\nc\r\n", "một");
        r.write("a.txt", "a\r\nB\r\nB2\r\nc\r\nd\r\n");
        let eol = if autocrlf == "true" { "\n" } else { "\r\n" };
        // " a", "-b", "+B", "+B2", " c", "+d"
        pick(&r, "a.txt", false, &[3, 5], HunkOp::Stage);
        assert_eq!(index(&r, "a.txt"), ["a", "b", "B2", "c", "d", ""].join(eol));
        assert_eq!(r.read("a.txt"), "a\r\nB\r\nB2\r\nc\r\nd\r\n");
        pick(&r, "a.txt", true, &[4], HunkOp::Unstage);
        assert_eq!(index(&r, "a.txt"), ["a", "b", "B2", "c", ""].join(eol));
        // " a", "-b", "+B", " B2", " c", "+d"
        pick(&r, "a.txt", false, &[1, 5], HunkOp::Discard);
        assert_eq!(r.read("a.txt"), "a\r\nb\r\nB\r\nB2\r\nc\r\n");
    }
}
