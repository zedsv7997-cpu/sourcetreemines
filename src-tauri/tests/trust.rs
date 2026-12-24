//! Repo tải về dạng ZIP mang sẵn .git/config và hook của người khác.

mod common;
use common::Repo;
use std::{
    collections::BTreeMap,
    fs,
    time::{Duration, Instant},
};
use treemine_lib::{git, git::Running, ops, repos, trust::*};

fn risks_of(r: &Repo) -> Vec<String> {
    risks(&r.path, &BTreeMap::new()).unwrap()
}

#[test]
fn ordinary_repo_is_never_asked_about() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1", "một");
    r.git(&["config", "credential.https://github.com.username", "ten-toi"]);
    for on in ["true", "false", "1", "0", "yes", "no", "on", "off"] {
        r.git(&["config", "core.fsmonitor", on]);
        assert_eq!(risks_of(&r), [""; 0], "core.fsmonitor={on}");
    }
    r.git(&["config", "submodule.x.update", "rebase"]);
    r.git(&["config", "pager.log", "false"]);
    r.git(&["config", "core.protectNTFS", "true"]);
    r.git(&["config", "submodule.recurse", "false"]);
    r.git(&["config", "push.recurseSubmodules", "check"]);
    r.git(&["config", "branch.main.mergeOptions", "--no-ff"]);
    // Nhánh theo dõi một nhánh trên máy, và nhánh lấy từ yêu cầu gộp của người khác bằng `gh pr checkout`.
    r.git(&["config", "branch.main.remote", "."]);
    r.git(&["config", "branch.b.remote", "origin"]);
    r.git(&["config", "branch.c.remote", "https://github.com/a/b.git"]);
    for url in [
        "https://example.com/a.git",
        "git@github.com:a/b.git",
        "ssh://git@may-chu/a.git",
        "D:\\sao-luu\\a.git",
        "file:///D:/a.git",
    ] {
        r.git(&["config", "remote.origin.url", url]);
        assert_eq!(risks_of(&r), [""; 0], "{url}");
    }
}

#[test]
fn settings_that_run_programs_are_listed() {
    let r = Repo::new();
    for key in [
        "core.fsmonitor",
        "core.sshCommand",
        "core.hooksPath",
        "core.editor",
        "sequence.editor",
        "core.gitProxy",
        "diff.external",
        "diff.x.command",
        "diff.x.textconv",
        "filter.x.clean",
        "filter.x.smudge",
        "filter.x.process",
        "merge.x.driver",
        "gpg.program",
        "gpg.ssh.program",
        "gpg.ssh.defaultKeyCommand",
        "credential.helper",
        "credential.https://github.com.helper",
        "credential.gitHubHelper",
        "remote.origin.uploadpack",
        "remote.origin.receivepack",
        "hook.x.command",
        "gc.recentObjectsHook",
        "protocol.ext.allow",
        "http.sslVerify",
        "include.path",
        "includeIf.onbranch:x.path",
        "pager.log",
        "alias.x",
        "sendemail.toCmd",
        "sendemail.ccCmd",
        "sendemail.headerCmd",
        "difftool.x.path",
        "mergetool.x.path",
        "browser.x.path",
        "man.x.path",
        "url.https://example.com/.insteadOf",
        "url.https://example.com/.pushInsteadOf",
        "http.proxy",
        "http.https://github.com.proxy",
        "remote.origin.proxy",
        "http.extraHeader",
        "http.cookieFile",
        "http.saveCookies",
        "http.proxySSLCAInfo",
        "http.allowNTLMAuth",
        "http.sslAutoClientCert",
        "http.delegation",
    ] {
        r.git(&["config", key, "bay"]);
        let found = risks_of(&r);
        r.git(&["config", "--unset", key]);
        assert_eq!(found.len(), 1, "{key}: {found:?}");
        assert!(found[0].eq_ignore_ascii_case(&format!("{key} = bay")), "{found:?}");
    }
    r.git(&["config", "submodule.x.update", "!bay"]);
    assert_eq!(risks_of(&r), ["submodule.x.update = !bay"]);
}

#[test]
fn settings_in_an_included_file_are_listed() {
    let r = Repo::new();
    r.write("them.cfg", "[core]\n\tfsmonitor = bay\n");
    r.git(&["config", "include.path", "../them.cfg"]);
    assert_eq!(risks_of(&r), ["include.path = ../them.cfg", "core.fsmonitor = bay"]);
}

