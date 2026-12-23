mod common;
use common::Repo;
use std::fs;
use treemine_lib::{accounts::*, git::Running, ops, read::*, repos};

#[test]
fn push_sets_upstream() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    ops::push(&r.path, false, &Running::default()).unwrap();
    let s = status(&r.path).unwrap();
    assert_eq!((s.upstream.as_deref(), s.ahead), (Some("origin/main"), 0));
    assert!(last_commit(&r.path).unwrap().pushed);
}

/// Trạng thái của chính repo sourcetreemine lúc mới tạo: có upstream trong cấu hình nhưng remote còn trống.
#[test]
fn push_to_empty_remote_with_upstream_config() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["config", "branch.main.remote", "origin"]);
    r.git(&["config", "branch.main.merge", "refs/heads/main"]);
    ops::push(&r.path, false, &Running::default()).unwrap();
    assert!(last_commit(&r.path).unwrap().pushed);
}

#[test]
fn push_rejected_then_pull_merges() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    ops::push(&r.path, false, &run).unwrap();
    let o = r.other();
    o.commit("b.txt", "1", "người khác");
    ops::push(&o.path, false, &run).unwrap();
    r.commit("c.txt", "1", "của tôi");
    assert!(ops::push(&r.path, false, &run).unwrap_err().contains("rejected"));
    ops::fetch(&r.path, &run).unwrap();
    assert_eq!(status(&r.path).unwrap().behind, 1);
    ops::pull(&r.path, &run).unwrap();
    assert!(r.exists("b.txt"));
    ops::push(&r.path, false, &run).unwrap();
}

#[test]
fn push_without_remote_or_branch() {
    let r = Repo::new();
    let id = r.commit("a.txt", "1", "một");
    assert!(ops::push(&r.path, false, &Running::default()).unwrap_err().starts_with("NO_REMOTE"));
    r.git(&["switch", "-q", "--detach", &id]);
    assert!(ops::push(&r.path, false, &Running::default()).unwrap_err().starts_with("DETACHED"));
}

/// Tên remote do .git/config của repo đặt, Git sẽ hiểu tên bắt đầu bằng '-' thành tùy chọn chạy chương trình.
#[test]
fn remote_named_like_an_option_is_refused() {
    let r = Repo::new();
    let id = r.commit("a.txt", "1", "một");
    r.git(&["tag", "v1"]);
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    // Thư mục trùng tên với nhánh, tag để Git coi đó là nơi nhận.
    for kho in ["refs/heads/main", "refs/tags/v1"] {
        r.git(&["init", "-q", "--bare", kho]);
    }
    let run = Running::default();
    let set = |option: &str| {
        let name = format!("{option}=touch '{mark}'; false");
        r.git(&["config", &format!("remote.{name}.url"), "https://example.com/a.git"]);
        name
    };
    let name = set("--receive-pack");
    let bad = Err(format!("BAD_NAME\t{name}"));
    assert_eq!(ops::push(&r.path, false, &run), bad);
    assert_eq!(ops::push_tag(&r.path, "v1", &run), bad);
    r.git(&["update-ref", &format!("refs/remotes/{}/x", "a"), &id]);
    assert_eq!(ops::delete_remote_branch(&r.path, &format!("{name}/x"), &run), bad);
    // Có thêm một remote thật thì `git fetch --all` vẫn gọi tới tên kia.
    let bare = Repo::with_remote();
    r.git(&["remote", "add", "origin", &bare.git(&["remote", "get-url", "origin"])]);
    set("--upload-pack");
    assert!(ops::fetch(&r.path, &run).unwrap_err().starts_with("BAD_NAME\t"));
    assert!(!r.exists("da-chay"));
}

#[test]
fn clone_saves_account() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    ops::push(&r.path, false, &Running::default()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let url = r.path.parent().unwrap().join("r.git");
    let dest = ops::clone(url.to_str().unwrap(), dir.path(), Some("ten-toi"), &Running::default()).unwrap();
    assert_eq!(dest, dir.path().join("r"));
    assert!(dest.join("a.txt").exists());
    let saved = treemine_lib::git::git(&dest).args(["config", "--local", "--get", KEY]).ok().unwrap();
    assert_eq!(saved.trim(), "ten-toi");
}

#[test]
fn clone_bad_input_refused() {
    let dir = tempfile::tempdir().unwrap();
    let run = Running::default();
    assert!(ops::clone("--upload-pack=x", dir.path(), None, &run).is_err());
    assert!(ops::clone("https://github.com/a/..", dir.path(), None, &run).is_err());
    assert!(ops::clone("https://github.com/a/b", dir.path(), Some("x y"), &run).is_err());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
}

