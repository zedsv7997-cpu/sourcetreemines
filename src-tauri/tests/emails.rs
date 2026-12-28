//! Email thật trong commit và thẻ chưa gửi.

mod common;
use common::Repo;
use std::path::PathBuf;
use treemine_lib::{accounts::KEY, emails::*, git::Running, read::config, repos::*};

const HIDDEN: &str = "Cáo <7+toi@users.noreply.github.com>";
const REAL: &str = "that@gmail.com";

/// Repo có origin là một repo bare thật, và một remote GitHub không ai gọi tới, chỉ để app coi đây là repo GitHub.
fn repo() -> (Repo, Repos) {
    let r = Repo::with_remote();
    r.git(&["remote", "add", "github", "https://github.com/a/b.git"]);
    r.git(&["config", KEY, "toi"]);
    r.git(&["config", "user.email", REAL]);
    let mut list = Repos { accounts: vec!["toi".into()], ..Default::default() };
    list.nicknames.insert("toi".into(), Nickname { name: "Cáo".into(), email: "7+toi@users.noreply.github.com".into() });
    (r, list)
}

fn commit(r: &Repo, text: &str) {
    r.write("a.txt", text);
    r.git(&["add", "."]);
    r.git(&["commit", "-q", "-m", text]);
}

/// Mọi tên và email trong lịch sử của `rev`, kèm lời nhắn.
fn people(r: &Repo, rev: &str) -> String {
    r.git(&["log", "--format=%an <%ae> %cn <%ce> %B", rev])
}

fn found(r: &Repo, list: &Repos, revs: &[&str]) -> Vec<(String, usize, bool)> {
    let revs: Vec<_> = revs.iter().map(|r| r.to_string()).collect();
    let all = exposed(&r.path, &config(&r.path).unwrap(), list, &revs).unwrap();
    all.into_iter().map(|e| (e.email, e.count, e.mine)).collect()
}

fn checked(r: &Repo, list: &Repos, revs: &[&str]) -> Result<(), String> {
    check(&r.path, list, "origin", revs.iter().map(|r| r.to_string()).collect(), &Running::default())
}

#[test]
fn unsent_commits_lose_the_real_email_and_keep_everything_else() {
    let (r, list) = repo();
    commit(&r, "đã gửi");
    r.git(&["push", "-q", "origin", "main"]);
    let sent = r.git(&["rev-parse", "main"]);
    assert_eq!(checked(&r, &list, &["HEAD"]), Ok(()), "commit đã gửi rồi thì không hỏi");

    // Hai nhánh và một lần gộp, một commit của người khác được cherry-pick, một dòng Signed-off-by, hai loại thẻ.
    commit(&r, "một");
    r.git(&["switch", "-q", "-c", "phu"]);
    r.git(&["commit", "-q", "--allow-empty", "--author=Bạn <ban@example.com>", "-m", "của bạn"]);
    r.git(&["switch", "-q", "main"]);
    r.git(&["commit", "-q", "--allow-empty", "-s", "-m", "có chữ ký"]);
    r.git(&["merge", "-q", "--no-ff", "-m", "gộp", "phu"]);
    r.git(&["tag", "nhe"]);
    r.git(&["tag", "-a", "-m", "bản đầu", "v1"]);
    r.write("a.txt", "đang sửa");
    r.write("moi.txt", "mới");
    r.git(&["add", "moi.txt"]);
    let shape = |r: &Repo| r.git(&["log", "--format=%T %at %ct %s", "main"]);
    let (before, dirty) = (shape(&r), r.git(&["status", "--porcelain"]));

    assert_eq!(found(&r, &list, &["HEAD"]), [("ban@example.com".into(), 1, false), (REAL.into(), 4, true)]);
    let error = checked(&r, &list, &["HEAD"]).unwrap_err();
    assert!(error.starts_with("EXPOSED\t{\"refs\":[\"HEAD\"],"), "{error}");

    hide(&r.path, &list, &["HEAD".into()], &[REAL.into()], &Running::default()).unwrap();
    let now = people(&r, &format!("{sent}..main"));
    assert!(!now.contains(REAL), "{now}");
    assert!(now.contains(&format!("Bạn <ban@example.com> {HIDDEN} của bạn")), "{now}");
    assert!(now.contains("Signed-off-by: Người Thử <7+toi@users.noreply.github.com>"), "{now}");
    assert_eq!((shape(&r), r.git(&["status", "--porcelain"])), (before, dirty), "tệp, ngày giờ và thứ tự giữ nguyên");
    r.git(&["merge-base", "--is-ancestor", &sent, "main"]);
    r.git(&["fsck", "--strict"]);

    // Nhánh kia và thẻ đi theo, không trỏ về commit cũ. Người viết thẻ cũng đổi.
    assert_eq!(r.git(&["rev-parse", "main^2"]), r.git(&["rev-parse", "phu"]));
    assert_eq!(r.git(&["rev-parse", "nhe", "v1^{commit}"]), [r.git(&["rev-parse", "main"]).as_str(); 2].join("\n"));
    assert_eq!(r.git(&["for-each-ref", "--format=%(taggername) %(taggeremail)", "refs/tags/v1"]), HIDDEN);

    // Email còn lại là của người khác: người dùng nói vậy rồi thì gửi được, không hỏi nữa.
    assert!(checked(&r, &list, &["HEAD"]).is_err());
    let list = Repos { others: ["ban@example.com".to_string()].into(), ..list };
    assert_eq!(checked(&r, &list, &["HEAD", "refs/heads/phu", "refs/tags/v1", "refs/tags/nhe"]), Ok(()));
    r.git(&["push", "-q", "origin", "main", "phu"]);
}