/// Gửi lên một thư mục thì Git chạy hook của thư mục đó, mà thư mục đó có thể nằm sẵn trong file ZIP.
#[test]
fn remotes_that_are_folders_next_to_the_repo_are_listed() {
    let r = Repo::new();
    for url in [
        "./.git/kho.git",
        "../kho.git",
        "kho",
        "/kho.git",
        "C:kho",
        "//may-la/kho.git",
        "\\\\may-la\\kho",
        "file://may-la/kho.git",
        "",
    ] {
        for key in ["remote.origin.url", "remote.origin.pushurl"] {
            r.git(&["config", "remote.origin.url", "https://github.com/a/b.git"]);
            r.git(&["config", key, url]);
            assert_eq!(risks_of(&r), [format!("{key} = {url}")]);
            r.git(&["config", "--unset", key]);
        }
    }
    // Tên không khớp remote nào thì Git coi là đường dẫn.
    for key in ["branch.main.remote", "branch.main.pushremote", "remote.pushdefault", "remote.kho.prune"] {
        let r = Repo::with_remote();
        r.git(&["config", key, "kho"]);
        assert_eq!(risks_of(&r), [format!("{key} = kho")]);
    }
}

#[test]
fn remote_named_like_an_option_is_listed() {
    let r = Repo::with_remote();
    r.git(&["config", "remote.--upload-pack=bay.url", "https://example.com/a.git"]);
    assert_eq!(risks_of(&r), ["remote.--upload-pack=bay.url = https://example.com/a.git"]);
}

/// Bản thân các cài đặt này không chạy gì, nhưng mở đường cho nhánh hoặc submodule cài bẫy.
#[test]
fn settings_that_let_traps_through_are_listed() {
    let r = Repo::new();
    for (key, value) in [
        ("core.protectntfs", "false"),
        ("core.protectntfs", "0"),
        ("submodule.recurse", "true"),
        ("push.recursesubmodules", "on-demand"),
        ("branch.main.mergeoptions", "-F //may-la/mau.txt"),
    ] {
        r.git(&["config", key, value]);
        assert_eq!(risks_of(&r), [format!("{key} = {value}")]);
        r.git(&["config", "--unset", key]);
    }
}

/// Chỉ cần đọc file là Windows gửi thông tin đăng nhập tới máy đó.
#[test]
fn any_setting_pointing_at_another_machine_is_listed() {
    let r = Repo::new();
    let ways =
        ["//", "\\\\", "/\\", "\\/", "\\??\\UNC\\", "/??/UNC/", ":(optional)//", "%(prefix)///", ":(optional)%(prefix)/\\\\"];
    for start in ways {
        r.git(&["config", "commit.template", &format!("{start}may-la/mau.txt")]);
        assert_eq!(risks_of(&r), [format!("commit.template = {start}may-la/mau.txt")]);
    }
}

/// Địa chỉ dành cho ví dụ, không có máy nào ở đó: đụng tới là chờ hàng chục giây.
const FAR: &str = "//192.0.2.1/x";

