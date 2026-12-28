//! Email thật trong những gì sắp gửi lên GitHub: commit làm trước khi có nickname, hoặc làm bằng Git ở nơi khác.
//! Commit chưa gửi thì viết lại được: nội dung tệp giữ nguyên, chỉ người viết và mã commit đổi.

use crate::{
    accounts::{no_prompt, signer},
    git::{Running, git},
    read::{self, Config, config},
    repos::{Nickname, Repos},
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    io::{Seek, Write},
    path::Path,
};

#[derive(Serialize, Debug, PartialEq)]
pub struct Exposed {
    /// Trống: chỉ thấy email trong lời nhắn.
    pub name: String,
    pub email: String,
    /// Số commit và thẻ có nó.
    pub count: usize,
    /// Có vẻ là của chính người dùng, để đánh dấu sẵn.
    pub mine: bool,
}

/// Kèm theo lỗi EXPOSED. `refs` là những nhánh và thẻ đang gửi.
#[derive(Serialize)]
struct Found {
    refs: Vec<String>,
    emails: Vec<Exposed>,
}

struct Object {
    id: String,
    kind: String,
    body: Vec<u8>,
}

/// Nhánh hoặc thẻ trên máy. Thẻ không kèm lời nhắn trỏ thẳng tới commit nên `kind` là "commit".
struct Ref {
    kind: String,
    id: String,
    name: String,
}

fn real(email: &str) -> bool {
    email.contains('@') && !email.to_ascii_lowercase().contains("noreply")
}

fn is_tag(name: &str) -> bool {
    name.starts_with("refs/tags/")
}

fn find(all: &[u8], part: &[u8]) -> Option<usize> {
    all.windows(part.len()).position(|w| w == part)
}

/// Phần đầu của commit hay thẻ, và lời nhắn.
fn split(body: &[u8]) -> (&[u8], &[u8]) {
    body.split_at(find(body, b"\n\n").unwrap_or(body.len()))
}

/// Các phần của dòng "author Tên <email> giờ múi-giờ": vai trò, tên, email, giờ.
fn person(line: &[u8]) -> Option<(&'static str, &[u8], &str, &[u8])> {
    let role = ["author ", "committer ", "tagger "].into_iter().find(|role| line.starts_with(role.as_bytes()))?;
    let (open, close) = (line.iter().position(|b| *b == b'<')?, line.iter().rposition(|b| *b == b'>')?);
    let email = std::str::from_utf8(line.get(open + 1..close)?).ok()?;
    Some((role, line.get(role.len()..open)?, email, &line[close + 1..]))
}

fn objects(repo: &Path, ids: &[String]) -> Result<Vec<Object>, String> {
    let out = git(repo).read_only().args(["cat-file", "--batch"]).stdin(ids.join("\n").into_bytes()).run()?;
    if out.code != 0 {
        return Err(out.error());
    }
    let (mut list, mut rest) = (Vec::new(), &out.stdout[..]);
    // Mỗi cái có một dòng "mã loại số-byte", rồi tới nội dung và một dấu xuống dòng.
    while let Some(end) = rest.iter().position(|b| *b == b'\n') {
        let line = String::from_utf8_lossy(&rest[..end]).into_owned();
        let [id, kind, size] = line.split(' ').collect::<Vec<_>>()[..] else { return Err(line) };
        let Some((body, after)) = size.parse().ok().and_then(|size| rest[end + 1..].split_at_checked(size)) else {
            return Err(line);
        };
        list.push(Object { id: id.into(), kind: kind.into(), body: body.into() });
        rest = after.strip_prefix(b"\n").unwrap_or(after);
    }
    Ok(list)
}

/// Những commit chưa có ở remote nào, commit cha đứng trước. `revs` có thể dài hơn một dòng lệnh nên gửi qua stdin.
fn unsent(repo: &Path, all_branches: bool, revs: &[String]) -> Result<Vec<String>, String> {
    let list = git(repo).read_only().no_graph().args(["rev-list", "--topo-order", "--reverse"]);
    let list = list.args(all_branches.then_some("--branches")).args(["--not", "--remotes", "--stdin"]);
    Ok(list.stdin(revs.join("\n").into_bytes()).ok()?.lines().map(String::from).collect())
}

fn refs(repo: &Path) -> Result<Vec<Ref>, String> {
    let format = "--format=%(objecttype) %(objectname) %(refname)";
    let out = git(repo).read_only().args(["for-each-ref", format, "refs/heads", "refs/tags"]).ok()?;
    let one = |line: &str| match line.splitn(3, ' ').collect::<Vec<_>>()[..] {
        [kind, id, name] => Some(Ref { kind: kind.into(), id: id.into(), name: name.into() }),
        _ => None,
    };
    Ok(out.lines().filter_map(one).collect())
}

