mod common;
use common::{Repo, pull_main};
use std::{fs, path::Path};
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
    ops::fetch(&r.path, &ops::Fetch::default(), &run).unwrap();
    assert_eq!(status(&r.path).unwrap().behind, 1);
    ops::pull(&r.path, &pull_main(), &run).unwrap();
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
    assert!(ops::fetch(&r.path, &ops::Fetch::default(), &run).unwrap_err().starts_with("BAD_NAME\t"));
    assert!(!r.exists("da-chay"));
}

#[test]
fn clone_saves_account() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    ops::push(&r.path, false, &Running::default()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let url = r.path.parent().unwrap().join("r.git");
    let dest = dir.path().join("moi/r");
    ops::clone(url.to_str().unwrap(), &dest, Some("ten-toi"), &Running::default()).unwrap();
    assert!(dest.join("a.txt").exists());
    let saved = treemine_lib::git::git(&dest).args(["config", "--local", "--get", KEY]).ok().unwrap();
    assert_eq!(saved.trim(), "ten-toi");
}

/// Kho chưa có gì, kho mà nhánh chính không còn, và kho không đứng ở nhánh nào.
#[test]
fn clone_of_unusual_repos() {
    let dir = tempfile::tempdir().unwrap();
    let r = Repo::with_remote();
    let bare = r.git(&["remote", "get-url", "origin"]);
    let clone = |name: &str| {
        let dest = dir.path().join(name);
        ops::clone(&bare, &dest, None, &Running::default()).unwrap();
        dest
    };
    assert!(clone("rong").join(".git").exists());
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "origin", "main:khac"]);
    assert!(!clone("mat").join("a.txt").exists());
    r.git(&["--git-dir", &bare, "update-ref", "--no-deref", "HEAD", "khac"]);
    assert!(clone("roi").join("a.txt").exists());
}

#[test]
fn clone_bad_input_refused() {
    let dir = tempfile::tempdir().unwrap();
    let run = Running::default();
    let dest = dir.path().join("b");
    assert!(ops::clone("--upload-pack=x", &dest, None, &run).unwrap_err().starts_with("BAD_NAME"));
    // Thư mục tên .git thì cả thư mục chứa nó thành một repo, với cài đặt do người khác viết.
    for bad in [".GIT", ".git.", ".Git ", ".."].map(|name| dir.path().join(name)).into_iter().chain(["b".into(), "".into()]) {
        let error = ops::clone("C:/khong-co", &bad, None, &run).unwrap_err();
        assert!(error.starts_with("BAD_FOLDER"), "{error}");
        assert!(ops::init(&bad).unwrap_err().starts_with("BAD_FOLDER"));
    }
    assert!(ops::clone("https://github.com/a/b", &dest, Some("x y"), &run).unwrap_err().starts_with("BAD_ACCOUNT"));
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
        let error = ops::clone(&url, &dir.path().join("b"), None, &Running::default()).unwrap_err();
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
    // Git dừng tên máy chủ ở các dấu này nên kết nối tới "evil".
    for end in ["#", "?", "\\"] {
        assert!(!account_of(&format!("https://evil{end}@github.com/a/b")).needed, "{end}");
    }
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
        "https://evil#@github.com/a/b",
        "https://evil?@github.com/a/b",
        "https://evil\\@github.com/a/b",
        "ssh://github.com#@evil/a/b",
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
        closed: vec!["C:/dự án".into()],
        last: Some("C:/dự án".into()),
        accounts: vec!["ten-toi".into()],
        trusted: [("C:/a".into(), vec!["x = y".into()])].into(),
    };
    repos::save(&file, &list).unwrap();
    assert_eq!(repos::load(&file).unwrap(), list);
}

#[test]
fn closed_tab_stays_listed_until_removed() {
    let mut list = repos::Repos::default();
    list.open("C:/a");
    list.open("C:/b");
    list.trusted.insert("C:/b".into(), vec!["x = y".into()]);
    list.close("C:/b");
    list.close("C:/b");
    assert_eq!((list.repos.len(), &list.closed, &list.last), (2, &vec!["C:/b".to_string()], &None));
    assert!(list.trusted.contains_key("C:/b"));

    list.open("C:/b");
    assert_eq!((list.repos.len(), list.closed.len(), list.last.as_deref()), (2, 0, Some("C:/b")));
    list.close("C:/a");
    assert_eq!(list.last.as_deref(), Some("C:/b"));

    list.remove("C:/a");
    list.remove("C:/b");
    assert_eq!(list, repos::Repos::default());
}

