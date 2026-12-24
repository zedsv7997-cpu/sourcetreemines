//! Submodule: mở, cập nhật, đi theo kho ngoài, thêm, đổi địa chỉ, gỡ.

mod common;
use common::{Repo, junction, serve};
use std::{
    collections::BTreeMap,
    fs,
    time::{Duration, Instant},
};
use treemine_lib::{git::Running, ops, submodules::*, trust};

/// Dài hơn mọi lúc máy bận, ngắn hơn một lần đụng tới máy không có thật (21 giây).
const BUSY: Duration = Duration::from_secs(15);

fn risks_of(r: &Repo) -> Vec<String> {
    trust::risks(&r.path, &BTreeMap::new()).unwrap()
}

fn status(r: &Repo) -> String {
    r.git(&["status", "--porcelain", "--ignore-submodules=none"])
}

fn head(r: &Repo, path: &str) -> String {
    r.git(&["-C", path, "rev-parse", "HEAD"])
}

fn empty(r: &Repo, path: &str) -> bool {
    fs::read_dir(r.path.join(path)).unwrap().next().is_none()
}

fn open(r: &Repo, path: &str) -> Result<(), String> {
    update(&r.path, Some(path), &Running::default(), &|| Ok(()))
}

fn settings(r: &Repo) -> String {
    r.git(&["config", "--local", "--list"]).lines().filter(|l| l.starts_with("submodule.")).collect::<Vec<_>>().join("\n")
}

/// `lib` có hai commit, a.txt là "1" rồi "2".
fn library() -> (Repo, String, String) {
    let lib = Repo::new();
    let (one, two) = (lib.commit("a.txt", "1", "một"), lib.commit("a.txt", "2", "hai"));
    (lib, one, two)
}

#[test]
fn opening_brings_the_recorded_commit_and_what_is_inside() {
    let (core, lib, r) = (Repo::new(), Repo::new(), Repo::new());
    let web = serve(&[("core", &core), ("lib", &lib), ("up", &r)]);
    let deep = core.commit("c.txt", "c", "một");
    lib.commit("a.txt", "1", "một");
    // Địa chỉ tương đối thì tính từ nơi đã lấy kho ngoài về.
    lib.link("trong", "../core", &deep);
    let id = lib.git(&["rev-parse", "HEAD"]);
    lib.commit("a.txt", "2", "hai");
    r.git(&["remote", "add", "origin", &format!("{web}/up")]);
    r.git(&["config", "credential.https://github.com.username", "ten-toi"]);
    r.link("nhom/phu", "../lib", &id);

    let shown = |open| Submodule { path: "nhom/phu".into(), url: "../lib".into(), open };
    assert_eq!(list(&r.path).unwrap(), [shown(false)]);
    open(&r, "nhom/phu").unwrap();
    assert_eq!(list(&r.path).unwrap(), [shown(true)]);
    assert_eq!((r.read("nhom/phu/a.txt"), head(&r, "nhom/phu")), ("1".into(), id));
    assert_eq!((r.read("nhom/phu/trong/c.txt"), head(&r, "nhom/phu/trong")), ("c".into(), deep));
    assert_eq!(status(&r), "");
    // Đúng chỗ như khi Git tự làm, nên gỡ thư mục đi thì kho của nó vẫn còn.
    assert!(r.path.join("nhom/phu/.git").is_file() && r.exists(".git/modules/nhom/phu/modules/trong/HEAD"));
    // Cùng tài khoản với kho ngoài.
    for path in ["nhom/phu", "nhom/phu/trong"] {
        assert_eq!(r.git(&["-C", path, "config", "credential.https://github.com.username"]), "ten-toi");
        assert_eq!(risks_of(&r.sub(path)), [""; 0]);
    }
    assert_eq!(risks_of(&r), [""; 0]);
    // Mở rồi thì làm lại cũng không sao.
    open(&r, "nhom/phu").unwrap();
}

