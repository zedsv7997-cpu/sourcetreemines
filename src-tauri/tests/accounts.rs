//! Chạy Git Credential Manager thật nhưng với kho đăng nhập tạm, không đụng tài khoản trên máy.

mod common;
use common::Repo;
use treemine_lib::{
    accounts::*,
    git::{Running, git_global},
    read::config,
    repos,
};

fn sign_in(name: &str) {
    let data = format!("protocol=https\nhost=github.com\nusername={name}\npassword=gia\n\n");
    git_global().args(["credential-manager", "store"]).stdin(data.into()).ok().unwrap();
}

fn sign_out(name: &str) {
    git_global().args(["credential-manager", "github", "logout", name]).ok().unwrap();
}

fn gitlab(op: &str) {
    let data = "protocol=https\nhost=gitlab.com\nusername=thu\npassword=gia\n\n";
    git_global().args(["credential-manager", op]).stdin(data.into()).ok().unwrap();
}

fn on(url: &str) -> Repo {
    let r = Repo::new();
    r.git(&["remote", "add", "origin", url]);
    r
}

/// Email và tên của commit mới nhất: của người viết rồi của người ghi.
fn signed(r: &Repo) -> String {
    r.git(&["log", "-1", "--format=%an <%ae> %cn <%ce>"]).trim().into()
}

/// Commit của repo GitHub mang nickname, không mang email thật đặt trong Git, dù commit bằng app hay bằng Git ở terminal.
#[test]
fn commits_carry_the_nickname() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let load = || repos::load(&file).unwrap();
    let nick = |name: &str| repos::Nickname { name: name.into(), email: "7+Thu-Mot@users.noreply.github.com".into() };
    let save = |r: &Repo| repos::update(&file, |list| list.open(&r.path.to_string_lossy())).unwrap();
    let r = on("https://github.com/a/b.git");
    save(&r);

    // Chưa chọn tài khoản, rồi chưa có nickname: không cho commit.
    assert_eq!(ensure_nickname(&r.path, &load()).unwrap_err(), "NO_ACCOUNT");
    repos::update(&file, |list| list.accounts.push("Thu-Mot".into())).unwrap();
    r.git(&["config", KEY, "Thu-Mot"]);
    assert_eq!(ensure_nickname(&r.path, &load()).unwrap_err(), "NO_NICKNAME\tThu-Mot");

    // Đặt xong là repo trong danh sách mang nó ngay, kể cả khi commit ở terminal. Repo không dùng GitHub thì giữ nguyên.
    let other = on("https://example.com/a/b.git");
    save(&other);
    set_nickname(&file, "Thu-Mot", nick("Cáo Nhỏ")).unwrap();
    let hidden = "Cáo Nhỏ <7+Thu-Mot@users.noreply.github.com>";
    r.git(&["commit", "-q", "--allow-empty", "-m", "terminal"]);
    assert_eq!(signed(&r), format!("{hidden} {hidden}"));
    other.git(&["commit", "-q", "--allow-empty", "-m", "x"]);
    ensure_nickname(&other.path, &load()).unwrap();
    assert_eq!(signed(&other), "Người Thử <t@example.com> Người Thử <t@example.com>");

    // Ai đó đặt lại email thật cho repo: lần commit sau của app sửa lại.
    r.git(&["config", "user.email", "that@gmail.com"]);
    ensure_nickname(&r.path, &load()).unwrap();
    r.git(&["commit", "-q", "--allow-empty", "-m", "app"]);
    assert_eq!(signed(&r), format!("{hidden} {hidden}"));

    // Tên ghi trong URL, khác hoa thường.
    let config = |r: &Repo| config(&r.path).unwrap();
    assert_eq!(signer(&config(&on("https://thu-mot@github.com/a/b.git")), &load()).unwrap(), Some(&nick("Cáo Nhỏ")));

    // SSH, tên máy chủ tự đặt cho SSH, và URL chứa token: phải chọn tài khoản để biết là ai, không cần thử kết nối SSH.
    let token = format!("https://ghp_{}@github.com/a/b.git", "a".repeat(40));
    for url in ["git@github.com:a/b.git", "git@github-work:a/b.git", "ssh://git@github.com-work/a/b.git", &token] {
        let r = on(url);
        assert_eq!(signer(&config(&r), &load()), Err("NO_ACCOUNT".into()), "{url}");
        if url == token {
            r.git(&["config", KEY, "Thu-Mot"]);
        } else {
            set_account(&r.path, "Thu-Mot", &Running::default()).unwrap();
            assert_eq!(account(&config(&r), &load().accounts).username.as_deref(), Some("Thu-Mot"));
            assert_eq!(missing(&r.path, &[]).unwrap(), None);
        }
        assert_eq!(signer(&config(&r), &load()).unwrap(), Some(&nick("Cáo Nhỏ")), "{url}");
    }
    assert_eq!(signer(&config(&on("git@gitlab.com:a/b.git")), &load()), Ok(None));
    assert_eq!(set_account(&other.path, "Thu-Mot", &Running::default()).unwrap_err(), "NOT_GITHUB");

    // Gỡ tài khoản thì quên luôn nickname, thêm lại phải đặt lại.
    remove(&file, "Thu-Mot").unwrap();
    assert!(load().nicknames.is_empty());
}