/// Chỉ hỏi xem có được xóa không, bằng đường dẫn giả, không gọi tới phần xóa.
#[test]
fn drives_and_personal_folders_are_not_deletable() {
    for (dir, ok) in [
        (r"\\?\C:\", false),
        (r"\\?\D:\", false),
        (r"\\?\C:\Users", false),
        (r"\\?\C:\Users\toi", false),
        ("w", false),
        (r"\\?\C:\Users\toi\code\web", true),
        (r"\\?\D:\web", true),
    ] {
        assert_eq!(repos::deletable(Path::new(dir), Path::new(r"\\?\C:\Users\toi")), ok, "{dir}");
    }
}

/// Mọi thư mục ở đây đều nằm trong thư mục tạm của test.
#[test]
fn delete_leaves_unlisted_folders_and_forgets_missing_ones() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let kept = dir.path().join("khac");
    fs::create_dir(&kept).unwrap();
    let error = repos::delete(&file, kept.to_str().unwrap(), std::ptr::null_mut()).unwrap_err();
    assert!(error.starts_with("NOT_DELETED\t") && kept.exists());
    let gone = dir.path().join("da-mat").to_str().unwrap().replace('\\', "/");
    repos::update(&file, |list| list.open(&gone)).unwrap();
    assert_eq!(repos::delete(&file, &gone, std::ptr::null_mut()).unwrap(), repos::Repos::default());
}

/// Repo thử nằm trong thư mục tạm của test.
#[test]
#[ignore = "để lại một thư mục trong Thùng rác"]
fn deleted_repo_goes_to_the_recycle_bin() {
    let r = Repo::new();
    r.commit("thư mục/a.txt", "1", "một");
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let path = r.path.to_str().unwrap().replace('\\', "/");
    assert!(r.path.starts_with(std::env::temp_dir()));
    repos::update(&file, |list| list.open(&path)).unwrap();
    println!("{path}");
    assert_eq!(repos::delete(&file, &path, std::ptr::null_mut()).unwrap(), repos::Repos::default());
    assert!(!r.path.exists());
}

/// Danh sách do bản cũ ghi chưa có tài khoản và tab đã đóng.
#[test]
fn repos_from_older_version() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    fs::write(&file, r#"{"repos":["C:/a"],"last":"C:/a"}"#).unwrap();
    let list = repos::load(&file).unwrap();
    assert_eq!((list.repos, list.accounts, list.closed), (vec!["C:/a".to_string()], vec![], vec![]));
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
    ops::fetch(&r.path, &ops::Fetch::default(), &run).unwrap();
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

/// Upstream mang tên khác tên nhánh trên máy: gửi đúng vào nhánh đó, như Sourcetree.
#[test]
fn push_goes_to_the_upstream_whatever_its_name() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main:khác/tên"]);
    let id = r.commit("a.txt", "2", "hai");
    ops::push(&r.path, false, &run).unwrap();
    assert_eq!(r.git(&["ls-remote", "--heads", "origin"]), format!("{id}\trefs/heads/khác/tên"));
    ops::commit(&r.path, "hai, sửa lại", true).unwrap();
    ops::push(&r.path, true, &run).unwrap();
    assert_eq!(status(&r.path).unwrap().ahead, 0);
}

/// `push.default` của người dùng có thể bảo Git gửi mọi nhánh trùng tên; gửi đè kiểu đó là đè cả nhánh khác.
#[test]
fn push_sends_only_the_current_branch() {
    let r = Repo::with_remote();
    let run = Running::default();
    let one = r.commit("a.txt", "1", "một");
    r.git(&["branch", "phụ"]);
    r.git(&["push", "-q", "-u", "origin", "main", "phụ"]);
    r.git(&["config", "push.default", "matching"]);
    r.git(&["switch", "-q", "phụ"]);
    r.commit("p.txt", "1", "chưa muốn gửi");
    r.git(&["switch", "-q", "main"]);
    for force in [false, true] {
        let id = r.commit("a.txt", &format!("{force}"), "của main");
        ops::push(&r.path, force, &run).unwrap();
        let heads = r.git(&["ls-remote", "--heads", "origin"]);
        assert_eq!(heads, format!("{id}\trefs/heads/main\n{one}\trefs/heads/phụ"), "force={force}");
    }
}

/// Hộp xác nhận gửi đè dựa vào danh sách này, nên phải đủ dù History đang lọc hay chưa tải hết.
#[test]
fn replaced_lists_what_a_force_push_drops() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.commit("a.txt", "2", "hai");
    r.commit("a.txt", "3", "ba");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    let lost = || {
        let (name, list) = ops::replaced(&r.path).unwrap();
        (name, list.into_iter().map(|c| c.subject).collect::<Vec<_>>())
    };
    assert_eq!(lost(), ("origin/main".into(), vec![]));
    r.git(&["reset", "-q", "--hard", "HEAD~2"]);
    r.commit("b.txt", "1", "của tôi");
    assert_eq!(lost(), ("origin/main".into(), vec!["ba".into(), "hai".into()]));
    r.git(&["branch", "--unset-upstream"]);
    assert_eq!(lost().1.len(), 2);
}

