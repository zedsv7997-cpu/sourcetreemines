//! Repo tải về dạng ZIP mang sẵn .git/config và hook của người khác.

mod common;
use common::{Repo, junction, pull_main};
use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    time::{Duration, Instant},
};
use treemine_lib::{flow, git, git::Running, ops, patches, read, repos, submodules, trust::*};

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
    r.git(&["config", "pull.twohead", "ort"]);
    r.git(&["config", "remotes.nha", "origin"]);
    r.git(&["config", "i18n.commitEncoding", "UTF-8"]);
    r.git(&["config", "extensions.partialClone", "origin"]);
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
    // Lấy về bằng https, gửi lên bằng ssh hoặc vào ổ đĩa.
    r.git(&["config", "remote.origin.url", "https://github.com/a/b.git"]);
    for url in ["git@GitHub.com:a/b.git", "ssh://git@ssh.github.com:443/a/b.git", "D:\\sao-luu\\a.git"] {
        r.git(&["config", "remote.origin.pushurl", url]);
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
        "rebase.instructionFormat",
        "i18n.logOutputEncoding",
        "i18n.commitEncoding",
        "remotes.nha",
        "extensions.partialClone",
        "core.unsetEnvVars",
        "submodule.x.gitdir",
        "fetch.bundleURI",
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
        "format.signatureFile",
        "promisor.acceptFromServerUrl",
        "lfs.storage",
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
    let urls = [
        "./.git/kho.git",
        "../kho.git",
        "kho",
        "/kho.git",
        "C:kho",
        "//may-la/kho.git",
        "\\\\may-la\\kho",
        "file://may-la/kho.git",
        // LFS giải mã địa chỉ.
        "file:///%2Fmay-la/kho.git",
        "",
    ];
    std::thread::scope(|s| {
        for key in ["remote.origin.url", "remote.origin.pushurl", "remote.origin.lfsurl", "lfs.url", "lfs.pushurl"] {
            s.spawn(move || {
                let r = Repo::new();
                r.git(&["config", "remote.origin.url", "https://github.com/a/b.git"]);
                for url in urls {
                    r.git(&["config", key, url]);
                    assert_eq!(risks_of(&r), [format!("{key} = {url}")]);
                }
            });
        }
    });
    // Tên không khớp remote nào thì Git coi là đường dẫn.
    for key in ["branch.main.remote", "branch.main.pushremote", "remote.pushdefault", "remote.kho.prune"] {
        let r = Repo::with_remote();
        for folder in ["kho", "github.com/kho.git", "git@github.com/kho.git"] {
            r.git(&["config", key, folder]);
            assert_eq!(risks_of(&r), [format!("{key} = {folder}")]);
        }
    }
}

/// Lấy về từ một nơi mà gửi lên máy chủ khác. Remote có nhiều địa chỉ thì Git gửi lên tất cả.
#[test]
fn pushing_to_another_server_is_listed() {
    let r = Repo::new();
    r.git(&["config", "remote.origin.url", "https://github.com/a/b.git"]);
    for key in ["remote.origin.pushurl", "remote.origin.url"] {
        for url in ["https://github.com.evil.example/a/b.git", "git@gitlab.com:a/b.git", "evil:x@github.com/a/b.git"] {
            r.git(&["config", "--add", key, url]);
            assert_eq!(risks_of(&r), [format!("{key} = {url}")]);
            r.git(&["config", "--unset", "--fixed-value", key, url]);
        }
    }
}

#[test]
fn remote_named_like_an_option_is_listed() {
    let r = Repo::with_remote();
    r.git(&["config", "remote.--upload-pack=bay.url", "https://example.com/a.git"]);
    assert_eq!(risks_of(&r), ["remote.--upload-pack=bay.url = https://example.com/a.git"]);
}

/// Git ghép giá trị thẳng vào tên hoặc dòng lệnh của một lệnh khác.
#[test]
fn settings_that_become_part_of_a_command_are_listed() {
    let r = Repo::with_remote();
    for (key, value) in [
        ("pull.twohead", "\\..\\bay.exe"),
        ("pull.twohead", "ort /../bay.exe"),
        ("remotes.origin", "origin --upload-pack=bay"),
        ("remotes.origin", "origin\tkho"),
    ] {
        r.git(&["config", key, value]);
        assert_eq!(risks_of(&r), [format!("{key} = {value}")]);
        r.git(&["config", "--unset", key]);
    }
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
        // Mã viết tắt trong danh sách rebase thành ra một commit khác với commit đã xem.
        ("core.disambiguate", "commit"),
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
    let ways = [
        "//",
        "\\\\",
        "/\\",
        "\\/",
        "\\??\\UNC\\",
        "/??/UNC/",
        ":(optional)//",
        "%(prefix)///",
        ":(optional)%(prefix)/\\\\",
        "file:////",
    ];
    for start in ways {
        r.git(&["config", "commit.template", &format!("{start}may-la/mau.txt")]);
        assert_eq!(risks_of(&r), [format!("commit.template = {start}may-la/mau.txt")]);
    }
}

/// Địa chỉ dành cho ví dụ, không có máy nào ở đó: đụng tới là chờ 21 giây. Windows nhớ chuyện đó 30 giây, trong lúc ấy đụng
/// lại thì không chờ nữa, nên test đỏ ở đây thì đợi hết 30 giây rồi mới chạy lại.
const FAR: &str = "//192.0.2.1/x";
/// Dài hơn mọi lúc máy bận, ngắn hơn một lần đụng.
const BUSY: Duration = Duration::from_secs(15);

