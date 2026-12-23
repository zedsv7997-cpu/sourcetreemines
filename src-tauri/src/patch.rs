//! Cắt diff thành từng đoạn "@@" để stage riêng. Làm trên byte gốc vì file có thể không phải UTF-8.

use std::hash::{DefaultHasher, Hash, Hasher};

pub struct Patch<'a> {
    head: &'a [u8],
    pub hunks: Vec<&'a [u8]>,
}

pub fn split(diff: &[u8]) -> Patch<'_> {
    let mut starts = Vec::new();
    let mut at = 0;
    for line in diff.split_inclusive(|b| *b == b'\n') {
        // Trong một đoạn, dòng nào cũng bắt đầu bằng ' ', '+', '-' hoặc '\', nên "@@ " chỉ có thể là đầu đoạn.
        if line.starts_with(b"@@ ") {
            starts.push(at);
        }
        at += line.len();
    }
    let ends = starts.iter().skip(1).copied().chain([diff.len()]);
    let hunks = starts.iter().copied().zip(ends).map(|(a, b)| &diff[a..b]).collect();
    Patch { head: &diff[..starts.first().copied().unwrap_or(diff.len())], hunks }
}

/// Dấu vân tay của một đoạn, tính cả số dòng.
pub fn id(hunk: &[u8]) -> String {
    let mut h = DefaultHasher::new();
    hunk.hash(&mut h);
    format!("{:016x}", h.finish())
}

impl Patch<'_> {
    /// Patch chỉ gồm một đoạn, hoặc chỉ vài dòng của nó (`lines` đếm từ 0, sau dòng "@@"). `git apply` dò chỗ
    /// bắt đầu từ số dòng phía đích, nên số đó phải được ghi lại như thể không có đoạn nào khác; nếu không,
    /// file có nhiều chỗ giống nhau sẽ bị áp nhầm chỗ.
    pub fn only(&self, hunk: &[u8], lines: Option<&[usize]>, reverse: bool) -> Option<Vec<u8>> {
        let end = 3 + hunk.get(3..)?.windows(3).position(|w| w == b" @@")?;
        let body = end + hunk[end..].iter().position(|b| *b == b'\n')? + 1;
        let (old, new) = std::str::from_utf8(&hunk[3..end]).ok()?.split_once(' ')?;
        let range = |r: &'_ str| {
            let (start, count) = r[1..].split_once(',').unwrap_or((&r[1..], "1"));
            (start.to_string(), count.to_string())
        };
        let ((a, mut b), (c, mut d)) = (range(old), range(new));
        let picked = lines.map(|lines| pick(&hunk[body..], lines, reverse));
        if let Some((_, old, new)) = &picked {
            (b, d) = (old.to_string(), new.to_string());
        }
        // Một phía rỗng nghĩa là cả file mới/bị xóa: chỉ có một đoạn, giữ nguyên số dòng.
        let (a, c) = match (b == "0" || d == "0", reverse) {
            (true, _) => (a, c),
            (_, false) => (a.clone(), a),
            (_, true) => (c.clone(), c),
        };
        // Stage một đoạn thì không kéo theo việc đổi quyền file.
        let head = self.head.split_inclusive(|b| *b == b'\n');
        let mut out: Vec<u8> =
            head.filter(|l| !l.starts_with(b"old mode ") && !l.starts_with(b"new mode ")).flatten().copied().collect();
        out.extend(format!("@@ -{a},{b} +{c},{d}").bytes());
        out.extend(&hunk[end..body]);
        out.extend(picked.as_ref().map_or(&hunk[body..], |(text, ..)| text));
        Some(out)
    }
}

/// Bỏ các dòng +/− không được chọn khỏi thân một đoạn: dòng mà phía đích đang có thì thành ngữ cảnh, không có thì
/// xóa đi. Trả thêm số dòng của bản cũ và bản mới.
fn pick(body: &[u8], lines: &[usize], reverse: bool) -> (Vec<u8>, usize, usize) {
    let (has, lacks) = if reverse { (b'+', b'-') } else { (b'-', b'+') };
    // Dấu, nội dung, và có phải dòng cuối file không có dấu xuống dòng.
    let mut out: Vec<(u8, &[u8], bool)> = Vec::new();
    let mut kept = false;
    for (i, line) in body.split_inclusive(|b| *b == b'\n').enumerate() {
        let (sign, text) = match line[0] {
            b'\\' => {
                if kept {
                    out.last_mut().unwrap().2 = true;
                }
                continue;
            }
            // Git có thể được cấu hình để bỏ dấu cách ở dòng ngữ cảnh trống.
            b'\n' => (b' ', line),
            sign => (sign, &line[1..]),
        };
        kept = sign != lacks || lines.contains(&i);
        if kept {
            out.push((if sign == has && !lines.contains(&i) { b' ' } else { sign }, text, false));
        }
    }
    // Dòng đó mà nay có dòng khác đứng sau thì phải thêm dấu xuống dòng cho nó.
    let result = |l: &(u8, &[u8], bool)| l.0 == b' ' || l.0 == lacks;
    if let Some(at) = out.iter().position(|l| l.2 && result(l))
        && out[at + 1..].iter().any(result)
    {
        let text = out[at].1;
        if out[at].0 == b' ' {
            out.splice(at..=at, [(b'-', text, true), (b'+', text, false)]);
        } else {
            out[at].2 = false;
        }
    }
    let mut text = Vec::new();
    for (sign, line, bare) in &out {
        text.push(*sign);
        text.extend(*line);
        if *bare {
            text.extend(b"\\ No newline at end of file\n");
        }
    }
    let count = |side| out.iter().filter(|l| l.0 == b' ' || l.0 == side).count();
    (text, count(b'-'), count(b'+'))
}