/// Lấy về từ kho gốc nhưng gửi lên bản chép của mình (remote.pushDefault).
#[test]
fn push_follows_the_push_remote() {
    let r = Repo::with_remote();
    let run = Running::default();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    let mine = r.path.parent().unwrap().join("mine.git");
    r.git(&["init", "-q", "--bare", mine.to_str().unwrap()]);
    r.git(&["remote", "add", "mine", mine.to_str().unwrap()]);
    r.git(&["config", "remote.pushDefault", "mine"]);
    r.git(&["switch", "-q", "-c", "sửa", "--track", "origin/main"]);
    let id = r.commit("a.txt", "2", "hai");
    // Chưa từng gửi lên đó thì chưa có gì để thay.
    let (name, lost) = ops::replaced(&r.path).unwrap();
    assert_eq!((name.as_str(), lost.len()), ("mine/sửa", 0));
    ops::push(&r.path, false, &run).unwrap();
    assert_eq!(r.git(&["ls-remote", "--heads", "mine"]), format!("{id}\trefs/heads/sửa"));
    assert!(!r.git(&["ls-remote", "--heads", "origin"]).contains(&id));
    assert_eq!(ops::replaced(&r.path).unwrap().0, "mine/sửa");
}

/// Nhánh theo dõi một nhánh khác ngay trên máy thì chưa có chỗ trên remote.
#[test]
fn push_of_a_branch_that_tracks_a_local_one() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["switch", "-q", "-c", "nhánh-con", "--track", "main"]);
    let id = r.commit("a.txt", "2", "hai");
    ops::push(&r.path, false, &Running::default()).unwrap();
    assert_eq!(r.git(&["ls-remote", "--heads", "origin"]), format!("{id}\trefs/heads/nhánh-con"));
}

/// Dừng giữa chừng thì Git bị giết ngang, không tự dọn được: để lại thư mục dở thì lần sau không sao chép lại được.
#[test]
fn cancelled_clone_leaves_nothing_behind() {
    let source = Repo::new();
    for i in 0..2000 {
        source.write(&format!("d{}/f{i}.txt", i % 40), &format!("{i}\n").repeat(40));
    }
    source.git(&["add", "-A"]);
    source.git(&["commit", "-q", "-m", "nhiều"]);
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("w");
    let run = Running::default();
    let url = format!("file:///{}", source.path.to_str().unwrap().replace('\\', "/"));
    let result = std::thread::scope(|s| {
        let clone = s.spawn(|| ops::clone(&url, &dest, None, &run));
        while !dir.path().join("w/.git/config").exists() && !clone.is_finished() {
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        run.cancel();
        clone.join().unwrap()
    });
    assert_eq!(result, Err("CANCELLED".into()));
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    ops::clone(&url, &dest, None, &run).unwrap();
    // Thư mục có sẵn của người dùng thì không đụng tới.
    assert!(ops::clone(&url, &dest, None, &run).unwrap_err().contains("already exists"));
    assert!(dir.path().join("w/d0/f0.txt").exists());
}

/// Đóng nhanh hai tab là hai lệnh chạy cùng lúc trên một file.
#[test]
fn list_changes_made_at_the_same_time_all_stay() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    std::thread::scope(|s| {
        for i in 0..16 {
            let file = &file;
            s.spawn(move || repos::update(file, |list| list.open(&format!("C:/{i}"))).unwrap());
        }
    });
    assert_eq!(repos::load(&file).unwrap().repos.len(), 16);
}