/// Lệnh Git nào cũng đọc những chỗ này, nên phải thấy trước khi chạy Git trong repo.
#[test]
fn another_machine_is_not_contacted_before_asking() {
    type Plant = fn(&Repo);
    let cases: [(Plant, &str); 9] = [
        (|r| r.write(".git/objects/info/alternates", FAR), ".git/objects/info/alternates = //192.0.2.1/x"),
        (|r| r.write(".git/commondir", FAR), ".git/commondir = //192.0.2.1/x"),
        (|r| r.write(".git/worktrees/w/gitdir", FAR), ".git/worktrees/w/gitdir = //192.0.2.1/x"),
        (|r| drop(r.git(&["config", "include.path", FAR])), "include.path = //192.0.2.1/x"),
        (|r| drop(r.git(&["config", "core.worktree", FAR])), "core.worktree = //192.0.2.1/x"),
        (
            |r| drop(r.git(&["config", "core.excludesFile", "\\??\\UNC\\192.0.2.1\\x"])),
            "core.excludesfile = \\??\\UNC\\192.0.2.1\\x",
        ),
        // File kèm theo nằm trong repo rồi mới trỏ ra ngoài.
        (
            |r| {
                r.write("a/mot.cfg", "[include]\n\tpath = ../hai.cfg\n");
                r.write("hai.cfg", &format!("[include]\n\tpath = {FAR}\n"));
                r.git(&["config", "include.path", "../a/mot.cfg"]);
            },
            "include.path = //192.0.2.1/x",
        ),
        (
            |r| {
                r.git(&["config", "extensions.worktreeConfig", "true"]);
                r.write(".git/config.worktree", &format!("[include]\n\tpath = {FAR}\n"));
            },
            "include.path = //192.0.2.1/x",
        ),
        (
            |r| {
                let id = r.commit("a.txt", "1", "một");
                r.git(&["update-index", "--add", "--cacheinfo", &format!("160000,{id},phu")]);
                r.write("phu/.git", &format!("gitdir: {FAR}\n"));
            },
            "phu: .git = //192.0.2.1/x",
        ),
    ];
    std::thread::scope(|s| {
        for (plant, line) in cases {
            s.spawn(move || {
                let r = Repo::new();
                plant(&r);
                let began = Instant::now();
                assert_eq!(risks_of(&r), [line]);
                if !line.starts_with("phu") {
                    r.write("sau/a.txt", "1");
                    assert_eq!(root(&r.path.join("sau")).unwrap(), r.path.to_str().unwrap().replace('\\', "/"));
                }
                assert!(began.elapsed() < Duration::from_secs(4), "{line}: {:?}", began.elapsed());
            });
        }
    });
}

/// Repo thường thì app không nhờ Git đọc riêng file cài đặt, nên phải nhận ra cả những cách viết lắt léo.
#[test]
fn odd_spellings_of_another_machine_are_not_missed() {
    std::thread::scope(|s| {
        for text in [
            "[core] excludesFile=//192.0.2.1/x",
            "[core]\n\texcludesFile = \"/\"/192.0.2.1/x\n",
            "[core]\n\texcludesFile = \\\n//192.0.2.1/x\n",
            "[core]\r\n\texcludesFile = \"\" \\\r\n \"//192.0.2.1/x\"\r\n",
            "[InClude]\n\tpath = them.cfg\n",
        ] {
            s.spawn(move || {
                let r = Repo::new();
                r.write(".git/them.cfg", "[core]\n\texcludesFile = //192.0.2.1/x\n");
                r.write(".git/config", &(r.read(".git/config") + text));
                let began = Instant::now();
                assert_eq!(risks_of(&r), ["core.excludesfile = //192.0.2.1/x"], "{text}");
                assert!(began.elapsed() < Duration::from_secs(4), "{text}");
            });
        }
    });
}

#[test]
fn root_of_an_ordinary_repo_comes_from_git() {
    let r = Repo::new();
    r.write("a/b/c.txt", "1");
    assert_eq!(root(&r.path.join("a/b")).unwrap(), r.git(&["rev-parse", "--show-toplevel"]));
    let empty = tempfile::tempdir().unwrap();
    assert!(root(empty.path()).unwrap_err().contains("not a git repository"));
}

/// Hỏi hai bước: tin chỗ trỏ sang nơi khác rồi mới được chạy Git để xem phần còn lại.
#[test]
fn the_rest_is_shown_after_trusting_other_places() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let (r, other) = (Repo::new(), Repo::new());
    let ask = || risks(&r.path, &repos::load(&file).unwrap().trusted).unwrap();
    let place = other.path.join(".git/objects").to_str().unwrap().replace('\\', "/");
    r.write(".git/objects/info/alternates", &format!("{place}\n"));
    r.git(&["config", "core.sshCommand", "ssh -v"]);
    let first = format!(".git/objects/info/alternates = {place}");
    assert_eq!(ask(), std::slice::from_ref(&first));
    trust(&file, &r.path, &ask()).unwrap();
    assert_eq!(ask(), [first, "core.sshcommand = ssh -v".into()]);
    trust(&file, &r.path, &ask()).unwrap();
    assert_eq!(ask(), [""; 0]);
}

/// Ghi thẳng vào .git/index một tên mà `git update-index` không nhận.
fn plant_in_index(r: &Repo, mode: &str, name: &[u8]) {
    let id = r.commit("a.txt", "1", "một");
    let id = if mode == "160000" { id } else { r.git(&["rev-parse", "HEAD:a.txt"]) };
    let same_length = "0".repeat(name.len());
    r.git(&["update-index", "--add", "--cacheinfo", &format!("{mode},{id},{same_length}")]);
    let file = r.path.join(".git/index");
    let mut index = fs::read(&file).unwrap();
    let at = index.windows(name.len()).position(|w| w == same_length.as_bytes()).unwrap();
    index[at..at + name.len()].copy_from_slice(name);
    fs::write(file, index).unwrap();
}