#[test]
fn the_recorded_commit_may_be_on_no_branch() {
    let (lib, r) = (Repo::new(), Repo::new());
    let web = serve(&[("lib", &lib)]);
    lib.commit("a.txt", "1", "một");
    lib.git(&["switch", "-q", "--detach"]);
    let one = lib.commit("a.txt", "lẻ 1", "lẻ");
    let two = lib.commit("a.txt", "lẻ 2", "lẻ");
    lib.git(&["switch", "-q", "main"]);
    r.link("phu", &format!("{web}/lib"), &one);
    open(&r, "phu").unwrap();
    assert_eq!(r.read("phu/a.txt"), "lẻ 1");
    r.sub("phu").git(&["switch", "-q", "main"]);
    r.point("phu", &two);
    open(&r, "phu").unwrap();
    assert_eq!((r.read("phu/a.txt"), status(&r)), ("lẻ 2".into(), String::new()));
}

#[test]
fn all_at_once_leaves_out_what_the_repo_says_to_leave() {
    let (lib, one, _) = library();
    let web = serve(&[("lib", &lib)]);
    let r = Repo::new();
    let url = format!("{web}/lib");
    r.link("a", "http://127.0.0.1:1/khong-co", &one);
    r.link("b", &url, &one);
    r.link("c", &url, &one);
    r.git(&["config", "--file", ".gitmodules", "submodule.c.update", "none"]);
    // Một cái hỏng thì những cái khác vẫn được mở.
    let failed = update(&r.path, None, &Running::default(), &|| Ok(())).unwrap_err();
    assert!(failed.contains("127.0.0.1"), "{failed}");
    let shown: Vec<_> = list(&r.path).unwrap().into_iter().map(|s| (s.path, s.open)).collect();
    assert_eq!(shown, [("a".into(), false), ("b".into(), true), ("c".into(), false)]);
    // Bấm đúng vào nó thì vẫn mở.
    open(&r, "c").unwrap();
    assert_eq!(r.read("c/a.txt"), "1");
}

/// Mật khẩu ghi trong địa chỉ thì không hiện lên màn hình.
#[test]
fn listing_reads_only_real_submodules() {
    let (r, id) = (Repo::new(), "1".repeat(64));
    assert_eq!(list(&r.path).unwrap(), []);
    r.link("phu", "https://ten:mat-khau@example.com/x", &id[..r.git(&["hash-object", "--stdin"]).len()]);
    // Không có trong index, hoặc tên dẫn ra ngoài .git/modules.
    r.write(".gitmodules", &format!("{}\n[submodule \"ma\"]\n\tpath = ma\n\turl = x\n", r.read(".gitmodules")));
    let shown = Submodule { path: "phu".into(), url: "https://example.com/x".into(), open: false };
    assert_eq!(list(&r.path).unwrap(), [shown]);
    r.write(".gitmodules", "[submodule \"../../x\"]\n\tpath = phu\n\turl = x\n");
    assert_eq!(list(&r.path).unwrap(), []);
    // Đang xung đột thì file này hỏng, còn phần khác của app vẫn phải chạy.
    r.write(".gitmodules", "<<<<<<< HEAD\n");
    assert_eq!(list(&r.path).unwrap(), []);
    assert_eq!(open(&r, "phu"), Err("GONE\tphu".into()));
}

#[test]
fn addresses_to_another_machine_are_refused() {
    let (lib, one, _) = library();
    // Chỉ đo lúc mở, còn lúc dựng kho thì máy bận sẽ lâu.
    let quick = |r: &Repo| {
        let began = Instant::now();
        let failed = open(r, "phu").unwrap_err();
        assert!(began.elapsed() < BUSY, "{:?}", began.elapsed());
        failed
    };
    std::thread::scope(|s| {
        for url in ["//192.0.2.147/x.git", r"\\192.0.2.148\x.git", "file:////192.0.2.149/x.git"] {
            let one = &one;
            s.spawn(move || {
                let r = Repo::new();
                r.link("phu", url, one);
                assert_eq!(quick(&r), format!("FAR_PATH\t.gitmodules: submodule.phu.url = {url}"));
                assert_eq!((settings(&r), empty(&r, "phu"), status(&r)), (String::new(), true, String::new()));
            });
        }
        // Người viết .gitmodules không được chỉ tới thư mục trên máy này.
        for url in ["file://192.0.2.150/x.git", lib.path.to_str().unwrap()] {
            let one = &one;
            s.spawn(move || {
                let r = Repo::new();
                r.link("phu", url, one);
                let failed = quick(&r);
                assert!(failed.contains("transport 'file' not allowed"), "{failed}");
                assert_eq!((settings(&r), empty(&r, "phu"), status(&r)), (String::new(), true, String::new()));
            });
        }
    });
}