/// Người dùng bật lời nhắc này cho cả máy: không gửi khi submodule còn commit chưa có ở đâu ngoài máy này.
#[test]
fn push_keeps_the_submodule_reminder_of_the_user() {
    let r = Repo::with_submodule();
    r.git(&["commit", "-q", "-a", "-m", "submodule mới"]);
    let bare = r.path.parent().unwrap().join("r.git");
    r.git(&["init", "-q", "--bare", bare.to_str().unwrap()]);
    r.git(&["remote", "add", "origin", bare.to_str().unwrap()]);
    r.git(&["config", "push.recurseSubmodules", "check"]);
    let error = ops::push(&r.path, false, &Running::default()).unwrap_err();
    assert!(error.contains("submodule paths contain changes"), "{error}");
}

#[test]
fn remotes_show_where_they_go_without_secrets() {
    let r = Repo::new();
    r.git(&["remote", "add", "hai", "https://toi:matkhau@example.com/x.git"]);
    r.git(&["remote", "set-url", "--push", "hai", "https://noi-khac.example/y.git"]);
    r.git(&["remote", "set-url", "--push", "--add", "hai", "https://toi:matkhau@noi-nua.example/z.git"]);
    r.git(&["remote", "add", "origin", "git@github.com:a/b.git"]);
    // Kho chỉ tải một phần thì Git ghi thêm bộ lọc ở cuối dòng.
    r.git(&["config", "remote.origin.promisor", "true"]);
    r.git(&["config", "remote.origin.partialclonefilter", "blob:none"]);
    let remote = |name: &str, url: &str, push: &[&str]| Remote {
        name: name.into(),
        url: url.into(),
        push: push.iter().map(|u| u.to_string()).collect(),
    };
    let hai = remote("hai", "https://example.com/x.git", &["https://noi-khac.example/y.git", "https://noi-nua.example/z.git"]);
    let origin = remote("origin", "git@github.com:a/b.git", &["git@github.com:a/b.git"]);
    assert_eq!(remotes(&r.path).unwrap(), [hai, origin]);
    assert_eq!(remotes(&Repo::new().path).unwrap(), []);
}

#[test]
fn add_edit_and_delete_remote() {
    let r = Repo::with_remote();
    let bare = r.git(&["remote", "get-url", "origin"]);
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    let list = || remotes(&r.path).unwrap().into_iter().map(|m| (m.name, m.url)).collect::<Vec<_>>();
    let one = |name: &str, url: &str| (name.to_string(), url.to_string());

    ops::add_remote(&r.path, "gốc", "https://example.com/a.git").unwrap();
    assert_eq!(list(), [one("gốc", "https://example.com/a.git"), one("origin", &bare)]);
    assert!(ops::add_remote(&r.path, "origin", "https://example.com/b.git").unwrap_err().contains("already exists"));

    // Đổi tên thì nhánh trên máy vẫn gắn với nó, và địa chỉ giữ nguyên.
    ops::edit_remote(&r.path, "origin", "chính", None).unwrap();
    assert_eq!(status(&r.path).unwrap().upstream.as_deref(), Some("chính/main"));
    assert_eq!(list()[0], one("chính", &bare));
    ops::edit_remote(&r.path, "chính", "chính", Some("https://example.com/c.git")).unwrap();
    assert_eq!(list()[0], one("chính", "https://example.com/c.git"));

    let before = list();
    for (name, url) in [
        ("-u", "https://example.com/x.git"),
        ("", "https://example.com/x.git"),
        ("x", "--upload-pack=x"),
        ("x", "https://toi:matkhau@example.com/x.git"),
    ] {
        assert!(ops::add_remote(&r.path, name, url).is_err(), "thêm {name} {url}");
        assert!(ops::edit_remote(&r.path, "gốc", name, Some(url)).is_err(), "sửa {name} {url}");
    }
    assert_eq!(list(), before);

    ops::delete_remote(&r.path, "chính").unwrap();
    assert_eq!(list(), [one("gốc", "https://example.com/a.git")]);
    assert!(branches(&r.path).unwrap().iter().all(|b| !b.remote));
    assert!(status(&r.path).unwrap().upstream.is_none());
}

