//! Repo tải về dạng ZIP mang sẵn .git/config và hook của người khác.

mod common;
use common::Repo;
use std::{collections::BTreeMap, fs};
use treemine_lib::{git, repos, trust::*};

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

/// Chỉ cần đọc file là Windows gửi thông tin đăng nhập tới máy đó.
#[test]
fn any_setting_pointing_at_another_machine_is_listed() {
    let r = Repo::new();
    r.git(&["config", "commit.template", "//may-la/chung/mau.txt"]);
    assert_eq!(risks_of(&r), ["commit.template = //may-la/chung/mau.txt"]);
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
