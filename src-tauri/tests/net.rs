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
    // Thư mục tên .git thì cả thư mục chứa nó thành một repo, với cài đặt do người khác viết.
    for name in [".GIT", ".git.", ".Git "] {
        let error = ops::clone(&format!("C:/khong-co/{name}/"), dir.path(), None, &run).unwrap_err();
        assert!(error.starts_with("NO_REPO_NAME"), "{error}");
    }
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
    let run = Running::default();
    let url = format!("file:///{}", source.path.to_str().unwrap().replace('\\', "/"));
    let result = std::thread::scope(|s| {
        let clone = s.spawn(|| ops::clone(&url, dir.path(), None, &run));
        while !dir.path().join("w/.git/config").exists() && !clone.is_finished() {
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        run.cancel();
        clone.join().unwrap()
    });
    assert_eq!(result, Err("CANCELLED".into()));
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    ops::clone(&url, dir.path(), None, &run).unwrap();
    // Thư mục có sẵn của người dùng thì không đụng tới.
    assert!(ops::clone(&url, dir.path(), None, &run).unwrap_err().contains("already exists"));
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