#[test]
fn branches_say_where_they_pull_from_and_push_to() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    r.git(&["branch", "gắn-main", "--track", "origin/main"]);
    r.git(&["branch", "chưa-gắn"]);
    r.git(&["branch", "theo-nhánh-máy", "--track", "main"]);
    let at = |name: &str| {
        let b = branches(&r.path).unwrap().into_iter().find(|b| !b.remote && b.name == name).unwrap();
        (b.upstream, b.target)
    };
    let to = |remote: &str, name: &str| Some((remote.to_string(), name.to_string()));
    assert_eq!(at("main"), (to("origin", "main"), to("origin", "main")));
    assert_eq!(at("gắn-main"), (to("origin", "main"), to("origin", "main")));
    assert_eq!(at("chưa-gắn"), (None, None));
    assert_eq!(at("theo-nhánh-máy"), (None, None));
    // Lấy về một nơi, gửi lên nơi khác.
    r.git(&["remote", "add", "mine", "https://example.com/a.git"]);
    r.git(&["config", "remote.pushDefault", "mine"]);
    assert_eq!(at("gắn-main"), (to("origin", "main"), to("mine", "gắn-main")));
}

#[test]
fn fetch_does_only_what_was_chosen() {
    let r = Repo::with_remote();
    let run = Running::default();
    let id = r.commit("a.txt", "1", "một");
    r.git(&["tag", "v1"]);
    r.git(&["push", "-q", "-u", "origin", "main"]);
    r.git(&["push", "-q", "origin", "main:cũ", "v1"]);
    let second = Repo::with_remote();
    second.commit("b.txt", "1", "ở kho hai");
    second.git(&["push", "-q", "origin", "main"]);
    r.git(&["remote", "add", "hai", &second.git(&["remote", "get-url", "origin"])]);
    let o = r.other();
    o.git(&["push", "-q", "origin", "--delete", "cũ"]);
    let moved = o.commit("c.txt", "1", "hai");
    o.git(&["tag", "-f", "v1"]);
    o.git(&["push", "-q", "-f", "origin", "main", "v1"]);
    let names = || branches(&r.path).unwrap().into_iter().filter(|b| b.remote).map(|b| b.name).collect::<Vec<_>>();
    let fetch = |how: ops::Fetch| ops::fetch(&r.path, &how, &run);

    fetch(ops::Fetch { remote: Some("hai".into()), ..Default::default() }).unwrap();
    assert_eq!(
        (names(), status(&r.path).unwrap().behind),
        (vec!["hai/main".into(), "origin/cũ".into(), "origin/main".into()], 0)
    );
    fetch(ops::Fetch::default()).unwrap();
    assert_eq!((names().len(), status(&r.path).unwrap().behind), (3, 1));
    fetch(ops::Fetch { prune: true, ..Default::default() }).unwrap();
    assert_eq!(names(), ["hai/main", "origin/main"]);

    let v1 = || r.git(&["rev-parse", "v1"]);
    assert!(fetch(ops::Fetch { tags: true, ..Default::default() }).unwrap_err().contains("would clobber existing tag"));
    assert_eq!(v1(), id);
    fetch(ops::Fetch { tags: true, force: true, ..Default::default() }).unwrap();
    assert_eq!(v1(), moved);
    let unknown = fetch(ops::Fetch { remote: Some("lạ".into()), ..Default::default() });
    assert_eq!(unknown, Err("UNKNOWN_REMOTE\tlạ".into()));
}

/// main trên máy và "feat" trên remote mỗi bên có một commit riêng.
fn both_moved() -> Repo {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    r.git(&["push", "-q", "origin", "main:feat"]);
    let o = r.other();
    o.git(&["switch", "-q", "feat"]);
    o.commit("b.txt", "1", "của feat");
    o.git(&["push", "-q", "origin", "feat"]);
    r.commit("c.txt", "1", "của tôi");
    r
}