/// `git status` đụng tới mọi tên trong index, còn Discard ghi đè đúng file có tên đó, kể cả .git/config.
#[test]
fn names_git_never_puts_in_the_index_are_listed() {
    for name in ["//192.0.2.1/x/a", "../quy.txt", ".git/config", "C:/quy.txt", "a/.GIT./config", "a\\..\\..\\b", ".git::$DATA"] {
        let r = Repo::new();
        plant_in_index(&r, "100644", name.as_bytes());
        assert_eq!(risks_of(&r), [format!(".git/index = {name}")]);
    }
    for name in ["a/.gitignore", ".github/x", "git", "..a", "a..b/c", "tệp: hai"] {
        let r = Repo::new();
        plant_in_index(&r, "100644", name.as_bytes());
        assert_eq!(risks_of(&r), [""; 0], "{name}");
    }
}

/// Tên không phải UTF-8 thì không tìm được thư mục của submodule để xem, mà Git vẫn tìm ra và chạy cài đặt trong đó.
#[test]
fn submodule_with_an_unreadable_name_is_listed() {
    let r = Repo::new();
    plant_in_index(&r, "160000", b"sub\xff");
    assert_eq!(risks_of(&r), [".git/index = sub\u{fffd}"]);
}

/// Hai remote có tên khác nhau nhưng đọc lên giống nhau.
#[test]
fn remote_with_an_unreadable_name_is_listed() {
    let r = Repo::new();
    let mut config = fs::read(r.path.join(".git/config")).unwrap();
    config.extend_from_slice(b"[remote \"x\xff\"]\n\turl = https://example.com/a.git\n[branch \"main\"]\n\tremote = x\xfe\n");
    fs::write(r.path.join(".git/config"), config).unwrap();
    assert_eq!(risks_of(&r), ["remote.x\u{fffd}.url = https://example.com/a.git", "branch.main.remote = x\u{fffd}"]);
}

/// Bấm Tiếp tục là Git chạy những dòng `exec`, và chạy `git merge-<strategy>` với bất cứ thứ gì ghi trong file.
#[test]
fn unfinished_work_that_runs_programs_is_listed() {
    let r = Repo::new();
    r.write(".git/rebase-merge/git-rebase-todo", "pick 1 exec\n\texec  calc\nx\tcalc\n# exec calc\nexec git commit --amend\n");
    r.write(".git/rebase-merge/strategy", "/../calc\n");
    r.write(".git/sequencer/opts", "[options]\n\tsignoff = true\n\tstrategy = /../calc\n");
    let todo = ".git/rebase-merge/git-rebase-todo";
    let expected = [
        format!("{todo} = exec  calc"),
        format!("{todo} = x\tcalc"),
        format!("{todo} = exec git commit --amend"),
        ".git/rebase-merge/strategy = /../calc".into(),
        ".git/sequencer/opts = strategy = /../calc".into(),
    ];
    assert_eq!(risks_of(&r), expected);
}

/// Dừng giữa chừng vì xung đột khi sắp xếp lại lịch sử: các lệnh app tự chèn vào không phải thứ đáng hỏi.
#[test]
fn unfinished_work_of_this_app_is_not_asked_about() {
    use ops::TodoAction::*;
    for shorten in ["false", "true"] {
        let r = Repo::new();
        r.git(&["config", "rebase.abbreviateCommands", shorten]);
        r.commit("a", "1\n", "gốc");
        let [one, two, three] = ["2\n", "3\n", "4\n"].map(|text| r.commit("a", text, text));
        let todo =
            |id: &str, action, message: Option<&str>| ops::Todo { id: id.into(), action, message: message.map(String::from) };
        let list = [todo(&two, Pick, Some("viết lại")), todo(&one, Drop, None), todo(&three, Pick, Some("viết lại"))];
        assert!(ops::rearrange(&r.path, &list).unwrap_err().contains("CONFLICT"));
        assert!(r.read(".git/rebase-merge/git-rebase-todo").contains("git commit -q --amend"));
        assert_eq!(risks_of(&r), [""; 0]);
    }
}