/// Xem commit của submodule trước khi chép nó ra đĩa, dù là lấy mới, đã đóng hay đang mở.
#[test]
fn a_commit_that_leads_away_is_not_written_down() {
    let lib = Repo::new();
    let web = serve(&[("lib", &lib)]);
    let good = lib.commit("a.txt", "1", "một");
    let bad = lib.commit(".lfsconfig", "[lfs]\n\turl = //192.0.2.157/x\n", "bẫy");
    let refused = Err("FAR_PATH\t.lfsconfig: lfs.url = //192.0.2.157/x".to_string());

    let r = Repo::new();
    r.link("phu", &format!("{web}/lib"), &bad);
    assert_eq!(open(&r, "phu"), refused);
    assert!(empty(&r, "phu") && !r.exists(".git/modules/phu"));
    assert_eq!((settings(&r), status(&r)), (String::new(), String::new()));

    r.point("phu", &good);
    open(&r, "phu").unwrap();
    r.point("phu", &bad);
    assert_eq!(open(&r, "phu"), refused);
    assert_eq!(head(&r, "phu"), good);
    r.git(&["submodule", "deinit", "-q", "-f", "phu"]);
    assert_eq!(open(&r, "phu"), refused);
    assert!(empty(&r, "phu"));
}

#[test]
fn updating_never_drops_work() {
    let (lib, one, two) = library();
    let web = serve(&[("lib", &lib)]);
    let r = Repo::new();
    r.link("phu", &format!("{web}/lib"), &one);
    open(&r, "phu").unwrap();
    r.point("phu", &two);

    r.write("phu/a.txt", "đang sửa");
    let failed = open(&r, "phu").unwrap_err();
    assert!(failed.contains("would be overwritten"), "{failed}");
    assert_eq!((r.read("phu/a.txt"), head(&r, "phu")), ("đang sửa".into(), one));

    // Submodule thường không đứng ở nhánh nào, chuyển đi thì không còn thấy những commit vừa tạo ở đó.
    let sub = r.sub("phu");
    let mine = sub.commit("a.txt", "của tôi", "của tôi");
    assert_eq!(open(&r, "phu"), Err("SUB_ORPHANS\tphu".into()));
    assert_eq!(head(&r, "phu"), mine);
    sub.git(&["branch", "giu-lai"]);
    open(&r, "phu").unwrap();
    assert_eq!((head(&r, "phu"), sub.git(&["rev-parse", "giu-lai"])), (two, mine));
}