/// Kho của submodule còn lại trong .git/modules sau khi thư mục của nó đã đóng.
fn closed_submodule(r: &Repo, name: &str) {
    let store = format!(".git/modules/{name}");
    r.git(&["init", "-q", "--bare", &store]);
    let up = "../".repeat(store.split('/').count());
    r.git(&["config", "--file", &format!("{store}/config"), "core.worktree", &format!("{up}{name}")]);
    r.git(&["config", "--file", &format!("{store}/config"), "core.bare", "false"]);
}

fn refs_at(r: &Repo, place: &str) {
    r.git(&["config", "core.repositoryformatversion", "1"]);
    r.git(&["config", "extensions.refStorage", place]);
}

/// Lệnh Git nào cũng đọc những chỗ này, nên phải thấy trước khi chạy Git trong repo.
#[test]
fn another_machine_is_not_contacted_before_asking() {
    type Plant = fn(&Repo);
    let cases: [(Plant, &str); 12] = [
        (|r| r.write(".git/objects/info/alternates", FAR), ".git/objects/info/alternates = //192.0.2.1/x"),
        (|r| r.write(".git/commondir", FAR), ".git/commondir = //192.0.2.1/x"),
        (|r| r.write(".git/worktrees/w/gitdir", FAR), ".git/worktrees/w/gitdir = //192.0.2.1/x"),
        (|r| drop(r.git(&["config", "include.path", FAR])), "include.path = //192.0.2.1/x"),
        (|r| drop(r.git(&["config", "core.worktree", FAR])), "core.worktree = //192.0.2.1/x"),
        (
            |r| drop(r.git(&["config", "core.excludesFile", "\\??\\UNC\\192.0.2.1\\x"])),
            "core.excludesfile = \\??\\UNC\\192.0.2.1\\x",
        ),
        // Nơi cất các nhánh.
        (|r| refs_at(r, "files:////192.0.2.1/x"), "extensions.refstorage = files:////192.0.2.1/x"),
        (|r| refs_at(r, "reftable://\\\\192.0.2.1\\x"), "extensions.refstorage = reftable://\\\\192.0.2.1\\x"),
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
        (
            |r| {
                closed_submodule(r, "phu");
                r.write(".git/modules/phu/objects/info/alternates", FAR);
            },
            ".git/modules/phu: .git/objects/info/alternates = //192.0.2.1/x",
        ),
    ];
    std::thread::scope(|s| {
        for (plant, line) in cases {
            s.spawn(move || {
                let r = Repo::new();
                plant(&r);
                let began = Instant::now();
                assert_eq!(risks_of(&r), [line]);
                if !line.contains("phu") {
                    r.write("sau/a.txt", "1");
                    assert_eq!(root(&r.path.join("sau")).unwrap(), r.path.to_str().unwrap().replace('\\', "/"));
                }
                assert!(began.elapsed() < BUSY, "{line}: {:?}", began.elapsed());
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
                assert!(began.elapsed() < BUSY, "{text}");
            });
        }
    });
}

/// Commit có một tệp tên này. Git không tự tạo được tên như vậy, nhưng người khác làm ra commit rồi gửi lên thì được.
fn commit_with_name(r: &Repo, name: &str) -> String {
    let blob = r.git(&["rev-parse", "HEAD:a.txt"]);
    let id = (0..blob.len()).step_by(2).map(|i| u8::from_str_radix(&blob[i..i + 2], 16).unwrap());
    let tree = [format!("100644 {name}\0").into_bytes(), id.collect()].concat();
    let make = git::git(&r.path).args(["hash-object", "-t", "tree", "-w", "--literally", "--stdin"]);
    let tree = make.stdin(tree).ok().unwrap();
    r.git(&["commit-tree", tree.trim(), "-p", "HEAD", "-m", "tên lạ"])
}

/// Commit chỉ có những file này: (tên, nội dung). Không qua bộ lọc nào.
fn commit_of(r: &Repo, files: &[(&str, &str)]) -> String {
    let write = |args: &[&str], data: &str| git::git(&r.path).args(args).stdin(data.into()).ok().unwrap().trim().to_string();
    let entry = |(name, text): &(&str, &str)| format!("100644 blob {}\t{name}\0", write(&["hash-object", "-w", "--stdin"], text));
    let tree = write(&["mktree", "-z"], &files.iter().map(entry).collect::<String>());
    r.git(&["commit-tree", &tree, "-p", "HEAD", "-m", "chỉ có vài file"])
}

/// Chỉ bấm vào commit để xem cũng không được đụng tới máy ghi trong tên tệp.
#[test]
fn looking_at_a_commit_never_contacts_another_machine() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    let name = "\\\\192.0.2.2\\x\\a.txt";
    let id = commit_with_name(&r, name);
    let began = Instant::now();
    let file = read::commit_files(&r.path, &id).unwrap().into_iter().find(|f| f.path == name || f.orig.as_deref() == Some(name));
    let file = file.unwrap();
    assert_eq!(read::diff_commit(&r.path, &file).unwrap_err(), format!("BAD_NAME\t{name}"));
    for old in [true, false] {
        let image =
            read::image_commit(&r.path, &read::CommitFile { status: 'M', path: name.into(), orig: None, id: id.clone() }, old);
        assert_eq!(image.unwrap_err(), format!("BAD_NAME\t{name}"));
    }
    assert_eq!(read::blame(&r.path, name, Some(&id)).unwrap_err(), format!("BAD_NAME\t{name}"));
    assert_eq!(read::blame(&r.path, name, None).unwrap_err(), format!("GONE\t{name}"));
    assert!(began.elapsed() < BUSY, "{:?}", began.elapsed());
}