/// Git lưu nguyên địa chỉ vào .git/config, nên mật khẩu trong đó sẽ nằm trên đĩa dạng chữ thường.
#[test]
fn clone_url_with_secret_refused() {
    let dir = tempfile::tempdir().unwrap();
    let token = format!("ghp_{}", "a".repeat(36));
    for url in [
        format!("https://ten-toi:{token}@github.com/a/b.git"),
        format!("https://{token}@github.com/a/b.git"),
        "https://oauth2:glpat-abc@gitlab.com/a/b.git".into(),
        "https://glpat-aaaaaaaaaaaaaaaaaaaa@gitlab.com/a/b.git".into(),
        "ssh://ten-toi:matkhau@may-chu/a/b.git".into(),
        "https://gldt-aaaaaaaaaaaaaaaaaaaa@gitlab.com/a/b.git".into(),
        "https://glcbt-64_aaaaaaaaaaaaaaaaaaaa@gitlab.com/a/b.git".into(),
        "https://glft-aaaaaaaaaaaaaaaaaaaa@gitlab.com/a/b.git".into(),
        "https://glrt-aaaaaaaaaaaaaaaaaaaa@gitlab.com/a/b.git".into(),
        "https://gloas-aaaaaaaaaaaaaaaaaaaa@gitlab.com/a/b.git".into(),
    ] {
        let error = ops::clone(&url, dir.path(), None, &Running::default()).unwrap_err();
        assert_eq!(error, "URL_SECRET", "{url}");
    }
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[test]
fn clone_url_with_only_a_username_is_fine() {
    for url in [
        "https://ten-toi@github.com/a/b",
        "https://ten.toi@bitbucket.org/a/b",
        "https://glen-nguyen@gitlab.com/a/b",
        "git@github.com:a/b.git",
        "ssh://git@may-chu:22/a/b",
        "https://github.com/a/b@c:d",
    ] {
        assert!(!ops::has_secret(url), "{url}");
    }
}

fn account_of(url: &str) -> Account {
    let r = Repo::new();
    r.git(&["remote", "add", "origin", url]);
    account(&r.path, &[]).unwrap()
}

#[test]
fn account_needed_only_for_github_https() {
    assert!(account_of("https://github.com/a/b.git").needed);
    assert!(account_of("https://GitHub.com/a/b").needed);
    assert!(!account_of("git@github.com:a/b.git").needed);
    assert!(!account_of("https://bitbucket.org/a/b.git").needed);
    assert!(!account_of("https://github.com.evil.example/a/b").needed);
    assert!(!account(&Repo::new().path, &[]).unwrap().needed);
}

#[test]
fn github_only_when_every_remote_is_there() {
    let ssh = ["git@github.com:a/b.git", "ssh://git@github.com/a/b.git", "ssh://git@ssh.github.com:443/a/b.git"];
    for url in ["https://github.com/a/b.git", "https://ten-toi@GitHub.com/a/b"].into_iter().chain(ssh) {
        assert!(account_of(url).github, "{url}");
    }
    for url in [
        "https://bitbucket.org/a/b.git",
        "https://github.com.evil.example/a/b",
        "git@github.cong-ty.vn:a/b.git",
        "C:/github.com/b.git",
    ] {
        assert!(!account_of(url).github, "{url}");
    }
    let r = Repo::new();
    assert!(!account(&r.path, &[]).unwrap().github);
    r.git(&["remote", "add", "origin", ssh[0]]);
    r.git(&["remote", "set-url", "--push", "origin", "https://gitlab.com/a/b.git"]);
    assert!(!account(&r.path, &[]).unwrap().github);
    r.git(&["remote", "set-url", "--push", "origin", ssh[1]]);
    assert!(account(&r.path, &[]).unwrap().github);
    r.git(&["remote", "add", "ban-sao", "https://gitlab.com/a/b.git"]);
    assert!(!account(&r.path, &[]).unwrap().github);
}

#[test]
fn account_from_url_userinfo() {
    assert_eq!(account_of("https://ten-toi@github.com/a/b.git").username.as_deref(), Some("ten-toi"));
    let token = format!("ghp_{}", "a".repeat(36));
    assert_eq!(account_of(&format!("https://{token}@github.com/a/b.git")).username.as_deref(), Some("(URL)"));
}

#[test]
fn account_from_config() {
    let r = Repo::new();
    r.git(&["remote", "add", "origin", "https://github.com/a/b.git"]);
    assert_eq!(account(&r.path, &[]).unwrap(), Account { needed: true, username: None, github: true, gitlab: false });
    r.git(&["config", KEY, "ten-toi"]);
    assert_eq!(account(&r.path, &["ten-toi".into()]).unwrap().username.as_deref(), Some("ten-toi"));
}

#[test]
fn repos_roundtrip() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("sub/repos.json");
    assert_eq!(repos::load(&file).unwrap(), repos::Repos::default());
    let list = repos::Repos {
        repos: vec!["C:/dự án".into()],
        last: Some("C:/dự án".into()),
        accounts: vec!["ten-toi".into()],
        trusted: [("C:/a".into(), vec!["x = y".into()])].into(),
    };
    repos::save(&file, &list).unwrap();
    assert_eq!(repos::load(&file).unwrap(), list);
}