#[test]
fn pull_takes_the_chosen_branch_in_the_chosen_way() {
    let r = both_moved();
    let own = r.git(&["rev-parse", "HEAD"]);
    // Không chọn rebase thì là gộp, dù cài đặt của người dùng nói khác.
    r.git(&["config", "pull.rebase", "true"]);
    let feat = || ops::Pull { branch: "feat".into(), ..pull_main() };
    let pull = |from: &str, how: ops::Pull| {
        r.git(&["reset", "-q", "--hard", from]);
        ops::pull(&r.path, &how, &Running::default())
    };
    let parents = || r.git(&["log", "-1", "--format=%P"]).split(' ').count();

    pull(&own, feat()).unwrap();
    assert_eq!((r.exists("b.txt"), parents()), (true, 2));
    assert_eq!(r.git(&["rev-parse", "origin/feat"]), r.git(&["rev-parse", "HEAD^2"]));
    pull(&own, ops::Pull { log: true, ..feat() }).unwrap();
    assert!(r.git(&["log", "-1", "--format=%b"]).contains("của feat"));
    pull(&own, ops::Pull { commit: false, ..feat() }).unwrap();
    assert_eq!(status(&r.path).unwrap().state.as_deref(), Some("merge"));
    pull(&own, ops::Pull { rebase: true, ..feat() }).unwrap();
    assert_eq!(r.git(&["log", "--format=%s"]), "của tôi\ncủa feat\nmột");

    // Máy này không có gì riêng thì chỉ cần đi tới, trừ khi muốn luôn có commit gộp.
    for (no_ff, count) in [(false, 1), (true, 2)] {
        pull(&format!("{own}~1"), ops::Pull { no_ff, ..feat() }).unwrap();
        assert_eq!((r.exists("b.txt"), parents()), (true, count), "no_ff={no_ff}");
    }
    assert_eq!(pull(&own, ops::Pull { remote: "lạ".into(), ..feat() }), Err("UNKNOWN_REMOTE\tlạ".into()));
    assert_eq!(pull(&own, ops::Pull { branch: "-x".into(), ..feat() }), Err("BAD_NAME\t-x".into()));
    r.git(&["switch", "-q", "--detach"]);
    assert_eq!(pull(&own, feat()), Err("DETACHED".into()));
}

/// Lấy về đúng nhánh đang theo dõi thì các nhánh khác của remote đó cũng được cập nhật theo.
#[test]
fn pull_of_the_upstream_refreshes_the_other_branches() {
    let r = both_moved();
    ops::pull(&r.path, &pull_main(), &Running::default()).unwrap();
    assert_eq!(r.git(&["log", "-1", "--format=%s", "origin/feat"]), "của feat");
}

/// `gh pr checkout` gắn nhánh thẳng với địa chỉ của người gửi, có khi với refs/pull/<số>/head.
#[test]
fn branch_tied_to_an_address_pulls_and_pushes_there() {
    let r = both_moved();
    let run = Running::default();
    let url = format!("file:///{}", r.git(&["remote", "get-url", "origin"]).replace('\\', "/"));
    r.git(&["config", "branch.main.remote", &url]);
    r.git(&["config", "branch.main.merge", "refs/pull/1/head"]);
    let main = branches(&r.path).unwrap().into_iter().find(|b| b.current).unwrap();
    assert_eq!(main.target, Some((url.clone(), "refs/pull/1/head".into())));
    let there = ops::Send { local: "main".into(), to: "refs/pull/1/head".into(), track: true };
    ops::push_to(&r.path, &url, &[there], false, &run).unwrap();
    assert_eq!(r.git(&["ls-remote", "origin", "refs/pull/1/head"]).split('\t').next(), Some(&*main.id));
    ops::pull(&r.path, &ops::Pull { remote: url, branch: "feat".into(), ..pull_main() }, &run).unwrap();
    assert!(r.exists("b.txt"));
}