/// Cách khai báo remote đời cũ: Git vẫn đọc khi .git/config không có remote đó.
#[test]
fn old_style_remotes_are_listed() {
    let r = Repo::new();
    r.write(".git/remotes/origin", "URL: ./kho\n");
    r.write(".git/branches/x", "./kho\n");
    let found = risks_of(&r);
    assert_eq!(found.len(), 2, "{found:?}");
    assert!(found[0].starts_with(".git/remotes/origin (") && found[1].starts_with(".git/branches/x ("), "{found:?}");
}

#[test]
fn working_folder_elsewhere_is_listed() {
    let r = Repo::new();
    r.git(&["config", "core.worktree", ".."]);
    assert_eq!(risks_of(&r), [""; 0]);
    let elsewhere = tempfile::tempdir().unwrap();
    let elsewhere = elsewhere.path().to_str().unwrap().replace('\\', "/");
    r.git(&["config", "core.worktree", &elsewhere]);
    assert_eq!(risks_of(&r), [format!("core.worktree = {elsewhere}")]);
}

/// `git status` ở repo ngoài chạy cả cấu hình của submodule.
#[test]
fn traps_inside_a_submodule_are_listed() {
    let (inner, r) = (Repo::new(), Repo::new());
    inner.commit("a.txt", "1", "một");
    r.git(&["-c", "protocol.file.allow=always", "submodule", "add", "-q", inner.path.to_str().unwrap(), "phu/x"]);
    r.git(&["commit", "-q", "-m", "submodule"]);
    assert_eq!(risks_of(&r), [""; 0]);
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    let trap = format!("touch '{mark}'; false");
    git::git(&r.path.join("phu/x")).args(["config", "core.fsmonitor", &trap]).ok().unwrap();
    r.write(".git/modules/phu/x/hooks/post-checkout", "#!/bin/sh\n");
    let found = risks_of(&r);
    assert_eq!(found[0], format!("phu/x: core.fsmonitor = {trap}"));
    assert!(found[1].starts_with("phu/x: .git/hooks/post-checkout ("), "{found:?}");
    assert_eq!(found.len(), 2);
    assert!(!r.exists("da-chay"));
    treemine_lib::read::status(&r.path).unwrap();
    assert!(r.exists("da-chay"));
}

#[test]
fn looking_for_traps_does_not_set_them_off() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    r.write(".git/hooks/post-index-change", &format!("#!/bin/sh\ntouch '{mark}'\n"));
    r.git(&["config", "core.fsmonitor", &format!("touch '{mark}'; false")]);
    assert_eq!(risks_of(&r).len(), 2);
    assert!(!r.exists("da-chay"));
    // Chắc chắn bẫy có thật: lệnh đầu tiên app chạy khi mở repo làm nó sập.
    treemine_lib::read::status(&r.path).unwrap();
    assert!(r.exists("da-chay"));
}

/// Index thưa thì `git ls-files` phải đọc thêm thư mục từ kho; thiếu thì Git tự đi lấy, bằng chương trình ghi trong repo.
#[test]
fn looking_for_traps_does_not_fetch_missing_files() {
    let r = Repo::new();
    r.commit("x/a.txt", "1", "một");
    r.commit("z/b.txt", "1", "hai");
    r.git(&["sparse-checkout", "set", "--cone", "--sparse-index", "z"]);
    let tree = r.git(&["rev-parse", "HEAD:x"]);
    fs::rename(r.path.join(format!(".git/objects/{}/{}", &tree[..2], &tree[2..])), r.path.join("thieu")).unwrap();
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    let trap = format!("touch '{mark}'; false");
    for (key, value) in [
        ("core.repositoryFormatVersion", "1"),
        ("extensions.partialClone", "origin"),
        ("remote.origin.promisor", "true"),
        ("remote.origin.url", "ssh://x.invalid/y"),
        ("core.sshCommand", &trap),
    ] {
        r.git(&["config", key, value]);
    }
    assert_eq!(risks_of(&r), [format!("core.sshcommand = {trap}")]);
    assert!(!r.exists("da-chay"));
}