#[test]
fn nothing_is_left_when_it_fails() {
    let (lib, one, _) = library();
    let web = serve(&[("lib", &lib)]);
    let r = Repo::new();
    r.link("phu", "http://127.0.0.1:1/x", &one);
    assert!(open(&r, "phu").is_err());
    assert!(empty(&r, "phu") && !r.exists(".git/modules/phu"));
    assert_eq!((settings(&r), status(&r)), (String::new(), String::new()));
    // Commit không còn ở đâu cả.
    r.link("phu", &format!("{web}/lib"), &one.chars().rev().collect::<String>());
    assert!(open(&r, "phu").is_err());
    assert!(empty(&r, "phu") && !r.exists(".git/modules/phu"));
    // Địa chỉ được sửa thì lần sau dùng địa chỉ mới.
    r.point("phu", &one);
    open(&r, "phu").unwrap();

    // File của người dùng nằm sẵn ở đó, và chỗ đó dẫn sang nơi khác.
    let r = Repo::new();
    r.link("phu", &format!("{web}/lib"), &one);
    r.write("phu/cua-toi.txt", "x");
    let failed = open(&r, "phu").unwrap_err();
    assert!(failed.contains("not an empty directory"), "{failed}");
    assert_eq!(r.read("phu/cua-toi.txt"), "x");
    let away = Repo::new();
    r.link("nhom/phu", &format!("{web}/lib"), &one);
    fs::remove_dir_all(r.path.join("nhom")).unwrap();
    junction(&r.path.join("nhom"), &away.path);
    assert_eq!(open(&r, "nhom/phu"), Err("LINKED\tnhom/phu".into()));
    assert!(!away.exists("phu"));
}

/// Kho của submodule đã đóng vẫn nằm trong .git/modules, nên mở lại không cần mạng.
#[test]
fn closed_submodules_open_from_what_is_here() {
    let (lib, one, two) = library();
    let web = serve(&[("lib", &lib)]);
    let r = Repo::new();
    r.link("phu", &format!("{web}/lib"), &one);
    open(&r, "phu").unwrap();
    r.git(&["config", "--file", ".git/modules/phu/config", "remote.origin.url", "http://127.0.0.1:1/x"]);
    // Người dùng xóa thư mục của nó.
    fs::remove_dir_all(r.path.join("phu")).unwrap();
    open(&r, "phu").unwrap();
    assert_eq!((r.read("phu/a.txt"), status(&r)), ("1".into(), String::new()));
    r.git(&["submodule", "deinit", "-q", "phu"]);
    r.point("phu", &two);
    open(&r, "phu").unwrap();
    assert_eq!((r.read("phu/a.txt"), status(&r)), ("2".into(), String::new()));
}

#[test]
fn submodules_in_step_follow_the_repo() {
    let (core, lib, r) = (Repo::new(), Repo::new(), Repo::new());
    let web = serve(&[("core", &core), ("lib", &lib)]);
    let deep = [core.commit("c.txt", "1", "một"), core.commit("c.txt", "2", "hai")];
    lib.link("trong", &format!("{web}/core"), &deep[0]);
    let one = lib.git(&["rev-parse", "HEAD"]);
    lib.point("trong", &deep[1]);
    let two = lib.git(&["rev-parse", "HEAD"]);
    let three = lib.commit("a.txt", "3", "ba");
    let run = Running::default();
    let go = |name: &str| follow(&r.path, &run, &|| Ok(()), &|| ops::checkout(&r.path, name, false));

    r.commit("a.txt", "gốc", "gốc");
    r.link("phu", &format!("{web}/lib"), &one);
    r.git(&["switch", "-q", "-c", "b"]);
    r.point("phu", &two);
    r.commit("a.txt", "b", "b");
    r.git(&["switch", "-q", "main"]);
    r.commit("a.txt", "main", "main");

    // Chưa mở thì vẫn để đó.
    go("b").unwrap();
    assert!(empty(&r, "phu"));
    go("main").unwrap();
    open(&r, "phu").unwrap();
    go("b").unwrap();
    assert_eq!((head(&r, "phu"), head(&r, "phu/trong"), status(&r)), (two.clone(), deep[1].clone(), String::new()));
    go("main").unwrap();
    assert_eq!((head(&r, "phu"), head(&r, "phu/trong"), status(&r)), (one.clone(), deep[0].clone(), String::new()));

    // Dừng giữa chừng vì xung đột thì kho ngoài cũng đã ghi commit mới; hủy thì quay về.
    follow(&r.path, &run, &|| Ok(()), &|| ops::merge(&r.path, "b")).unwrap_err();
    assert_eq!(head(&r, "phu"), two);
    follow(&r.path, &run, &|| Ok(()), &|| ops::resume(&r.path, ops::Step::Abort)).unwrap();
    assert_eq!((head(&r, "phu"), status(&r)), (one.clone(), String::new()));

    // Đang để khác với commit kho ngoài ghi thì là ý của người dùng.
    r.git(&["-C", "phu", "switch", "-q", "--detach", &three]);
    go("b").unwrap();
    go("main").unwrap();
    assert_eq!(head(&r, "phu"), three);
    r.git(&["-C", "phu", "switch", "-q", "--detach", &one]);

    // Lỗi của thao tác chính thì báo nguyên, và submodule không đổi.
    let failed = go("khong-co").unwrap_err();
    assert!(failed.contains("khong-co"), "{failed}");
    assert_eq!(head(&r, "phu"), one);
}