#[test]
fn an_amended_or_first_commit_is_caught_too() {
    let (r, mut list) = repo();
    // Chưa gửi gì bao giờ: commit đầu tiên cũng bị xem. Tên người viết giống tên đặt trong Git thì là của mình.
    commit(&r, "đầu");
    r.git(&["config", "user.email", "7+toi@users.noreply.github.com"]);
    r.git(&["commit", "-q", "--amend", "-m", "sửa lại"]);
    assert_eq!(found(&r, &list, &["HEAD"]), [(REAL.into(), 1, true)]);

    // Đang gộp dở thì không viết lại.
    r.git(&["switch", "-q", "-c", "phu"]);
    commit(&r, "x");
    r.git(&["switch", "-q", "main"]);
    commit(&r, "y");
    let _ = treemine_lib::git::git(&r.path).args(["merge", "phu"]).run();
    assert_eq!(hide(&r.path, &list, &[], &[REAL.into()], &Running::default()).unwrap_err(), "UNFINISHED");
    r.git(&["merge", "--abort"]);
    hide(&r.path, &list, &[], &[REAL.into()], &Running::default()).unwrap();
    assert_eq!(checked(&r, &list, &["refs/heads/main", "refs/heads/phu"]), Ok(()));

    // Repo không gửi lên GitHub thì để yên.
    commit(&r, "z");
    r.git(&["commit", "-q", "--amend", "--author", &format!("A <{REAL}>"), "-m", "z"]);
    assert!(checked(&r, &list, &["HEAD"]).is_err());
    r.git(&["remote", "remove", "github"]);
    assert_eq!(checked(&r, &list, &["HEAD"]), Ok(()));
    list.accounts.clear();
    assert_eq!(checked(&r, &list, &["HEAD"]), Ok(()));
}

#[test]
fn tags_already_on_the_remote_are_left_alone() {
    let (r, list) = repo();
    commit(&r, "một");
    r.git(&["tag", "-a", "-m", "cũ", "cu"]);
    r.git(&["push", "-q", "origin", "main", "cu"]);
    let old = r.git(&["rev-parse", "cu"]);
    assert_eq!(checked(&r, &list, &["refs/tags/cu"]), Ok(()));

    r.git(&["tag", "-a", "-m", "mới", "moi"]);
    let error = checked(&r, &list, &["refs/tags/cu", "refs/tags/moi"]).unwrap_err();
    assert!(error.contains("[\"refs/tags/moi\"]"), "{error}");
    hide(&r.path, &list, &["refs/tags/moi".into()], &[REAL.into()], &Running::default()).unwrap();
    assert_eq!(checked(&r, &list, &["refs/tags/cu", "refs/tags/moi"]), Ok(()));
    assert_eq!((r.git(&["rev-parse", "cu"]), r.git(&["rev-parse", "moi^{commit}"])), (old, r.git(&["rev-parse", "main"])));
}

/// Chữ ký cũ không còn đúng nên bị bỏ, phần còn lại của commit vẫn nguyên.
#[test]
fn an_old_signature_is_dropped() {
    let (r, list) = repo();
    commit(&r, "một");
    let raw = r.git(&["cat-file", "commit", "HEAD"]);
    let (head, message) = raw.split_once("\n\n").unwrap();
    let signed = format!("{head}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\n{message}\n");
    let file: PathBuf = r.path.parent().unwrap().join("commit");
    std::fs::write(&file, signed).unwrap();
    let id = r.git(&["hash-object", "-t", "commit", "-w", file.to_str().unwrap()]);
    r.git(&["update-ref", "refs/heads/main", &id]);
    hide(&r.path, &list, &[], &[REAL.into()], &Running::default()).unwrap();
    let now = r.git(&["cat-file", "commit", "HEAD"]);
    assert!(!now.contains("SIGNATURE") && !now.contains(REAL) && now.ends_with("\n\nmột"), "{now}");
}
