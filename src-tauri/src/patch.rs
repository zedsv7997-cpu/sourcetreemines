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
    /// Patch chỉ gồm một đoạn. `git apply` dò chỗ bắt đầu từ số dòng phía đích, nên số đó phải được ghi lại
    /// như thể không có đoạn nào khác; nếu không, file có nhiều chỗ giống nhau sẽ bị áp nhầm chỗ.
    pub fn only(&self, hunk: &[u8], reverse: bool) -> Option<Vec<u8>> {
        let end = 3 + hunk.get(3..)?.windows(3).position(|w| w == b" @@")?;
        let (old, new) = std::str::from_utf8(&hunk[3..end]).ok()?.split_once(' ')?;
        let range = |r: &'_ str| {
            let (start, count) = r[1..].split_once(',').unwrap_or((&r[1..], "1"));
            (start.to_string(), count.to_string())
        };
        let ((a, b), (c, d)) = (range(old), range(new));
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
        out.extend(&hunk[end..]);
        Some(out)
    }
}