/// Chuyển nhánh xong rồi mà submodule không theo được thì phải nói ra, và nhánh vẫn đã chuyển.
#[test]
fn a_submodule_left_behind_is_reported() {
    let (lib, one, two) = library();
    let web = serve(&[("lib", &lib)]);
    let r = Repo::new();
    r.link("phu", &format!("{web}/lib"), &one);
    open(&r, "phu").unwrap();
    r.git(&["switch", "-q", "-c", "b"]);
    r.point("phu", &two);
    r.git(&["switch", "-q", "main"]);
    r.write("phu/a.txt", "đang sửa");
    let done = follow(&r.path, &Running::default(), &|| Ok(()), &|| ops::checkout(&r.path, "b", false));
    assert_eq!(done, Err("SUB_LEFT\tphu".into()));
    assert_eq!((r.git(&["branch", "--show-current"]), r.read("phu/a.txt")), ("b".into(), "đang sửa".into()));
}

fn add_to(r: &Repo, url: &str, path: &str, branch: &str) -> Result<(), String> {
    add(&r.path, url, path, branch, true, &Running::default(), &|| Ok(()))
}

#[test]
fn adding_leaves_it_ready_to_commit() {
    let (core, lib) = (Repo::new(), Repo::new());
    let web = serve(&[("core", &core), ("lib", &lib)]);
    let deep = core.commit("c.txt", "c", "một");
    lib.link("trong", &format!("{web}/core"), &deep);
    lib.commit("a.txt", "1", "một");
    lib.git(&["branch", "ban-1"]);
    lib.commit("a.txt", "2", "hai");

    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.git(&["config", "credential.https://github.com.username", "ten-toi"]);
    add_to(&r, &format!("{web}/lib"), r"nhom\phu", "").unwrap();
    assert_eq!(status(&r), "A  .gitmodules\nA  nhom/phu");
    assert_eq!((r.read("nhom/phu/a.txt"), r.read("nhom/phu/trong/c.txt")), ("2".into(), "c".into()));
    // Đứng ở nhánh, để sửa được luôn trong đó.
    assert_eq!(r.git(&["-C", "nhom/phu", "branch", "--show-current"]), "main");
    assert_eq!(r.git(&["-C", "nhom/phu", "config", "credential.https://github.com.username"]), "ten-toi");
    r.git(&["commit", "-q", "-m", "submodule"]);
    assert_eq!((status(&r), risks_of(&r)), (String::new(), vec![]));

    // Một nhánh riêng, lấy từ thư mục trên máy này, không mở những cái bên trong.
    let from = lib.path.to_str().unwrap();
    add(&r.path, from, "ban-1", "ban-1", false, &Running::default(), &|| Ok(())).unwrap();
    assert_eq!((r.read("ban-1/a.txt"), empty(&r, "ban-1/trong")), ("1".into(), true));
    assert_eq!(r.git(&["config", "--file", ".gitmodules", "submodule.ban-1.branch"]), "ban-1");
    r.git(&["commit", "-q", "-m", "submodule"]);

    // Kho cũ cùng tên còn trong .git/modules thì không dùng lại, có thể đó là một kho khác.
    remove(&r.path, "ban-1").unwrap();
    r.git(&["commit", "-q", "-m", "gỡ"]);
    core.commit("d.txt", "d", "hai");
    add_to(&r, &format!("{web}/core"), "ban-1", "").unwrap();
    assert_eq!((r.read("ban-1/d.txt"), status(&r)), ("d".into(), "M  .gitmodules\nA  ban-1".into()));
    r.git(&["commit", "-q", "-m", "submodule"]);
    r.git(&["submodule", "deinit", "-q", "ban-1"]);
    open(&r, "ban-1").unwrap();
    assert_eq!(r.read("ban-1/d.txt"), "d");
}