/// Danh sách do bản cũ ghi chưa có tài khoản.
#[test]
fn repos_from_older_version() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    fs::write(&file, r#"{"repos":["C:/a"],"last":"C:/a"}"#).unwrap();
    let list = repos::load(&file).unwrap();
    assert_eq!((list.repos, list.accounts), (vec!["C:/a".to_string()], vec![]));
}

#[test]
fn repos_corrupt_not_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    fs::write(&file, "{hỏng").unwrap();
    assert!(repos::load(&file).is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "{hỏng");
}

#[test]
fn force_push_replaces_own_commit() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    r.commit("a.txt", "2", "sai");
    ops::push(&r.path, false, &run).unwrap();
    ops::commit(&r.path, "đúng", true).unwrap();
    assert!(ops::push(&r.path, false, &run).unwrap_err().contains("rejected"));
    ops::push(&r.path, true, &run).unwrap();
    assert_eq!(r.other().git(&["log", "-1", "--format=%s"]), "đúng");
}

/// Đã fetch nhưng chưa gộp commit của người khác: ghi đè sẽ làm mất nó, nên phải bị từ chối.
#[test]
fn force_push_never_drops_others_work() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    ops::push(&r.path, false, &run).unwrap();
    let o = r.other();
    o.commit("b.txt", "1", "của người khác");
    ops::push(&o.path, false, &run).unwrap();
    r.commit("c.txt", "1", "của tôi");
    assert!(ops::push(&r.path, true, &run).is_err(), "chưa fetch");
    ops::fetch(&r.path, &run).unwrap();
    assert!(ops::push(&r.path, true, &run).is_err(), "đã fetch, chưa gộp");
    assert_eq!(r.other().git(&["log", "-1", "--format=%s"]), "của người khác");
}

#[test]
fn push_tag_reaches_remote() {
    let r = Repo::with_remote();
    let run = Running::default();
    let id = r.commit("a.txt", "1", "một");
    ops::push(&r.path, false, &run).unwrap();
    ops::create_tag(&r.path, "v1", &id, "").unwrap();
    ops::push_tag(&r.path, "v1", &run).unwrap();
    assert_eq!(tags(&r.other().path).unwrap()[0].name, "v1");
}

#[test]
fn delete_remote_branch_here_and_there() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main", "main:feat/x", "main:feat/y"]);
    let o = r.other();
    r.git(&["switch", "-q", "-c", "tạm"]);
    r.commit("a.txt", "2", "chỉ ở feat/x");
    r.git(&["push", "-q", "origin", "tạm:feat/x"]);
    r.git(&["switch", "-q", "main"]);
    r.git(&["branch", "-q", "-D", "tạm"]);
    assert_eq!(only_on(&r.path, "origin/feat/x", true).unwrap(), 1);
    assert_eq!(only_on(&r.path, "origin/feat/y", true).unwrap(), 0);

    ops::delete_remote_branch(&r.path, "origin/feat/x", &run).unwrap();
    let left = |x: &Repo| branches(&x.path).unwrap().into_iter().filter(|b| b.remote).map(|b| b.name).collect::<Vec<_>>();
    assert_eq!(left(&r), ["origin/feat/y", "origin/main"]);
    // Bản clone kia vẫn thấy nhánh cũ; xóa lần nữa thì chỉ dọn bản ghi trên máy.
    assert_eq!(left(&o).len(), 3);
    ops::delete_remote_branch(&o.path, "origin/feat/x", &run).unwrap();
    assert_eq!(left(&o), ["origin/feat/y", "origin/main"]);
    assert!(ops::delete_remote_branch(&r.path, "khác/main", &run).unwrap_err().starts_with("UNKNOWN_REMOTE"));
}

/// Nhánh chưa gắn upstream nhưng đã có trên remote, ví dụ sau khi rebase một nhánh chỉ mới checkout về.
#[test]
fn force_push_without_upstream() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "origin", "main"]);
    ops::commit(&r.path, "một, sửa lại", true).unwrap();
    assert!(status(&r.path).unwrap().upstream.is_none());
    assert!(ops::push(&r.path, false, &run).is_err());
    ops::push(&r.path, true, &run).unwrap();
    assert_eq!(r.other().git(&["log", "-1", "--format=%s"]), "một, sửa lại");
    assert_eq!(status(&r.path).unwrap().upstream.as_deref(), Some("origin/main"));
}

/// Tag trùng tên nhánh: đẩy lần đầu phải đẩy đúng nhánh.
#[test]
fn first_push_of_a_branch_named_like_a_tag() {
    let r = Repo::with_remote();
    let id = r.commit("a.txt", "1\n", "một");
    r.git(&["tag", "main"]);
    ops::push(&r.path, false, &Running::default()).unwrap();
    assert!(r.git(&["ls-remote", "origin", "refs/heads/main"]).starts_with(&id));
    assert_eq!(status(&r.path).unwrap().upstream.as_deref(), Some("origin/main"));
}