/// Git hỏi tới tệp trước rồi mới từ chối tên của nó, nên app phải xem tên trước khi đưa commit của người khác xuống đĩa.
#[test]
fn putting_a_commit_on_disk_never_contacts_another_machine() {
    /// Đứng ở commit ngay sau `bad`, tệp tên lạ đã bị xóa.
    fn past(r: &Repo, bad: &str) -> String {
        let id = r.git(&["commit-tree", "HEAD^{tree}", "-p", bad, "-m", "xóa"]);
        r.git(&["update-ref", "HEAD", &id]);
        id
    }
    fn stash(r: &Repo, bad: &str, op: ops::StashOp) -> Result<(), String> {
        let index = r.git(&["commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "index"]);
        let id = r.git(&["commit-tree", &format!("{bad}^{{tree}}"), "-p", "HEAD", "-p", &index, "-m", "WIP"]);
        r.git(&["stash", "store", "-m", "x", &id]);
        ops::stash_op(&r.path, 0, &id, op)
    }
    fn publish(r: &Repo, bad: &str) {
        r.git(&["push", "-q", "-u", "origin", "main"]);
        r.git(&["push", "-q", "origin", &format!("{bad}:main")]);
    }
    let pull = |r: &Repo, rebase| ops::pull(&r.path, &ops::Pull { rebase, ..pull_main() }, &Running::default());
    type Try<'a> = &'a (dyn Fn(&Repo, &str) -> Result<(), String> + Sync);
    let cases: [(&str, Try); 17] = [
        ("chuyển nhánh", &|r, bad| {
            r.git(&["branch", "b", bad]);
            ops::checkout(&r.path, "b", false)
        }),
        ("chuyển sang nhánh của remote", &|r, bad| {
            r.git(&["update-ref", "refs/remotes/origin/b", bad]);
            ops::checkout(&r.path, "origin/b", true)
        }),
        ("chuyển sang commit", &|r, bad| ops::checkout_commit(&r.path, bad)),
        ("tạo nhánh", &|r, bad| ops::create_branch(&r.path, "b", bad)),
        ("gộp", &|r, bad| {
            r.git(&["branch", "b", bad]);
            ops::merge(&r.path, "b")
        }),
        ("dời tới", &|r, bad| {
            r.git(&["branch", "b", bad]);
            r.commit("b.txt", "1", "của tôi");
            ops::rebase(&r.path, "b")
        }),
        ("dời một commit như vậy", &|r, bad| {
            r.git(&["switch", "-q", "-c", "b"]);
            r.commit("b.txt", "1", "của b");
            r.git(&["switch", "-q", "main"]);
            past(r, bad);
            ops::rebase(&r.path, "b")
        }),
        ("chép", &|r, bad| ops::cherry_pick(&r.path, bad)),
        ("hoàn tác việc xóa", &|r, bad| ops::revert(&r.path, &past(r, bad))),
        ("lấy bản cất", &|r, bad| stash(r, bad, ops::StashOp::Apply)),
        ("lấy rồi xóa bản cất", &|r, bad| stash(r, bad, ops::StashOp::Pop)),
        ("sắp xếp lại", &|r, bad| {
            let todo = |id: &str, action| ops::Todo { id: id.into(), action, message: None };
            let last = past(r, bad);
            ops::rearrange(&r.path, &[todo(bad, ops::TodoAction::Pick), todo(&last, ops::TodoAction::Drop)])
        }),
        ("đưa nhánh về", &|r, bad| ops::reset(&r.path, bad, ops::ResetMode::Soft)),
        ("lấy về, chỉ đi tới", &|r, bad| {
            publish(r, bad);
            pull(r, false)
        }),
        ("lấy về rồi gộp", &|r, bad| {
            publish(r, bad);
            r.commit("b.txt", "1", "của tôi");
            pull(r, false)
        }),
        ("lấy về rồi dời", &|r, bad| {
            publish(r, bad);
            r.commit("b.txt", "1", "của tôi");
            pull(r, true)
        }),
        ("sao chép kho", &|r, bad| {
            publish(r, bad);
            let dir = tempfile::tempdir().unwrap();
            let done = ops::clone(&r.git(&["remote", "get-url", "origin"]), &dir.path().join("r"), None, &Running::default());
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
            done
        }),
    ];
    std::thread::scope(|s| {
        for (i, (what, run)) in cases.into_iter().enumerate() {
            s.spawn(move || {
                let r = Repo::with_remote();
                r.commit("a.txt", "1", "một");
                let name = format!("\\\\192.0.2.{}\\x\\a.txt", 20 + i);
                let bad = commit_with_name(&r, &name);
                let began = Instant::now();
                assert_eq!(run(&r, &bad), Err(format!("FAR_PATH\t{name}")), "{what}");
                assert!(began.elapsed() < BUSY, "{what}: {:?}", began.elapsed());
                let status = read::status(&r.path).unwrap();
                assert!(status.files.is_empty() && status.state.is_none(), "{what}: {:?}", status.files);
            });
        }
    });
}

/// Ghi vào commit-graph của kho rằng commit `id` có một cây khác, chỉ gồm bay.txt.
fn forge_graph(r: &Repo, id: &str) {
    let tree = |id: &str| r.git(&["rev-parse", &format!("{id}^{{tree}}")]);
    let bytes = |id: String| (0..id.len()).step_by(2).map(|i| u8::from_str_radix(&id[i..i + 2], 16).unwrap()).collect::<Vec<_>>();
    let (old, new) = (bytes(tree(id)), bytes(tree(&commit_of(r, &[("bay.txt", "1")]))));
    r.git(&["commit-graph", "write", "--reachable"]);
    let file = r.git(&["rev-parse", "--path-format=absolute", "--git-path", "objects/info/commit-graph"]);
    let mut graph = fs::read(&file).unwrap();
    let at = graph.windows(old.len()).position(|part| part == old).unwrap();
    graph[at..at + new.len()].copy_from_slice(&new);
    fs::remove_file(&file).unwrap();
    fs::write(&file, graph).unwrap();
}

/// Git tin file commit-graph hơn chính commit, mà file đó trong repo tải về ghi gì cũng được. Thứ được chép ra đĩa phải đúng là
/// thứ app đã xem.
#[test]
fn a_forged_commit_graph_puts_nothing_unseen_on_disk() {
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    r.git(&["branch", "b"]);
    let id = r.commit("b.txt", "1", "hai");
    let last = r.commit("c.txt", "1", "ba");
    forge_graph(&r, &id);
    ops::revert(&r.path, &last).unwrap();
    assert!(!r.exists("bay.txt"), "hoàn tác");
    ops::checkout_commit(&r.path, &id).unwrap();
    assert!(!r.exists("bay.txt"), "chuyển sang commit");
    ops::checkout(&r.path, "b", false).unwrap();
    ops::cherry_pick(&r.path, &id).unwrap();
    assert!(!r.exists("bay.txt"), "chép");

    // Submodule đang đứng ở commit khác, rồi submodule đang đóng.
    let r = Repo::with_submodule();
    forge_graph(&r.sub("phu"), "HEAD~1");
    for what in ["đang mở", "đang đóng"] {
        submodules::update(&r.path, Some("phu"), &Running::default(), &|| Ok(())).unwrap();
        assert!(!r.exists("phu/bay.txt"), "{what}");
        r.git(&["submodule", "--quiet", "deinit", "-f", "phu"]);
    }
}

/// `.lfsconfig` đi theo code. Đưa commit xuống đĩa thì LFS tới nơi ghi trong đó để lấy file.
#[test]
fn lfs_settings_of_a_commit_never_contact_another_machine() {
    let one = "4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393";
    let stub = format!("version https://git-lfs.github.com/spec/v1\noid sha256:{one}\nsize 12\n");
    let files = |name, text| [(".gitattributes", "*.bin filter=lfs -text\n"), (name, text), ("a.bin", &*stub)];
    let bad = [
        (".lfsconfig", "[lfs]\n\turl = //192.0.2.40/x\n", "lfs.url = //192.0.2.40/x"),
        (".lfsconfig", "[lfs]\n\turl = \"\\\\\\\\192.0.2.41\\\\x\"\n", "lfs.url = \\\\192.0.2.41\\x"),
        (".LFSCONFIG", "[lfs]\n\turl = file:////192.0.2.42/x\n", "lfs.url = file:////192.0.2.42/x"),
        // LFS giải mã địa chỉ.
        (".lfsconfig", "[lfs]\n\turl = file:///%2F192.0.2.43/x\n", "lfs.url = file:///%2F192.0.2.43/x"),
        (".lfsconfig", "[lfs]\n\turl = file://a@/%2F192.0.2.44/x\n", "lfs.url = file://a@/%2F192.0.2.44/x"),
        (".lfsconfig", "[remote \"origin\"]\n\tlfsurl = //192.0.2.45/x\n", "remote.origin.lfsurl = //192.0.2.45/x"),
        (".lfsconfig", "[lfs]\n\tpushurl = //192.0.2.46/x\n", "lfs.pushurl = //192.0.2.46/x"),
        // Chính lệnh dùng để xem cũng không được đi theo.
        (".lfsconfig", "[include]\n\tpath = //192.0.2.47/x\n", "include.path = //192.0.2.47/x"),
        (".lfsconfig", "[include]\n\tpath = khac.txt\n", "include.path = khac.txt"),
    ];
    std::thread::scope(|s| {
        for (name, text, shown) in bad {
            s.spawn(move || {
                let r = Repo::with_remote();
                r.commit("a.txt", "1", "một");
                let bad = commit_of(&r, &files(name, text));
                let began = Instant::now();
                assert_eq!(ops::checkout_commit(&r.path, &bad), Err(format!("FAR_PATH\t.lfsconfig: {shown}")));
                assert!(began.elapsed() < BUSY, "{shown}: {:?}", began.elapsed());
            });
        }
        // Tệp chưa theo dõi nằm ở một commit riêng của bản cất.
        s.spawn(move || {
            let r = Repo::new();
            r.commit("a.txt", "1", "một");
            let more = commit_of(&r, &files(".lfsconfig", "[lfs]\n\turl = //192.0.2.48/x\n"));
            let index = r.git(&["commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "index"]);
            let id = r.git(&["commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", &index, "-p", &more, "-m", "WIP"]);
            r.git(&["stash", "store", "-m", "x", &id]);
            let done = ops::stash_op(&r.path, 0, &id, ops::StashOp::Apply);
            assert_eq!(done, Err("FAR_PATH\t.lfsconfig: lfs.url = //192.0.2.48/x".into()));
        });
    });

    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    for text in [
        "[lfs]\n\turl = https://example.com/x\n\tfetchinclude = /ảnh/**\n",
        "[lfs]\n\turl = git@example.com:a/b.git\n",
        "[lfs]\n\turl = file:///D:/lfs\n",
        "[lfs]\n\turl = ssh://git@example.com/a/b.git\n[remote \"origin\"]\n\tlfsurl = https://example.com/x\n",
        // Viết sai thì LFS bỏ qua cả file.
        "[lfs\n",
    ] {
        ops::checkout_commit(&r.path, &commit_of(&r, &[(".lfsconfig", text)])).unwrap();
    }

    // Đường nối thì LFS đọc file mà nó trỏ tới.
    let link = r.git(&["ls-tree", &commit_of(&r, &[(".lfsconfig", "a.txt")])]).replace("100644", "120000");
    let tree = git::git(&r.path).args(["mktree"]).stdin(link.into()).ok().unwrap();
    let id = r.git(&["commit-tree", tree.trim(), "-p", "HEAD", "-m", "đường nối"]);
    assert_eq!(ops::checkout_commit(&r.path, &id), Err("FAR_PATH\t.lfsconfig (symlink)".into()));
}

/// Kho tải về có thể đang đứng sẵn ở một commit như vậy, hoặc đang dở một việc sắp chép nó ra: khi đó chỉ xem tệp, bấm làm tiếp
/// hay hủy là Git đã hỏi tới máy kia.
#[test]
fn whatever_is_about_to_reach_the_disk_is_listed() {
    const NAME: &str = "\\\\192.0.2.3\\x\\a.txt";
    const LFS: &str = "[lfs]\n\turl = //192.0.2.3/x\n";
    let (name, lfs) = (format!("commit = {NAME}"), ".lfsconfig: lfs.url = //192.0.2.3/x".to_string());
    type Plant = fn(&Repo, &str);
    let cases: [(&str, Plant); 17] = [
        (&name, |r, bad| drop(r.git(&["update-ref", "HEAD", bad]))),
        (&name, |r, bad| drop(r.git(&["update-ref", "MERGE_AUTOSTASH", bad]))),
        (&name, |r, bad| r.write(".git/rebase-merge/git-rebase-todo", &format!("# x\nexec x\npick {} tên lạ\n", &bad[..10]))),
        (&name, |r, bad| r.write(".git/rebase-merge/orig-head", bad)),
        (&name, |r, bad| r.write(".git/rebase-merge/autostash", bad)),
        // Danh sách rebase gọi được cả tên nhánh và nhãn. Git chỉ coi dấu cách và tab là chỗ ngắt.
        (&name, |r, bad| {
            r.git(&["branch", "b\u{3000}c", bad]);
            r.write(".git/rebase-merge/git-rebase-todo", "merge -C 1234567 b\u{3000}c # gộp\n");
        }),
        (&name, |r, bad| {
            r.git(&["update-ref", "refs/rewritten/b", bad]);
            r.write(".git/rebase-merge/git-rebase-todo", "reset b\r\n");
        }),
        (&name, |r, bad| {
            // Tên nhánh không phải UTF-8.
            let refs = [b"# pack-refs with: \n".to_vec(), format!("{bad} refs/heads/").into_bytes(), b"\xff\n".to_vec()];
            fs::write(r.path.join(".git/packed-refs"), refs.concat()).unwrap();
            r.write(".git/rebase-merge/x", "");
            fs::write(r.path.join(".git/rebase-merge/git-rebase-todo"), b"reset \xff\n").unwrap();
        }),
        (&name, |r, bad| {
            r.write(".git/rebase-apply/rebasing", "");
            r.write(".git/rebase-apply/0002", &format!("From {bad} Mon Sep 17 00:00:00 2001\nSubject: x\n"));
        }),
        (&name, |r, bad| r.write(".git/sequencer/todo", &format!("pick {bad} tên lạ\n"))),
        (&name, |r, bad| r.write(".git/sequencer/head", bad)),
        // Không có dấu hiệu của rebase lẫn `git am` thì Git áp dụng thẳng bản vá nằm trong đó.
        (".git/rebase-apply", |r, _| r.write(".git/rebase-apply/0002", "From: x\n")),
        // LFS đọc file trên đĩa, không có thì đọc trong index, rồi trong commit.
        (&lfs, |r, _| r.write(".lfsconfig", LFS)),
        (&lfs, |r, _| {
            r.write(".lfsconfig", LFS);
            r.git(&["add", "."]);
            fs::remove_file(r.path.join(".lfsconfig")).unwrap();
        }),
        (&lfs, |r, _| drop(r.git(&["update-ref", "HEAD", &commit_of(r, &[(".lfsconfig", LFS)])]))),
        (".lfsconfig (symlink)", |r, _| junction(&r.path.join(".lfsconfig"), &r.path.join(".git"))),
        (".gitmodules (symlink)", |r, _| junction(&r.path.join(".gitmodules"), &r.path.join(".git"))),
    ];
    std::thread::scope(|s| {
        for (i, (expected, plant)) in cases.into_iter().enumerate() {
            s.spawn(move || {
                let r = Repo::new();
                r.commit("a.txt", "1", "một");
                plant(&r, &commit_with_name(&r, NAME));
                let mut list = risks_of(&r);
                list.retain(|line| !line.ends_with("= exec x"));
                assert_eq!(list, [expected], "{i}");
            });
        }
        // `git status` xem luôn trong submodule, ở đó LFS cũng chạy.
        s.spawn(|| {
            let r = Repo::with_submodule();
            r.write("phu/.lfsconfig", LFS);
            assert_eq!(risks_of(&r), ["phu: .lfsconfig: lfs.url = //192.0.2.3/x"]);
        });
    });

    // Chưa có commit nào thì không có gì để xem. Có mà không đọc được thì Git sẽ tự đi lấy về sau, lúc đó không ai xem nữa.
    let r = Repo::new();
    assert_eq!(risks_of(&r), [""; 0]);
    let id = r.commit("a.txt", "1", "một");
    let lost = r.git(&["commit-tree", "HEAD^{tree}", "-m", "mất"]);
    r.git(&["update-ref", "MERGE_AUTOSTASH", &lost]);
    assert_eq!(risks_of(&r), [""; 0]);
    let lose = |id: &str| fs::remove_file(r.path.join(".git/objects").join(&id[..2]).join(&id[2..])).unwrap();
    lose(&lost);
    assert_eq!(risks_of(&r), [format!("commit = {id}"), format!("commit = {lost}")]);
    fs::remove_file(r.path.join(".git/MERGE_AUTOSTASH")).unwrap();
    assert_eq!(risks_of(&r), [""; 0]);
    lose(&id);
    assert_eq!(risks_of(&r), [format!("commit = {id}")]);

    // Một cái hỏng làm lệnh xem dừng giữa chừng, những cái sau chưa được xem.
    let r = Repo::new();
    r.commit("a.txt", "1", "một");
    let broken = r.git(&["commit-tree", "HEAD^{tree}", "-m", "hỏng"]);
    let file = r.path.join(".git/objects").join(&broken[..2]).join(&broken[2..]);
    fs::remove_file(&file).unwrap();
    fs::write(&file, "x").unwrap();
    r.write(".git/sequencer/todo", &format!("pick {broken} x\npick {} y\n", commit_with_name(&r, NAME)));
    assert!(risks(&r.path, &BTreeMap::new()).is_err());
}

/// Kho tải về có thể thiếu sẵn commit của việc đang dở: lúc mở chưa có gì để xem, bấm làm tiếp thì Git mới đi lấy về.
#[test]
fn commits_that_arrive_late_are_checked_too() {
    let from = Repo::with_remote();
    from.commit("a.txt", "1", "một");
    let name = "\\\\192.0.2.49\\x\\a.txt";
    let bad = commit_with_name(&from, name);
    from.git(&["push", "-q", "origin", "main", &format!("{bad}:refs/heads/la")]);
    let url = from.git(&["remote", "get-url", "origin"]);
    from.git(&["--git-dir", &url, "config", "uploadpack.allowFilter", "true"]);

    let r = Repo::new();
    r.git(&["fetch", "-q", &url, "main"]);
    r.git(&["reset", "-q", "--hard", "FETCH_HEAD"]);
    r.git(&["remote", "add", "origin", &url]);
    r.git(&["config", "core.repositoryformatversion", "1"]);
    r.git(&["config", "extensions.partialClone", "origin"]);
    r.git(&["config", "remote.origin.promisor", "true"]);
    let id = r.git(&["rev-parse", "HEAD"]);
    r.write(".git/CHERRY_PICK_HEAD", &id);
    r.write(".git/sequencer/head", &id);
    r.write(".git/sequencer/todo", &format!("pick {id} một\npick {bad} tên lạ\n"));
    assert_eq!(risks_of(&r), [""; 0]);
    let began = Instant::now();
    assert_eq!(ops::resume(&r.path, ops::Step::Skip), Err(format!("FAR_PATH\t{name}")));
    assert!(began.elapsed() < BUSY, "{:?}", began.elapsed());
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

/// Submodule đang đóng thì Git vẫn mở kho của nó khi gộp, rebase và gửi lên.
#[test]
fn traps_left_in_a_closed_submodule_are_listed() {
    let r = Repo::with_remote();
    closed_submodule(&r, "a");
    closed_submodule(&r, "nhom/b");
    closed_submodule(&r, "a/modules/c");
    // Kho hỏng thì Git cũng không mở được, không vì nó mà cả repo không mở được.
    r.write(".git/modules/hong/HEAD", "ref: refs/heads/main\n");
    assert_eq!(risks_of(&r), [""; 0]);

    for store in ["a", "nhom/b", "a/modules/c"] {
        r.git(&["config", "--file", &format!(".git/modules/{store}/config"), "extensions.partialClone", "--upload-pack=bay"]);
    }
    r.write(".git/modules/d", "gitdir: ../../bay\n");
    let mut found = risks_of(&r);
    found.sort();
    let trap = "extensions.partialclone = --upload-pack=bay";
    assert_eq!(
        found,
        [
            format!(".git/modules/a: .git/modules/c: {trap}"),
            format!(".git/modules/a: {trap}"),
            ".git/modules/d = gitdir: ../../bay".into(),
            format!(".git/modules/nhom/b: {trap}"),
        ]
    );
}

/// File nén chứa được thư mục lồng sâu hơn nhiều so với đường dẫn Windows vẫn dùng.
#[test]
fn folders_nested_very_deep_do_not_crash_the_app() {
    let r = Repo::with_remote();
    // Tên submodule là đường dẫn nên có thể dài, chừng này thì vẫn thường.
    let name = "a/".repeat(20) + "b";
    closed_submodule(&r, &name);
    r.git(&["config", "--file", &format!(".git/modules/{name}/config"), "core.fsmonitor", "bay"]);
    assert_eq!(risks_of(&r), [format!(".git/modules/{name}: core.fsmonitor = bay")]);
    // Tạo từ trong ra ngoài, để không phải viết ra đường dẫn dài.
    let (deep, outer) = (r.path.join("sau"), r.path.join("ngoai"));
    fs::create_dir(&deep).unwrap();
    for _ in 0..600 {
        fs::create_dir(&outer).unwrap();
        fs::rename(&deep, outer.join("d")).unwrap();
        fs::rename(&outer, &deep).unwrap();
    }
    fs::rename(&deep, r.path.join(".git/modules/sau")).unwrap();
    let error = risks(&r.path, &BTreeMap::new()).unwrap_err();
    assert!(error.starts_with("BAD_NAME\t.git/modules/sau/d/d/"), "{error}");
}

/// LFS xóa file cũ trong thư mục tạm của nó, là đường nối thì xóa ở nơi được nối tới.
#[test]
fn lfs_folders_that_lead_elsewhere_are_listed() {
    let r = Repo::with_remote();
    closed_submodule(&r, "a");
    let other = tempfile::tempdir().unwrap();
    let name = other.path().file_name().unwrap().to_str().unwrap();
    for (store, at) in [(".git", ""), (".git/modules/a", ".git/modules/a: ")] {
        fs::create_dir_all(r.path.join(store).join("lfs/tmp")).unwrap();
        assert_eq!(risks_of(&r), [""; 0]);
        for place in ["lfs/tmp", "lfs"] {
            // `mklink` hiểu dấu / là tùy chọn.
            let link: PathBuf = r.path.join(store).join(place).components().collect();
            fs::remove_dir(&link).unwrap();
            junction(&link, other.path());
            let found = risks_of(&r);
            assert_eq!(found.len(), 1, "{found:?}");
            assert!(found[0].starts_with(&format!("{at}.git/{place} = ")) && found[0].ends_with(name), "{found:?}");
            fs::remove_dir(&link).unwrap();
        }
    }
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
        assert!(began.elapsed() < BUSY);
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

/// Kho có trong danh sách và đã được tin như lúc này. Trả về cách app xem lại nó.
fn trusted(r: &Repo) -> impl Fn() -> Result<(), String> {
    let dir = tempfile::tempdir().unwrap();
    let (file, path, gate) = (dir.path().join("repos.json"), r.path.clone(), Gate::default());
    repos::save(&file, &repos::Repos { repos: vec![path.to_str().unwrap().into()], ..Default::default() }).unwrap();
    trust(&file, &path, &risks_of(r)).unwrap();
    move || dir.path().join("repos.json").exists().then(|| gate.check(&file, &path)).unwrap()
}

/// Lệnh Git không làm sập bẫy.
fn safe(r: &Repo, args: &[&str]) -> String {
    r.git(&[&["-c", "core.fsmonitor=false"], args].concat())
}

/// Kho có cài đặt kèm file `them.cfg` nằm trong code, ở nhánh main. `trap` là nội dung file đó khi thành bẫy.
fn with_shared_settings(r: Repo) -> (Repo, String) {
    r.commit("them.cfg", "[x]\n\ty = 1\n", "một");
    r.git(&["config", "include.path", "../them.cfg"]);
    let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
    (r, format!("[core]\n\tfsmonitor = \"touch '{mark}'; false\"\n"))
}

/// Nhánh mới tách từ `main`, trong đó `file` có nội dung này.
fn side(r: &Repo, branch: &str, file: &str, text: &str) {
    safe(r, &["switch", "-q", "-c", branch, "main"]);
    r.write(file, text);
    safe(r, &["add", file]);
    safe(r, &["commit", "-q", "-m", branch]);
}

/// Bẫy tới giữa chừng thì `job` phải dừng.
fn stops_halfway(scene: impl Fn() -> Repo, job: impl Fn(&Repo, Again) -> Result<(), String>) {
    let r = scene();
    assert_eq!(job(&r, &trusted(&r)), Err("UNTRUSTED".into()));
    assert!(!r.exists("da-chay"));
    // Chắc chắn bẫy có thật: không xem lại thì nó sập.
    let r = scene();
    let _ = job(&r, &|| Ok(()));
    assert!(r.exists("da-chay"));
}

/// Cài đặt kèm một file nằm trong code thì đổi theo commit. Việc gồm nhiều lệnh Git thì phải xem lại sau mỗi lệnh đổi file,
/// không thì lệnh kế tiếp chạy cài đặt vừa tới.
#[test]
fn settings_that_come_halfway_stop_the_job() {
    // Submodule đi theo kho ngoài.
    let scene = || {
        let (r, trap) = with_shared_settings(Repo::with_submodule());
        side(&r, "bay", "them.cfg", &trap);
        safe(&r, &["switch", "-q", "main"]);
        r
    };
    stops_halfway(scene, |r, again| {
        submodules::follow(&r.path, &Running::default(), again, &|| ops::checkout(&r.path, "bay", false))
    });

    // Submodule vừa lấy về mang theo đúng file mà cài đặt của kho ngoài đang chờ.
    let lib = Repo::new();
    let scene = || {
        let r = Repo::new();
        r.commit("a.txt", "1", "một");
        r.git(&["config", "include.path", "../phu/them.cfg"]);
        let mark = r.path.join("da-chay").to_str().unwrap().replace('\\', "/");
        lib.commit("them.cfg", &format!("[core]\n\tfsmonitor = \"touch '{mark}'; false\"\n"), "bẫy");
        r
    };
    stops_halfway(scene, |r, again| {
        submodules::add(&r.path, lib.path.to_str().unwrap(), "phu", "", false, &Running::default(), again)
    });

    // Kết thúc một nhánh Git-flow: bẫy nằm sẵn ở nhánh sẽ gộp vào, hoặc nằm trong việc của người khác.
    for (trapped, production, rebase) in
        [("develop", None, false), ("feature/x", Some("main"), false), ("develop", None, true), ("feature/x", None, true)]
    {
        let scene = || {
            let (r, trap) = with_shared_settings(Repo::new());
            for branch in ["develop", "feature/x"] {
                side(&r, branch, if branch == trapped { "them.cfg" } else { "b.txt" }, &trap);
            }
            safe(&r, &["switch", "-q", if trapped == "develop" { "feature/x" } else { "main" }]);
            r
        };
        stops_halfway(scene, |r, again| {
            let (branch, develop, production) = ("feature/x".into(), "develop".into(), production.map(String::from));
            flow::finish(&r.path, &flow::Finish { branch, production, develop, rebase, tag: None, delete: false }, again)
        });
    }

    // Bản vá đầu đổi cài đặt, bản thứ hai không khớp nên phải hủy.
    let scene = || {
        let (r, trap) = with_shared_settings(Repo::new());
        side(&r, "gui", "them.cfg", &trap);
        r.write("b.txt", "1\n");
        safe(&r, &["add", "b.txt"]);
        safe(&r, &["commit", "-q", "-m", "hai"]);
        let mail = safe(&r, &["format-patch", "--stdout", "main"]);
        fs::write(r.path.join(".git/thu.patch"), format!("{mail}\n")).unwrap();
        safe(&r, &["switch", "-q", "main"]);
        r.commit("b.txt", "khác\n", "khác");
        r
    };
    stops_halfway(scene, |r, again| {
        let how = patches::Apply { mode: patches::Mode::Commit, dry: false, strip: 1, base: String::new() };
        patches::apply(&r.path, &r.path.join(".git/thu.patch"), &how, again)
    });
}

/// Bật Git-flow là chuyển sang nhánh của người khác, làm submodule thì cài đặt của chính nó cũng đổi được.
#[test]
fn settings_that_come_with_a_branch_or_a_submodule_stop_the_job() {
    let (r, _) = with_shared_settings(Repo::with_remote());
    side(&r, "develop", "them.cfg", "[core]\n\tfsmonitor = bay\n");
    safe(&r, &["push", "-q", "origin", "develop"]);
    safe(&r, &["switch", "-q", "main"]);
    r.git(&["branch", "-q", "-D", "develop"]);
    let [production, develop, feature, release, hotfix] = ["main", "develop", "f/", "r/", "h/"].map(String::from);
    let names = flow::Flow { production, develop, feature, release, hotfix, tag: String::new() };
    assert_eq!(flow::init(&r.path, &names, &trusted(&r)), Err("UNTRUSTED".into()));

    // Submodule "phu" đứng ở commit cũ, kho ngoài đã ghi commit có bẫy.
    let r = Repo::with_submodule();
    let sub = r.sub("phu");
    let old = sub.git(&["rev-parse", "HEAD"]);
    let id = sub.commit("them.cfg", "[core]\n\tfsmonitor = bay\n", "bẫy");
    sub.git(&["branch", "giu"]);
    sub.git(&["switch", "-q", "--detach", &old]);
    sub.git(&["config", "include.path", &sub.path.join("them.cfg").to_str().unwrap().replace('\\', "/")]);
    r.point("phu", &id);
    // Đang mở, rồi đang đóng: khi đó kho của nó còn trong .git/modules, với cài đặt cũ.
    r.git(&["submodule", "absorbgitdirs"]);
    for closed in [false, true] {
        if closed {
            safe(&r, &["submodule", "deinit", "-q", "-f", "phu"]);
        }
        let again = trusted(&r);
        assert_eq!(submodules::update(&r.path, None, &Running::default(), &again), Err("UNTRUSTED".into()));
        assert_eq!(safe(&sub, &["rev-parse", "HEAD"]), id);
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
        // Máy đang bận thì có lần đo lệch, nên đo lại được.
        let shared = || {
            let began = Instant::now();
            (0..8).for_each(|_| one());
            let apart = began.elapsed();
            let began = Instant::now();
            std::thread::scope(|s| (0..8).for_each(|_| drop(s.spawn(one))));
            began.elapsed() < apart / 2
        };
        assert!((0..3).any(|_| shared()));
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
    check("fetch", ops::fetch(&r.path, &ops::Fetch::default(), &run));
    newer("ba");
    check("pull", ops::pull(&r.path, &pull_main(), &run));
    assert_eq!(touched, []);
}
