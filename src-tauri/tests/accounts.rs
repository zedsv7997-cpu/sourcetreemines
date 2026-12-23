//! Chạy Git Credential Manager thật nhưng với kho đăng nhập tạm, không đụng tài khoản trên máy.

mod common;
use common::Repo;
use treemine_lib::{accounts::*, git::git_global, repos};

fn sign_in(name: &str) {
    let data = format!("protocol=https\nhost=github.com\nusername={name}\npassword=gia\n\n");
    git_global().args(["credential-manager", "store"]).stdin(data.into()).ok().unwrap();
}

fn sign_out(name: &str) {
    git_global().args(["credential-manager", "github", "logout", name]).ok().unwrap();
}

fn on_github(url: &str) -> Repo {
    let r = Repo::new();
    r.git(&["remote", "add", "origin", url]);
    r
}

/// Cả file chỉ có một test, vì kho đăng nhập tạm được chọn bằng biến môi trường của cả tiến trình.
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
    let listed = || list(&added()).unwrap().into_iter().map(|a| (a.name, a.signed_in)).collect::<Vec<_>>();
    let r = on_github("https://github.com/a/b.git");

    // Chưa có tài khoản nào.
    assert_eq!(listed(), []);
    assert!(!ready(&r.path, &added()).unwrap());
    assert_eq!(add(&file, "thu-mot").unwrap_err(), "SIGNED_OUT\tthu-mot");

    // Windows có sẵn một tài khoản: không tự hiện, kể cả khi repo ghi tên nó.
    sign_in("thu-mot");
    r.git(&["config", KEY, "thu-mot"]);
    assert_eq!(listed(), []);
    assert_eq!(account(&r.path, &added()).unwrap().username, None);
    assert!(!ready(&r.path, &added()).unwrap());

    // Người dùng tự thêm thì mới dùng được. Thêm hai lần vẫn chỉ có một.
    add(&file, "thu-mot").unwrap();
    add(&file, "thu-mot").unwrap();
    assert_eq!(listed(), [("thu-mot".into(), true)]);
    assert_eq!(account(&r.path, &added()).unwrap().username.as_deref(), Some("thu-mot"));
    assert!(ready(&r.path, &added()).unwrap());

    // Nhiều tài khoản: repo vẫn dùng đúng cái đã chọn.
    sign_in("thu-hai");
    assert_eq!(listed(), [("thu-mot".into(), true)]);
    add(&file, "thu-hai").unwrap();
    assert_eq!(listed(), [("thu-mot".into(), true), ("thu-hai".into(), true)]);
    assert_eq!(account(&r.path, &added()).unwrap().username.as_deref(), Some("thu-mot"));

    // Tên ghi sẵn trong URL thì theo URL, không phân biệt hoa thường.
    assert!(ready(&on_github("https://Thu-Hai@github.com/a/b.git").path, &added()).unwrap());
    assert!(!ready(&on_github("https://da-mat@github.com/a/b.git").path, &added()).unwrap());

    // Hết đăng nhập: vẫn còn trong danh sách nhưng repo chưa sẵn sàng; đăng nhập lại là dùng tiếp.
    sign_out("thu-mot");
    assert_eq!(listed(), [("thu-mot".into(), false), ("thu-hai".into(), true)]);
    assert!(!ready(&r.path, &added()).unwrap());
    let ask = "protocol=https\nhost=github.com\nusername=thu-mot\n\n";
    let refused = no_prompt(&r.path).args(["credential", "fill"]).stdin(ask.into()).ok().unwrap_err();
    assert!(refused.contains("user interactivity has been disabled"), "{refused}");
    sign_in("thu-mot");
    assert!(ready(&r.path, &added()).unwrap());

    // Gỡ khỏi app: Windows vẫn giữ đăng nhập.
    remove(&file, "thu-mot").unwrap();
    assert_eq!(listed(), [("thu-hai".into(), true)]);
    assert_eq!(account(&r.path, &added()).unwrap().username, None);
    assert!(in_windows().unwrap().contains(&"thu-mot".to_string()));

    // Repo không dùng tài khoản GitHub thì luôn sẵn sàng.
    assert!(ready(&on_github("git@github.com:a/b.git").path, &[]).unwrap());
}