#[test]
fn a_nickname_is_never_an_email() {
    for good in ["zed", "Cáo Nhỏ", "名前", "a.b"] {
        assert_eq!(check_nickname(good), Ok(()), "{good}");
    }
    for bad in ["", "  ", "...", "toi@gmail.com", "a <b>", "a\nb"] {
        assert_eq!(check_nickname(bad), Err("BAD_NICKNAME".into()), "{bad:?}");
    }
    let user = br#"{"login":"octocat","id":583231,"email":"that@gmail.com"}"#;
    assert_eq!(hidden_email("octocat", user).unwrap(), "583231+octocat@users.noreply.github.com");
    assert!(hidden_email("octocat", b"{}").unwrap_err().starts_with("NICKNAME_FAILED"));
}

/// Chỉ một test được đổi biến môi trường, vì kho đăng nhập tạm được chọn bằng biến môi trường của cả tiến trình.
#[test]
fn none_one_many_and_gone() {
    let dir = tempfile::tempdir().unwrap();
    // GCM_GUI_PROMPT=0: test hỏng thì báo lỗi chứ không bật cửa sổ đăng nhập.
    let store = dir.path().join("store");
    for (key, value) in
        [("GCM_CREDENTIAL_STORE", "dpapi"), ("GCM_DPAPI_STORE_PATH", store.to_str().unwrap()), ("GCM_GUI_PROMPT", "0")]
    {
        unsafe { std::env::set_var(key, value) };
    }
    assert_eq!(in_windows().unwrap(), [""; 0], "phải là kho tạm, không phải kho thật");

    let file = dir.path().join("repos.json");
    let added = || repos::load(&file).unwrap().accounts;
    let listed = || list(&repos::load(&file).unwrap()).unwrap().into_iter().map(|a| (a.name, a.signed_in)).collect::<Vec<_>>();
    let r = on("https://github.com/a/b.git");

    // Chưa có tài khoản nào.
    assert_eq!(listed(), []);
    assert!(!any_signed_in(&added()).unwrap());
    assert_eq!(missing(&r.path, &added()).unwrap(), Some("github"));
    assert_eq!(add(&file, "thu-mot").unwrap_err(), "SIGNED_OUT\tthu-mot");

    // Windows có sẵn một tài khoản: không tự hiện, kể cả khi repo ghi tên nó.
    sign_in("thu-mot");
    r.git(&["config", KEY, "thu-mot"]);
    assert_eq!(listed(), []);
    assert_eq!(account(&config(&r.path).unwrap(), &added()).username, None);
    assert_eq!(missing(&r.path, &added()).unwrap(), Some("github"));
    assert!(!any_signed_in(&added()).unwrap());

    // Người dùng tự thêm thì mới dùng được. Thêm hai lần vẫn chỉ có một.
    add(&file, "thu-mot").unwrap();
    add(&file, "thu-mot").unwrap();
    assert_eq!(listed(), [("thu-mot".into(), true)]);
    assert_eq!(account(&config(&r.path).unwrap(), &added()).username.as_deref(), Some("thu-mot"));
    assert_eq!(missing(&r.path, &added()).unwrap(), None);
    assert!(any_signed_in(&added()).unwrap());

    // Nhiều tài khoản: repo vẫn dùng đúng cái đã chọn.
    sign_in("thu-hai");
    assert_eq!(listed(), [("thu-mot".into(), true)]);
    add(&file, "thu-hai").unwrap();
    assert_eq!(listed(), [("thu-mot".into(), true), ("thu-hai".into(), true)]);
    assert_eq!(account(&config(&r.path).unwrap(), &added()).username.as_deref(), Some("thu-mot"));

    // Tên ghi sẵn trong URL thì theo URL, không phân biệt hoa thường.
    assert_eq!(missing(&on("https://Thu-Hai@github.com/a/b.git").path, &added()).unwrap(), None);
    assert_eq!(missing(&on("https://da-mat@github.com/a/b.git").path, &added()).unwrap(), Some("github"));

    // Hết đăng nhập: vẫn còn trong danh sách nhưng repo chưa sẵn sàng; đăng nhập lại là dùng tiếp.
    sign_out("thu-mot");
    assert_eq!(listed(), [("thu-mot".into(), false), ("thu-hai".into(), true)]);
    assert_eq!(missing(&r.path, &added()).unwrap(), Some("github"));
    let ask = "protocol=https\nhost=github.com\nusername=thu-mot\n\n";
    let refused = no_prompt(&r.path).args(["credential", "fill"]).stdin(ask.into()).ok().unwrap_err();
    assert!(refused.contains("user interactivity has been disabled"), "{refused}");
    sign_in("thu-mot");
    assert_eq!(missing(&r.path, &added()).unwrap(), None);

    // Gỡ khỏi app: Windows vẫn giữ đăng nhập.
    remove(&file, "thu-mot").unwrap();
    assert_eq!(listed(), [("thu-hai".into(), true)]);
    assert_eq!(account(&config(&r.path).unwrap(), &added()).username, None);
    assert!(in_windows().unwrap().contains(&"thu-mot".to_string()));

    // Repo không dùng tài khoản GitHub thì luôn sẵn sàng.
    assert_eq!(missing(&on("git@github.com:a/b.git").path, &[]).unwrap(), None);

    // GitLab: Windows có sẵn đăng nhập cũng chưa tính, tới khi người dùng bấm đăng nhập.
    sign_out("thu-hai");
    assert!(!any_signed_in(&added()).unwrap());
    let lab = on("https://gitlab.com/a/b.git");
    gitlab("store");
    let shown = account(&config(&lab.path).unwrap(), &added());
    assert_eq!((shown.needed, shown.gitlab, shown.username), (true, true, None));
    assert_eq!(missing(&lab.path, &added()).unwrap(), Some("gitlab"));
    login_gitlab(&file, &Running::default()).unwrap();
    login_gitlab(&file, &Running::default()).unwrap();
    assert_eq!(listed(), [("thu-hai".into(), false), (GITLAB.into(), true)]);
    assert_eq!(account(&config(&lab.path).unwrap(), &added()).username.as_deref(), Some("GitLab"));
    assert_eq!(missing(&lab.path, &added()).unwrap(), None);
    assert!(any_signed_in(&added()).unwrap(), "chỉ có GitLab cũng đủ để thêm repo");

    // Repo có cả hai nơi thì cần cả hai. Có GitLab không thay được cho GitHub.
    let both = on("https://github.com/a/b.git");
    both.git(&["remote", "add", "ban-sao", "https://gitlab.com/a/b.git"]);
    assert!(!account(&config(&both.path).unwrap(), &added()).gitlab);
    assert_eq!(missing(&both.path, &added()).unwrap(), Some("github"));
    sign_in("thu-hai");
    both.git(&["config", KEY, "thu-hai"]);
    assert_eq!(missing(&both.path, &added()).unwrap(), None);

    // Mất đăng nhập GitLab.
    gitlab("erase");
    assert_eq!(listed(), [("thu-hai".into(), true), (GITLAB.into(), false)]);
    assert_eq!(missing(&lab.path, &added()).unwrap(), Some("gitlab"));
    assert_eq!(missing(&both.path, &added()).unwrap(), Some("gitlab"));
    let ask = "protocol=https\nhost=gitlab.com\n\n";
    let refused = no_prompt(&lab.path).args(["credential", "fill"]).stdin(ask.into()).ok().unwrap_err();
    assert!(refused.contains("user interactivity has been disabled"), "{refused}");

    // URL chứa sẵn token thì không cần đăng nhập.
    assert_eq!(missing(&on("https://oauth2:glpat-x@gitlab.com/a/b.git").path, &[]).unwrap(), None);
    assert_eq!(missing(&on("git@gitlab.com:a/b.git").path, &[]).unwrap(), None);

    // Đăng nhập không xong thì không thêm. Đặt biến này để test không mở trình duyệt.
    unsafe { std::env::set_var("GCM_INTERACTIVE", "never") };
    remove(&file, GITLAB).unwrap();
    assert!(login_gitlab(&file, &Running::default()).unwrap_err().starts_with("LOGIN_FAILED\t"));
    assert_eq!(added(), ["thu-hai"]);
}