#[test]
fn adding_that_cannot_be_done_changes_nothing() {
    let (lib, ..) = library();
    let (trap, none) = (Repo::new(), Repo::new());
    trap.commit(".lfsconfig", "[lfs]\n\turl = //192.0.2.158/x\n", "bẫy");
    let web = serve(&[("lib", &lib), ("bay", &trap), ("trong", &none)]);
    let url = format!("{web}/lib");
    let r = Repo::new();
    r.commit("co/san.txt", "1", "một");
    r.write(".git/info/exclude", "noi\n");
    let away = Repo::new();
    junction(&r.path.join("noi"), &away.path);
    let bad = |path: &str| format!("BAD_NAME\t{path}");
    let cases = [
        (&url[..], "../x", "", bad("../x")),
        (&url, "C:/x", "", bad("C:/x")),
        (&url, "//192.0.2.159/x", "", bad("//192.0.2.159/x")),
        (&url, ".git/x", "", bad(".git/x")),
        (&url, "", "", bad("")),
        (&url, "co", "", "EXISTS\tco".into()),
        (&url, "noi/x", "", "LINKED\tnoi/x".into()),
        (&url, "x", "--upload-pack=x", bad("--upload-pack=x")),
        ("--upload-pack=x", "x", "", bad("--upload-pack=x")),
        ("https://ten:mat-khau@example.com/x", "x", "", "URL_SECRET".into()),
        (&url, "x", "khong-co", "khong-co".into()),
        (&format!("{web}/trong"), "x", "", "does not have a commit checked out".into()),
        (&format!("{web}/bay"), "x", "", "FAR_PATH\t.lfsconfig: lfs.url = //192.0.2.158/x".into()),
        ("http://127.0.0.1:1/x", "x", "", "127.0.0.1".into()),
    ];
    for (url, path, branch, expected) in cases {
        let failed = add_to(&r, url, path, branch).unwrap_err();
        assert!(failed.contains(&expected), "{url} {path}: {failed}");
        assert_eq!((settings(&r), status(&r)), (String::new(), String::new()), "{url} {path}");
        assert!(!r.exists("x") && !r.exists(".git/modules/x") && !r.exists(".gitmodules"), "{url} {path}");
    }
    assert!(!away.exists("x"));
}

#[test]
fn changing_the_address() {
    let (lib, one, two) = library();
    let web = serve(&[("lib", &lib), ("khac", &lib)]);
    let r = Repo::new();
    r.link("phu", &format!("{web}/lib"), &one);
    let to = format!("{web}/khac");
    let url = || r.git(&["config", "--file", ".gitmodules", "submodule.phu.url"]);
    // Chưa mở thì chỉ .gitmodules đổi.
    set_url(&r.path, "phu", &to).unwrap();
    assert_eq!((url(), settings(&r)), (to.clone(), String::new()));
    open(&r, "phu").unwrap();
    set_url(&r.path, "phu", &format!("{web}/lib")).unwrap();
    assert_eq!(url(), format!("{web}/lib"));
    assert_eq!(r.git(&["-C", "phu", "remote", "get-url", "origin"]), url());
    r.git(&["add", ".gitmodules"]);
    r.point("phu", &two);
    open(&r, "phu").unwrap();
    assert_eq!(r.read("phu/a.txt"), "2");

    for (path, to, expected) in [
        ("khac", "x", "GONE\tkhac"),
        ("phu", "--x", "BAD_NAME\t--x"),
        ("phu", "https://ten:mat-khau@example.com/x", "URL_SECRET"),
    ] {
        assert_eq!(set_url(&r.path, path, to), Err(expected.into()));
    }
    assert_eq!(status(&r), "");
}