/// Vừa tạo kho trên máy rồi nối nó với một kho đã có sẵn bản ghi.
#[test]
fn pull_into_a_repo_made_here() {
    let there = Repo::with_remote();
    there.commit("a.txt", "1", "ở remote");
    there.git(&["push", "-q", "origin", "main"]);
    let url = there.git(&["remote", "get-url", "origin"]);
    let run = Running::default();

    let empty = Repo::new();
    ops::add_remote(&empty.path, "origin", &url).unwrap();
    ops::pull(&empty.path, &pull_main(), &run).unwrap();
    assert_eq!(empty.git(&["log", "--format=%s"]), "ở remote");
    let empty = Repo::new();
    ops::add_remote(&empty.path, "origin", &url).unwrap();
    ops::pull(&empty.path, &ops::Pull { rebase: true, ..pull_main() }, &run).unwrap();
    assert!(empty.exists("a.txt"));
    let empty = Repo::new();
    ops::add_remote(&empty.path, "origin", &url).unwrap();
    empty.git(&["config", "merge.ff", "false"]);
    ops::pull(&empty.path, &ops::Pull { no_ff: true, ..pull_main() }, &run).unwrap();
    assert!(empty.exists("a.txt"));

    // Đã có bản ghi riêng thì hai bên không chung gì: gộp bị từ chối, còn rebase thì được.
    let own = Repo::new();
    own.commit("b.txt", "1", "ở máy");
    ops::add_remote(&own.path, "origin", &url).unwrap();
    assert!(ops::pull(&own.path, &pull_main(), &run).unwrap_err().contains("refusing to merge unrelated histories"));
    ops::pull(&own.path, &ops::Pull { rebase: true, ..pull_main() }, &run).unwrap();
    assert_eq!(own.git(&["log", "--format=%s"]), "ở máy\nở remote");
}

// App tách `git pull` ra thành hai bước, nên các test sau giữ lại những điều Git vẫn tự làm.

fn pull_from(r: &Repo, branch: &str, rebase: bool) -> Result<(), String> {
    ops::pull(&r.path, &ops::Pull { branch: branch.into(), rebase, ..pull_main() }, &Running::default())
}

#[test]
fn rebase_pull_leaves_out_what_the_remote_dropped() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["push", "-q", "-u", "origin", "main"]);
    let o = r.other();
    r.commit("b.txt", "1", "bị bỏ");
    r.git(&["push", "-q"]);
    o.commit("d.txt", "1", "thay thế");
    o.git(&["push", "-q", "-f", "origin", "main"]);
    r.commit("c.txt", "1", "của tôi");
    pull_from(&r, "main", true).unwrap();
    assert_eq!(r.git(&["log", "--format=%s"]), "của tôi\nthay thế\nmột");
    // Remote không có gì mới thì commit của tôi giữ nguyên mã.
    let id = r.git(&["rev-parse", "HEAD"]);
    pull_from(&r, "main", true).unwrap();
    assert_eq!(r.git(&["rev-parse", "HEAD"]), id);
}

/// Không có commit riêng thì chỉ đi tới, và hook của việc gộp vẫn chạy.
#[test]
fn rebase_pull_only_moves_forward_when_it_can() {
    let r = both_moved();
    r.git(&["reset", "-q", "--hard", "HEAD~1"]);
    r.write(".git/hooks/post-merge", "#!/bin/sh\necho x > da-chay\n");
    r.git(&["config", "merge.ff", "false"]);
    pull_from(&r, "feat", true).unwrap();
    assert_eq!((r.git(&["log", "--format=%s"]), r.exists("da-chay")), ("của feat\nmột".into(), true));
}

#[test]
fn pull_names_the_merge_after_the_remote() {
    let r = both_moved();
    pull_from(&r, "feat", false).unwrap();
    let url = r.git(&["remote", "get-url", "origin"]).replace('\\', "/");
    let subject = r.git(&["log", "-1", "--format=%s"]).replace('\\', "/");
    assert_eq!(subject, format!("Merge branch 'feat' of {}", url.trim_end_matches(".git")));
}