pub fn tags(repo: &Path) -> Result<Vec<String>, String> {
    Ok(refs(repo)?.into_iter().map(|r| r.name).filter(|name| is_tag(name)).collect())
}

/// Các email thật sẽ lộ khi gửi `revs`, trừ những cái người dùng đã nói là của người khác.
pub fn exposed(repo: &Path, config: &Config, list: &Repos, revs: &[String]) -> Result<Vec<Exposed>, String> {
    if revs.is_empty() {
        return Ok(vec![]);
    }
    // Mọi giá trị ở mọi nơi: cài đặt chung của máy có thể còn email thật dù repo này đã mang nickname.
    let set = |part: &str| {
        let keys = ["user", "author", "committer"].map(|who| format!("{who}.{part}"));
        config.iter().filter(|(key, _)| keys.contains(key)).map(|(_, value)| value.trim().to_string()).collect::<Vec<_>>()
    };
    let emails: BTreeSet<_> = set("email").into_iter().filter(|e| real(e)).collect();
    let names: BTreeSet<_> = set("name").into_iter().chain(list.nicknames.values().map(|n| n.name.clone())).collect();

    let refs = if revs.iter().any(|name| is_tag(name)) { refs(repo)? } else { vec![] };
    let refs: HashMap<_, _> = refs.iter().map(|r| (&r.name, r)).collect();
    // Đưa mã thay cho tên: mỗi tên Git phải tìm ở nhiều nơi trên đĩa, gửi vài nghìn thẻ thì mất mấy giây.
    let from: Vec<_> = revs.iter().map(|name| refs.get(name).map_or(name, |r| &r.id).clone()).collect();
    let mut ids = unsent(repo, false, &from)?;
    ids.extend(revs.iter().filter_map(|name| refs.get(name)).filter(|r| r.kind == "tag").map(|r| r.id.clone()));
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let mut found = BTreeMap::<String, Exposed>::new();
    for Object { body, .. } in objects(repo, &ids)? {
        let (head, message) = split(&body);
        let mut here = BTreeMap::new();
        for (role, name, email, _) in head.split(|b| *b == b'\n').filter_map(person).filter(|p| real(p.2)) {
            let name = String::from_utf8_lossy(name).trim().to_string();
            // Commit chưa gửi thì được ghi trên máy này. Người viết thì có thể là người khác: cherry-pick, bản vá.
            let mine = role != "author " || emails.contains(email) || names.contains(&name);
            here.entry(email).or_insert((name, false)).1 |= mine;
        }
        // Như dòng "Signed-off-by".
        for email in emails.iter().filter(|e| find(message, e.as_bytes()).is_some()) {
            here.entry(email).or_insert((String::new(), true));
        }
        for (email, (name, mine)) in here.into_iter().filter(|(email, _)| !list.others.contains(*email)) {
            let new = || Exposed { name, email: email.into(), count: 0, mine: false };
            let one = found.entry(email.into()).or_insert_with(new);
            one.count += 1;
            one.mine |= mine;
        }
    }
    Ok(found.into_values().collect())
}

/// Gọi trước khi gửi `revs` lên `remote`. Còn email thật thì báo EXPOSED kèm danh sách và không gửi gì.
pub fn check(repo: &Path, list: &Repos, remote: &str, mut revs: Vec<String>, r: &Running) -> Result<(), String> {
    let config = config(repo)?;
    if signer(&config, list)?.is_none() {
        return Ok(());
    }
    let mut emails = exposed(repo, &config, list, &revs)?;
    // Máy không ghi lại thẻ nào đã gửi. Thẻ đã ở đó rồi thì đổi cũng không gửi lại được, nên phải hỏi remote.
    if !emails.is_empty() && revs.iter().any(|name| is_tag(name)) {
        let there = no_prompt(repo).args(["ls-remote", "--tags", "--refs", "--", remote]).running(r).ok()?;
        let there: BTreeSet<_> = there.lines().filter_map(|line| Some(line.split_once('\t')?.1)).collect();
        revs.retain(|name| !there.contains(name.as_str()));
        emails = exposed(repo, &config, list, &revs)?;
    }
    if emails.is_empty() {
        return Ok(());
    }
    let found = serde_json::to_string(&Found { refs: revs, emails }).map_err(|e| e.to_string())?;
    Err(format!("EXPOSED\t{found}"))
}

fn replace(text: &[u8], from: &[u8], to: &[u8]) -> Vec<u8> {
    let (mut out, mut rest) = (Vec::new(), text);
    while let Some(at) = find(rest, from) {
        out.extend([&rest[..at], to].concat());
        rest = &rest[at + from.len()..];
    }
    [&out, rest].concat()
}

