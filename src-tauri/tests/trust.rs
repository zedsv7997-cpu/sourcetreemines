//! Repo tải về dạng ZIP mang sẵn .git/config và hook của người khác.

mod common;
use common::Repo;
use std::{collections::BTreeMap, fs};
use treemine_lib::{repos, trust::*};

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
    assert_eq!(risks_of(&r), [""; 0]);
}

#[test]
fn settings_that_run_programs_are_listed() {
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
    ] {
        let r = Repo::new();
        r.git(&["config", key, "bay"]);
        let found = risks_of(&r);
        assert_eq!(found.len(), 1, "{key}: {found:?}");
        assert!(found[0].eq_ignore_ascii_case(&format!("{key} = bay")), "{found:?}");
    }
    let r = Repo::new();
    r.git(&["config", "submodule.x.update", "!bay"]);
    assert_eq!(risks_of(&r), ["submodule.x.update = !bay"]);
}

#[test]
fn settings_in_an_included_file_are_listed() {
    let r = Repo::new();
    r.write("them.cfg", "[core]\n\tfsmonitor = bay\n");
    r.git(&["config", "include.path", "../them.cfg"]);
    assert_eq!(risks_of(&r), ["core.fsmonitor = bay"]);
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