#[test]
fn pull_follows_its_own_settings() {
    std::thread::scope(|s| {
        // (pull.ff, có commit riêng, số commit cha sau khi lấy về)
        for (ff, own, parents) in [("false", false, 2), ("true", false, 1), ("only", false, 1), ("only", true, 2)] {
            s.spawn(move || {
                let r = both_moved();
                if !own {
                    r.git(&["reset", "-q", "--hard", "HEAD~1"]);
                }
                r.git(&["config", "pull.ff", ff]);
                pull_from(&r, "feat", false).unwrap();
                assert_eq!(r.git(&["log", "-1", "--format=%P"]).split(' ').count(), parents, "pull.ff={ff}");
            });
        }
        for rebase in [false, true] {
            s.spawn(move || {
                let r = both_moved();
                r.write("a.txt", "đang sửa");
                assert!(pull_from(&r, "feat", true).is_err());
                r.git(&["config", "pull.autoStash", "true"]);
                pull_from(&r, "feat", rebase).unwrap();
                assert_eq!((r.read("a.txt"), r.exists("b.txt")), ("đang sửa".into(), true), "rebase={rebase}");
            });
        }
    });
}

/// Nhánh đang theo dõi đã bị xóa ở remote.
#[test]
fn pull_of_a_deleted_branch_says_so() {
    let r = both_moved();
    r.git(&["switch", "-q", "-c", "feat", "--track", "origin/feat"]);
    r.git(&["push", "-q", "origin", ":feat"]);
    r.git(&["update-ref", "refs/remotes/origin/feat", "HEAD"]);
    for rebase in [false, true] {
        let error = pull_from(&r, "feat", rebase).unwrap_err();
        assert!(error.contains("no such ref was fetched"), "{error}");
    }
}

/// Hộp Pull đánh dấu sẵn "rebase" theo cài đặt của người dùng.
#[test]
fn rebase_setting_is_read_and_followed() {
    let r = both_moved();
    let get = |branch: &str| rebases(&r.path, branch).unwrap();
    assert!(!get("main"));
    r.git(&["config", "pull.rebase", "true"]);
    assert!(get("main"));
    r.git(&["config", "branch.main.rebase", "false"]);
    assert!(!get("main") && get("khác"));
    // Kiểu rebase riêng của họ: giữ nguyên các commit gộp.
    r.git(&["config", "branch.main.rebase", "merges"]);
    assert!(get("main"));
    r.git(&["switch", "-q", "-c", "phụ", "HEAD~1"]);
    r.commit("d.txt", "1", "của phụ");
    r.git(&["switch", "-q", "main"]);
    r.git(&["merge", "-q", "--no-edit", "phụ"]);
    ops::pull(&r.path, &ops::Pull { branch: "feat".into(), rebase: true, ..pull_main() }, &Running::default()).unwrap();
    assert_eq!(r.git(&["rev-list", "--count", "--merges", "HEAD"]), "1");
}

#[test]
fn push_sends_the_chosen_branches() {
    let r = Repo::with_remote();
    let run = Running::default();
    let id = r.commit("a.txt", "1", "một");
    r.git(&["branch", "phụ"]);
    r.git(&["branch", "riêng"]);
    r.git(&["tag", "v1"]);
    let send = |local: &str, to: &str, track| ops::Send { local: local.into(), to: to.into(), track };
    let there = || r.git(&["ls-remote", "--heads", "--tags", "origin"]);
    let upstream = |name: &str| branches(&r.path).unwrap().into_iter().find(|b| b.name == name).unwrap().upstream;

    ops::push_to(&r.path, "origin", &[send("main", "main", true), send("phụ", "tên/khác", false)], false, &run).unwrap();
    assert_eq!(there(), format!("{id}\trefs/heads/main\n{id}\trefs/heads/tên/khác"));
    assert_eq!((upstream("main"), upstream("phụ")), (Some(("origin".into(), "main".into())), None));
    ops::push_to(&r.path, "origin", &[], true, &run).unwrap();
    assert_eq!(there(), format!("{id}\trefs/heads/main\n{id}\trefs/heads/tên/khác\n{id}\trefs/tags/v1"));

    assert_eq!(ops::push_to(&r.path, "lạ", &[send("main", "main", true)], false, &run), Err("UNKNOWN_REMOTE\tlạ".into()));
    for (local, to) in [("main", "-x"), ("main", ""), ("-x", "main")] {
        assert!(ops::push_to(&r.path, "origin", &[send(local, to, true)], false, &run).unwrap_err().starts_with("BAD_NAME"));
    }
}