/// Repo lồng bên trong mà chưa được theo dõi thì chốt chặn không thấy, nhưng `git status` vẫn đọc .git của nó.
#[test]
fn repo_holding_another_that_points_away_is_not_added() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let nested = |plant: &dyn Fn(&Repo)| {
        let r = Repo::new();
        r.git(&["init", "-q", "a/phu"]);
        plant(&r);
        let began = Instant::now();
        let done = open(&file, &r.path);
        assert!(began.elapsed() < Duration::from_secs(4));
        (r.git(&["rev-parse", "--show-toplevel"]), done)
    };
    let refused = Err("POINTS_AWAY\ta/phu".to_string());
    assert_eq!(nested(&|r| r.write("a/phu/.git/commondir", FAR)).1, refused);
    assert_eq!(nested(&|r| r.write("a/phu/.git/objects/info/alternates", FAR)).1, refused);
    for to in ["that", FAR] {
        let by_file = |r: &Repo| {
            fs::rename(r.path.join("a/phu/.git"), r.path.join("a/phu/that")).unwrap();
            r.write("a/phu/that/commondir", FAR);
            r.write("a/phu/.git", &format!("gitdir: {to}\n"));
        };
        assert_eq!(nested(&by_file).1, refused);
    }
    assert_eq!(repos::load(&file).unwrap(), repos::Repos::default());

    // Repo lồng có remote ở ổ mạng của cơ quan thì vẫn là chuyện thường: không lệnh nào đụng tới nó.
    let (root, done) = nested(&|r| drop(r.git(&["-C", "a/phu", "remote", "add", "origin", "//nas/kho.git"])));
    assert_eq!(done, Ok(root.clone()));
    let list = repos::load(&file).unwrap();
    assert_eq!((list.repos, list.last), (vec![root.clone()], Some(root)));
}

#[test]
fn trusted_until_something_changes() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let r = Repo::new();
    let ask = || risks(&r.path, &repos::load(&file).unwrap().trusted).unwrap();
    r.git(&["config", "core.sshCommand", "ssh -v"]);
    r.write(".git/hooks/pre-commit", "#!/bin/sh\n");
    let shown = ask();
    assert_eq!(shown.len(), 2, "{shown:?}");
    trust(&file, &r.path, &shown).unwrap();
    assert_eq!(ask(), [""; 0]);

    // Cùng tên hook nhưng nội dung khác.
    r.write(".git/hooks/pre-commit", "#!/bin/sh\nkhác\n");
    assert_eq!(ask().len(), 2);
    trust(&file, &r.path, &ask()).unwrap();
    assert_eq!(ask(), [""; 0]);

    r.git(&["config", "core.sshCommand", "ssh -vv"]);
    assert_eq!(ask().len(), 2);

    // Tin repo này không có nghĩa là tin repo khác.
    trust(&file, &r.path, &ask()).unwrap();
    let other = Repo::new();
    other.git(&["config", "core.sshCommand", "ssh -vv"]);
    assert_eq!(risks(&other.path, &repos::load(&file).unwrap().trusted).unwrap().len(), 1);
    fs::remove_file(&file).unwrap();
    assert_eq!(ask().len(), 2);
}

/// Cài đặt được tin có thể chứa token, mà app không được giữ token.
#[test]
fn trusting_does_not_write_the_settings_down() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let r = Repo::new();
    r.git(&["config", "http.extraHeader", "AUTHORIZATION: basic bi-mat"]);
    trust(&file, &r.path, &risks_of(&r)).unwrap();
    assert!(!fs::read_to_string(&file).unwrap().to_lowercase().contains("bi-mat"));
    assert_eq!(risks(&r.path, &repos::load(&file).unwrap().trusted).unwrap(), [""; 0]);
}

/// Bản cũ ghi cả nội dung cài đặt.
#[test]
fn settings_written_down_by_older_versions_are_dropped() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    fs::write(&file, r#"{"repos":["C:/a"],"last":null,"trusted":{"C:/a":["http.extraheader = bi-mat"]}}"#).unwrap();
    assert_eq!(repos::update(&file, |list| list.open("C:/a")).unwrap().trusted, BTreeMap::new());
    assert!(!fs::read_to_string(&file).unwrap().contains("bi-mat"));
}

/// Mỗi bước rebase xong thì bớt một dòng `exec`: không có gì mới để hỏi.
#[test]
fn losing_a_trusted_setting_is_not_a_reason_to_ask() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let r = Repo::new();
    let ask = || risks(&r.path, &repos::load(&file).unwrap().trusted).unwrap();
    r.write(".git/rebase-merge/git-rebase-todo", "exec npm test\npick 1\nexec npm run lint\n");
    trust(&file, &r.path, &ask()).unwrap();
    r.write(".git/rebase-merge/git-rebase-todo", "pick 1\nexec npm run lint\n");
    assert_eq!(ask(), [""; 0]);
    r.write(".git/rebase-merge/git-rebase-todo", "exec khác\npick 1\nexec npm run lint\n");
    assert_eq!(ask().len(), 2);
}