/// Đổi `emails` thành nickname, và mã commit cũ thành mã mới trong `new`.
fn rewrite(from: &Object, new: &HashMap<String, String>, emails: &[String], nickname: &Nickname) -> Vec<u8> {
    let (head, message) = split(&from.body);
    let edit = |line: &[u8]| {
        if let Some((role, _, _, when)) = person(line).filter(|p| emails.iter().any(|e| e == p.2)) {
            return [role.as_bytes(), nickname.to_string().as_bytes(), when].concat();
        }
        let link = [&b"parent "[..], b"object "].into_iter().find(|key| line.starts_with(key));
        let id = link.and_then(|key| Some((key, new.get(std::str::from_utf8(&line[key.len()..]).ok()?)?)));
        id.map_or(line.to_vec(), |(key, id)| [key, id.as_bytes()].concat())
    };
    let lines: Vec<_> = head.split(|b| *b == b'\n').map(edit).collect();
    let mut message = emails.iter().fold(message.to_vec(), |m, email| replace(&m, email.as_bytes(), nickname.email.as_bytes()));
    if [&lines.join(&b'\n'), &message[..]].concat() == from.body {
        return from.body.clone();
    }
    // Chữ ký cũ không còn khớp với nội dung mới. Trong commit nó nằm ở phần đầu, các dòng sau của nó bắt đầu bằng dấu cách.
    let mut signature = false;
    let unsigned = lines.into_iter().filter(|line| {
        signature = line.starts_with(b"gpgsig") || (signature && line.starts_with(b" "));
        !signature
    });
    if from.kind == "tag" {
        let end = find(&message, b"\n-----BEGIN ").map_or(message.len(), |at| at + 1);
        message.truncate(end);
    }
    [unsigned.collect::<Vec<_>>().join(&b'\n'), message].concat()
}

/// Đổi `emails` thành nickname trong mọi commit chưa gửi, ở mọi nhánh trên máy và các thẻ trong `revs`.
/// Tệp trên đĩa và index không đổi, vì cây của từng commit vẫn vậy.
pub fn hide(repo: &Path, list: &Repos, revs: &[String], emails: &[String], r: &Running) -> Result<(), String> {
    let config = config(repo)?;
    let nickname = signer(&config, list)?.ok_or("NO_ACCOUNT")?;
    // Đang merge hay rebase dở thì Git còn giữ mã của commit cũ.
    if read::status(repo)?.state.is_some() {
        return Err("UNFINISHED".into());
    }
    let refs = refs(repo)?;
    // Commit sau chứa mã của commit trước, nên phải ghi lần lượt. Git chỉ nhận nội dung qua file.
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let file = dir.path().join("object");
    // Giữ file mở: đóng một file vừa ghi thì Windows quét nó, lâu hơn cả phần việc của Git.
    let mut out = fs::File::create(&file).map_err(|e| e.to_string())?;
    let mut write = |ask: &mut dyn FnMut(&str) -> Result<String, String>, body: Vec<u8>| {
        let size = body.len() as u64;
        out.rewind().and_then(|()| out.write_all(&body)).and_then(|()| out.set_len(size)).map_err(|e| e.to_string())?;
        ask(&file.to_string_lossy())
    };
    let writer = |kind| git(repo).args(["hash-object", "-t", kind, "-w", "--no-filters", "--stdin-paths"]).running(r);
    let mut new = HashMap::new();
    let revs: BTreeSet<_> = revs.iter().collect();
    let picked: Vec<_> = refs.iter().filter(|r| is_tag(&r.name) && revs.contains(&r.name)).map(|r| r.id.clone()).collect();
    let commits = objects(repo, &unsent(repo, true, &picked)?)?;
    writer("commit").talk(|ask| {
        for commit in commits {
            let body = rewrite(&commit, &new, emails, nickname);
            if body != commit.body {
                new.insert(commit.id, write(ask, body)?);
            }
        }
        Ok(())
    })?;
    let tags: Vec<_> = refs.iter().filter(|r| r.kind == "tag").map(|r| r.id.clone()).collect();
    let tags = objects(repo, &tags)?;
    let picked: BTreeSet<_> = picked.iter().collect();
    writer("tag").talk(|ask| {
        for tag in tags {
            // Thẻ khác có thể đã gửi rồi, chỉ đụng tới khi commit của nó vừa đổi.
            let moved = rewrite(&tag, &new, &[], nickname) != tag.body;
            let body = rewrite(&tag, &new, emails, nickname);
            if body != tag.body && (moved || picked.contains(&tag.id)) {
                new.insert(tag.id, write(ask, body)?);
            }
        }
        Ok(())
    })?;
    // Đổi cùng lúc: có nhánh vừa bị Git ở nơi khác đổi thì không nhánh nào đổi.
    let updates: String = refs.iter().filter_map(|r| Some(format!("update {} {} {}\n", r.name, new.get(&r.id)?, r.id))).collect();
    git(repo).args(["update-ref", "-m", "TreeMine: hide email", "--stdin"]).stdin(updates.into_bytes()).ok().map(drop)
}