#[test]
fn removing_keeps_work() {
    let (lib, one, _) = library();
    let web = serve(&[("lib", &lib)]);
    let r = Repo::new();
    r.commit("b.txt", "1", "một");
    r.link("phu", &format!("{web}/lib"), &one);
    let before = r.git(&["rev-parse", "HEAD"]);
    open(&r, "phu").unwrap();

    let sub = r.sub("phu");
    let refused = || assert!(remove(&r.path, "phu").is_err() && r.exists("phu/a.txt") && !status(&r).contains("D "));
    r.write("phu/moi.txt", "x");
    refused();
    fs::remove_file(r.path.join("phu/moi.txt")).unwrap();
    // Kho ngoài chưa ghi lại commit này.
    let mine = sub.commit("a.txt", "của tôi", "của tôi");
    refused();
    r.point("phu", &mine);
    // .gitmodules đang sửa dở thì Git không đổi nó.
    r.write(".gitmodules", &format!("{}# x\n", r.read(".gitmodules")));
    refused();
    r.git(&["restore", ".gitmodules"]);

    remove(&r.path, "phu").unwrap();
    assert_eq!((status(&r), r.exists("phu"), settings(&r)), ("M  .gitmodules\nD  phu".into(), false, String::new()));
    r.git(&["commit", "-q", "-m", "gỡ"]);
    // Commit đã làm trong đó vẫn còn: quay lại thì mở được.
    r.git(&["reset", "-q", "--hard", "HEAD~1"]);
    open(&r, "phu").unwrap();
    assert_eq!(r.read("phu/a.txt"), "của tôi");
    // Chưa mở thì cũng gỡ được.
    r.git(&["submodule", "deinit", "-q", "phu"]);
    r.git(&["reset", "-q", "--hard", &before]);
    remove(&r.path, "phu").unwrap();
    assert_eq!((status(&r), r.exists("phu")), ("M  .gitmodules\nD  phu".into(), false));
    assert_eq!(remove(&r.path, "phu"), Err("GONE\tphu".into()));
}

/// Thêm nhầm thì gỡ được ngay, chưa cần commit, và kho trở lại như chưa thêm. Đã làm gì trong đó thì vẫn giữ.
#[test]
fn one_just_added_can_be_taken_back() {
    let (lib, one, _) = library();
    let web = serve(&[("lib", &lib)]);
    // Kho chưa có commit nào, kho chưa có submodule nào, kho đã có một cái khác, kho vừa thêm một cái khác.
    for had in 0..4 {
        let r = Repo::new();
        if had > 0 {
            r.commit("b.txt", "1", "một");
        }
        if had == 2 {
            r.link("cu", &format!("{web}/lib"), &one);
        }
        if had == 3 {
            add_to(&r, &format!("{web}/lib"), "kia", "").unwrap();
        }
        let before = (status(&r), settings(&r), r.exists(".gitmodules"));
        add_to(&r, &format!("{web}/lib"), "phu", "").unwrap();
        let refused = || {
            remove(&r.path, "phu").unwrap_err();
            assert_eq!((r.exists("phu/a.txt"), r.git(&["ls-files", "phu"])), (true, "phu".into()));
        };
        r.write("phu/moi.txt", "x");
        refused();
        fs::remove_file(r.path.join("phu/moi.txt")).unwrap();
        r.write(".gitmodules", &format!("{}# x\n", r.read(".gitmodules")));
        refused();
        r.git(&["restore", ".gitmodules"]);
        let sub = r.sub("phu");
        sub.commit("a.txt", "của tôi", "của tôi");
        refused();
        sub.git(&["reset", "-q", "--hard", "HEAD~1"]);

        remove(&r.path, "phu").unwrap();
        assert_eq!((status(&r), settings(&r), r.exists(".gitmodules")), before, "{had}");
        assert!(!r.exists("phu"));
    }
}