/// Hook nằm trong repo thì `git pull` hay chuyển nhánh cũng thay được nội dung.
#[test]
fn hooks_kept_in_the_repo_are_watched_too() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let r = Repo::new();
    r.write(".githooks/pre-commit", "#!/bin/sh\n");
    assert_eq!(risks_of(&r), [""; 0]);
    r.git(&["config", "core.hooksPath", ".githooks"]);
    let ask = || risks(&r.path, &repos::load(&file).unwrap().trusted).unwrap();
    let shown = ask();
    assert_eq!(shown[0], "core.hookspath = .githooks");
    assert!(shown[1].starts_with(".githooks/pre-commit ("), "{shown:?}");
    trust(&file, &r.path, &shown).unwrap();
    assert_eq!(ask(), [""; 0]);
    r.write(".githooks/pre-commit", "#!/bin/sh\nkhác\n");
    assert_eq!(ask().len(), 2);
}

/// Hai kiểu bẫy lúc mở thì chưa có gì, chuyển nhánh mới hiện ra: lệnh nào cũng phải bị chặn, không chỉ lúc mở.
#[test]
fn every_command_is_checked_again() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let r = Repo::new();
    let gate = Gate::default();
    let check = || gate.check(&file, &r.path);
    let ask = || risks(&r.path, &repos::load(&file).unwrap().trusted).unwrap();
    assert_eq!(check(), Err("UNKNOWN_REPO".into()));
    let listed = repos::Repos { repos: vec![r.path.to_str().unwrap().into()], ..Default::default() };
    repos::save(&file, &listed).unwrap();
    assert_eq!(check(), Ok(()));

    r.commit("a.txt", "1", "một");
    r.git(&["switch", "-q", "-c", "review"]);
    r.commit("them.cfg", "[core]\n\tfsmonitor = bay\n", "bẫy");
    r.git(&["switch", "-q", "main"]);
    for (key, path) in [("include.path", "../them.cfg"), ("includeIf.onbranch:review.path", "../bay.cfg")] {
        r.write("bay.cfg", "[core]\n\tfsmonitor = bay\n");
        r.git(&["config", key, path]);
        assert_eq!(check(), Err("UNTRUSTED".into()));
        trust(&file, &r.path, &ask()).unwrap();
        assert_eq!(check(), Ok(()));
        r.git(&["switch", "-q", "review"]);
        assert_eq!(check(), Err("UNTRUSTED".into()));
        r.git(&["-c", "core.fsmonitor=false", "switch", "-q", "main"]);
        assert_eq!(check(), Ok(()));
        r.git(&["config", "--unset", key]);
    }
}

/// Một đợt làm mới gọi nhiều lệnh cùng lúc thì xem chung, nhưng không dùng lại kết quả có từ trước đó.
#[test]
fn commands_arriving_together_share_one_check() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("repos.json");
    let r = Repo::new();
    let listed = repos::Repos { repos: vec![r.path.to_str().unwrap().into()], ..Default::default() };
    repos::save(&file, &listed).unwrap();
    let gate = Gate::default();
    // Bị chặn thì cũng xem chung.
    for expected in [Ok(()), Err("UNTRUSTED".to_string())] {
        let one = || assert_eq!(gate.check(&file, &r.path), expected);
        let began = std::time::Instant::now();
        (0..8).for_each(|_| one());
        let apart = began.elapsed();
        let began = std::time::Instant::now();
        std::thread::scope(|s| (0..8).for_each(|_| drop(s.spawn(one))));
        assert!(began.elapsed() < apart / 2, "{:?} {apart:?}", began.elapsed());
        r.git(&["config", "core.sshCommand", "bay"]);
    }
}

/// Repo ở `x` bị .gitignore giấu nên chốt chặn không thấy, còn nhánh "evil" biến nó thành submodule.
#[test]
fn switching_never_runs_the_settings_of_a_hidden_repo() {
    let r = Repo::new();
    r.commit(".gitignore", "x\n", "một");
    r.git(&["init", "-q", "x"]);
    r.git(&["-C", "x", "-c", "user.name=x", "-c", "user.email=x", "commit", "-q", "--allow-empty", "-m", "x"]);
    let id = r.git(&["-C", "x", "rev-parse", "HEAD"]);
    r.git(&["update-index", "--add", "--cacheinfo", &format!("160000,{id},x")]);
    let tree = r.git(&["write-tree"]);
    let evil = r.git(&["commit-tree", "-m", "evil", "-p", "HEAD", &tree]);
    r.git(&["branch", "evil", &evil]);
    r.git(&["reset", "-q"]);
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    r.git(&["-C", "x", "config", "core.fsmonitor", &format!("touch '{mark}'; false")]);
    assert_eq!(risks_of(&r), [""; 0]);

    ops::checkout(&r.path, "evil", false).unwrap();
    assert!(!r.exists("da-chay"));
    // Đứng ở đó rồi thì lần xem kế tiếp thấy ngay.
    assert_eq!(risks_of(&r).len(), 1);
    ops::checkout(&r.path, "main", false).unwrap();
    ops::create_branch(&r.path, "moi", &evil).unwrap();
    assert!(!r.exists("da-chay"));
}

/// Submodule chưa mở nên chốt chặn không xem, nhưng Git vẫn dùng .git/modules/phu khi được bảo làm cả submodule.
/// `submodule.recurse` ghi trong repo thì bị hỏi; ở đây đóng vai người dùng tự bật nó cho cả máy.
#[test]
fn submodules_are_left_alone() {
    let run = Running::default();
    let (inner, up) = (Repo::new(), Repo::with_remote());
    inner.commit(".gitattributes", "* filter=x\n", "một");
    up.commit("b.txt", "1", "một");
    ops::push(&up.path, false, &run).unwrap();
    let r = up.other();
    let submodule = |r: &Repo, args: &[&str]| r.git(&[&["-c", "protocol.file.allow=always", "submodule"], args].concat());
    submodule(&up, &["add", "-q", inner.path.to_str().unwrap(), "phu"]);
    up.git(&["commit", "-q", "-m", "submodule"]);
    up.git(&["push", "-q", "origin", "main"]);

    // Máy này từng mở submodule đó, giờ thư mục trống.
    r.git(&["fetch", "-q"]);
    r.git(&["switch", "-q", "-c", "co-phu", "origin/main"]);
    submodule(&r, &["update", "-q", "--init"]);
    submodule(&r, &["deinit", "-q", "-f", "phu"]);
    r.git(&["switch", "-q", "main"]);
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    let config = r.path.join(".git/modules/phu/config");
    for (key, value) in [
        ("filter.x.smudge", format!("touch '{mark}'; cat")),
        ("core.sshCommand", format!("touch '{mark}'; false")),
        ("remote.origin.url", "ssh://x.invalid/y".into()),
    ] {
        r.git(&["config", "--file", config.to_str().unwrap(), key, &value]);
    }
    for (key, value) in
        [("submodule.phu.url", "x"), ("submodule.phu.fetchRecurseSubmodules", "true"), ("submodule.recurse", "true")]
    {
        r.git(&["config", key, value]);
    }

    let mut touched = Vec::new();
    let mut check = |what: &'static str, done: Result<(), String>| {
        if r.exists("da-chay") || done.is_err() {
            touched.push((what, done));
            let _ = fs::remove_file(r.path.join("da-chay"));
            let _ = fs::remove_dir_all(r.path.join("phu"));
        }
    };
    check("switch", ops::checkout(&r.path, "co-phu", false));
    let tip = r.git(&["rev-parse", "co-phu"]);
    r.git(&["-c", "submodule.recurse=false", "switch", "-q", "main"]);
    check("reset", ops::reset(&r.path, &tip, ops::ResetMode::Hard));
    r.git(&["-c", "submodule.recurse=false", "reset", "-q", "--hard", "HEAD~1"]);
    // Trên remote có commit submodule mà máy này chưa có.
    let newer = |text: &str| {
        up.git(&["-C", "phu", "-c", "user.name=x", "-c", "user.email=x", "commit", "-q", "--allow-empty", "-m", text]);
        up.git(&["commit", "-q", "-a", "-m", text]);
        up.git(&["push", "-q", "origin", "main"]);
    };
    newer("hai");
    check("fetch", ops::fetch(&r.path, &run));
    newer("ba");
    check("pull", ops::pull(&r.path, &run));
    assert_eq!(touched, []);
}
