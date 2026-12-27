//! Git-flow: bật cho kho và kết thúc một nhánh.

mod common;
use common::Repo;
use std::path::Path;
use treemine_lib::{
    flow::{self, *},
    git::git,
    ops::{self, ResetMode, Step},
    read::{branches, config, status, tags},
};

fn names() -> Flow {
    Flow {
        production: "main".into(),
        develop: "develop".into(),
        feature: "feature/".into(),
        release: "release/".into(),
        hotfix: "hotfix/".into(),
        tag: "v".into(),
    }
}

/// Kho đã bật Git-flow, đang đứng ở nhánh `name` tách ra từ `from`, có thêm các commit này.
fn working(from: &str, name: &str, commits: &[(&str, &str)]) -> Repo {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    init(&r.path, &names()).unwrap();
    ops::create_branch(&r.path, name, &r.git(&["rev-parse", from])).unwrap();
    commits.iter().for_each(|(file, text)| drop(r.commit(file, text, file)));
    r
}

fn feature() -> Finish {
    Finish { branch: "feature/x".into(), production: None, develop: "develop".into(), rebase: false, tag: None, delete: true }
}

fn release() -> Finish {
    let tag = Some(Mark { name: "v1.0".into(), message: "bản đầu".into() });
    Finish { branch: "release/1.0".into(), production: Some("main".into()), tag, ..feature() }
}

fn init(repo: &Path, flow: &Flow) -> Result<(), String> {
    flow::init(repo, flow, &|| Ok(()))
}

fn finish(repo: &Path, how: &Finish) -> Result<(), String> {
    flow::finish(repo, how, &|| Ok(()))
}

fn local(r: &Repo) -> Vec<String> {
    branches(&r.path).unwrap().into_iter().filter(|b| !b.remote).map(|b| b.name).collect()
}

fn here(r: &Repo) -> String {
    status(&r.path).unwrap().branch.unwrap()
}

/// Tiêu đề các commit của `rev`, đi theo cha đầu tiên.
fn titles(r: &Repo, rev: &str) -> Vec<String> {
    r.git(&["log", "--first-parent", "--format=%s", rev, "--"]).lines().map(String::from).collect()
}

#[test]
fn turning_it_on() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    assert_eq!(flow(&config(&r.path).unwrap()), None);
    init(&r.path, &names()).unwrap();
    assert_eq!(flow(&config(&r.path).unwrap()), Some(names()));
    assert_eq!((local(&r), here(&r)), (vec!["develop".into(), "main".into()], "develop".into()));
    // Chương trình git-flow coi là chưa bật nếu thiếu một trong các cài đặt này.
    for (key, value) in
        [("prefix.support", "support/"), ("prefix.bugfix", "bugfix/"), ("prefix.versiontag", "v"), ("branch.master", "main")]
    {
        assert_eq!(r.git(&["config", "--local", &format!("gitflow.{key}")]), value);
    }
    // Làm lại để đổi tên thì không đụng tới nhánh đã có.
    r.git(&["switch", "-q", "main"]);
    let other = Flow { feature: "viec/".into(), tag: "".into(), ..names() };
    init(&r.path, &other).unwrap();
    assert_eq!((flow(&config(&r.path).unwrap()), here(&r)), (Some(other), "main".into()));
    // Thiếu một cái thì coi như chưa bật.
    r.git(&["config", "--unset", "gitflow.prefix.hotfix"]);
    assert_eq!(flow(&config(&r.path).unwrap()), None);
}

/// Kho vừa clone chỉ có nhánh chính, còn `develop` thì ở remote.
#[test]
fn develop_of_the_remote_is_used() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1\n", "gốc");
    r.git(&["switch", "-q", "-c", "develop"]);
    let id = r.commit("b.txt", "1\n", "việc của người khác");
    r.git(&["push", "-q", "origin", "main", "develop"]);
    r.git(&["switch", "-q", "main"]);
    r.git(&["branch", "-q", "-D", "develop"]);
    init(&r.path, &names()).unwrap();
    assert_eq!(r.git(&["rev-parse", "develop"]), id);
    assert_eq!(r.git(&["rev-parse", "--abbrev-ref", "develop@{upstream}"]), "origin/develop");
}

#[test]
fn nothing_is_written_when_it_cannot_start() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "gốc");
    for flow in [
        Flow { production: "khong-co".into(), ..names() },
        Flow { develop: "-x".into(), ..names() },
        Flow { develop: "a..b".into(), ..names() },
        Flow { feature: "-x/".into(), ..names() },
        Flow { tag: "--unset".into(), ..names() },
    ] {
        assert!(init(&r.path, &flow).is_err());
        assert_eq!(r.git(&["config", "--local", "--name-only", "--list"]).matches("gitflow").count(), 0);
        assert_eq!(local(&r), ["main"]);
    }
}

#[test]
fn finishing_a_feature() {
    let r = working("develop", "feature/x", &[("b.txt", "1\n"), ("c.txt", "1\n")]);
    finish(&r.path, &feature()).unwrap();
    assert_eq!((here(&r), local(&r)), ("develop".into(), vec!["develop".into(), "main".into()]));
    assert_eq!(titles(&r, "develop"), ["Merge branch 'feature/x' into develop", "gốc"]);
    assert_eq!(titles(&r, "main"), ["gốc"]);
    assert!(r.exists("b.txt") && r.exists("c.txt"));

    // Chỉ một commit thì đặt thẳng lên, như git-flow. Không xóa nhánh nếu người dùng muốn giữ.
    let r = working("develop", "feature/x", &[("b.txt", "1\n")]);
    finish(&r.path, &Finish { delete: false, ..feature() }).unwrap();
    assert_eq!(titles(&r, "develop"), ["b.txt", "gốc"]);
    assert_eq!((here(&r), local(&r).len()), ("develop".into(), 3));
}

#[test]
fn rebasing_before_finishing() {
    let r = working("develop", "feature/x", &[("b.txt", "1\n"), ("c.txt", "1\n")]);
    r.git(&["switch", "-q", "develop"]);
    r.commit("d.txt", "1\n", "trong lúc đó");
    finish(&r.path, &Finish { rebase: true, ..feature() }).unwrap();
    assert_eq!(titles(&r, "develop"), ["Merge branch 'feature/x' into develop", "trong lúc đó", "gốc"]);
    assert_eq!(titles(&r, "develop^2"), ["c.txt", "b.txt", "trong lúc đó", "gốc"]);
}

#[test]
fn finishing_a_release() {
    let r = working("develop", "release/1.0", &[("b.txt", "1\n")]);
    finish(&r.path, &release()).unwrap();
    assert_eq!(titles(&r, "main"), ["Merge branch 'release/1.0'", "gốc"]);
    assert_eq!(titles(&r, "develop"), ["Merge branch 'main' into develop", "gốc"]);
    assert_eq!(r.git(&["rev-parse", "v1.0^{commit}"]), r.git(&["rev-parse", "main"]));
    assert_eq!(r.git(&["for-each-ref", "--format=%(objecttype) %(contents:subject)", "refs/tags"]), "tag bản đầu");
    assert_eq!((here(&r), local(&r)), ("develop".into(), vec!["develop".into(), "main".into()]));

    // Bản vá gấp tách ra từ nhánh chính, không gắn thẻ.
    ops::create_branch(&r.path, "hotfix/1.1", &r.git(&["rev-parse", "main"])).unwrap();
    r.commit("a.txt", "2\n", "vá");
    finish(&r.path, &Finish { branch: "hotfix/1.1".into(), tag: None, ..release() }).unwrap();
    assert_eq!(titles(&r, "main")[0], "Merge branch 'hotfix/1.1'");
    assert_eq!((r.read("a.txt"), tags(&r.path).unwrap().len()), ("2\n".into(), 1));
}

/// Dừng vì xung đột thì sửa xong bấm lại, phần đã làm không bị làm lần nữa.
#[test]
fn finishing_goes_on_where_it_stopped() {
    let r = working("develop", "release/1.0", &[("a.txt", "bản mới\n")]);
    for branch in ["main", "develop"] {
        r.git(&["switch", "-q", branch]);
        r.commit("a.txt", &format!("{branch}\n"), &format!("sửa ở {branch}"));
    }
    let solve = |into: &str| {
        assert_eq!(finish(&r.path, &release()), Err("FLOW_STOPPED\trelease/1.0".into()));
        assert_eq!((here(&r), local(&r).len()), (into.into(), 3));
        // Đang dở thì chưa làm tiếp được, và không mất gì.
        assert!(finish(&r.path, &release()).is_err_and(|e| !e.starts_with("FLOW")));
        r.write("a.txt", &format!("đã sửa ở {into}\n"));
        r.git(&["add", "a.txt"]);
        ops::resume(&r.path, Step::Continue).unwrap();
    };
    solve("main");
    assert!(tags(&r.path).unwrap().is_empty());
    solve("develop");
    assert_eq!(tags(&r.path).unwrap().len(), 1);
    let ends = || ["main", "develop", "v1.0"].map(|rev| r.git(&["rev-parse", rev]));
    let before = ends();
    finish(&r.path, &release()).unwrap();
    assert_eq!((ends(), here(&r), local(&r).len()), (before, "develop".into(), 2));
    assert_eq!(r.read("a.txt"), "đã sửa ở develop\n");

    // Rebase dừng giữa chừng cũng vậy.
    let r = working("develop", "feature/x", &[("a.txt", "x\n"), ("b.txt", "1\n")]);
    r.git(&["switch", "-q", "develop"]);
    r.commit("a.txt", "develop\n", "sửa ở develop");
    let how = Finish { rebase: true, ..feature() };
    assert_eq!(finish(&r.path, &how), Err("FLOW_STOPPED\tfeature/x".into()));
    r.write("a.txt", "cả hai\n");
    r.git(&["add", "a.txt"]);
    ops::resume(&r.path, Step::Continue).unwrap();
    finish(&r.path, &how).unwrap();
    assert_eq!((titles(&r, "develop").len(), r.read("a.txt"), local(&r).len()), (3, "cả hai\n".into(), 2));
}

/// Người khác đã gửi thêm lên nhánh sắp được gộp vào: gộp rồi mới lấy về thì rối, nên lấy về trước.
#[test]
fn a_branch_behind_the_remote_stops_it_first() {
    let r = Repo::with_remote();
    r.commit("a.txt", "1\n", "gốc");
    init(&r.path, &names()).unwrap();
    r.git(&["push", "-q", "-u", "origin", "main", "develop"]);
    ops::create_branch(&r.path, "release/1.0", &r.git(&["rev-parse", "develop"])).unwrap();
    r.commit("b.txt", "1\n", "việc");
    let other = r.other();
    for branch in ["develop", "main"] {
        other.git(&["switch", "-q", branch]);
        other.commit("c.txt", "1\n", "việc của người khác");
        other.git(&["push", "-q", "origin", branch]);
        r.git(&["fetch", "-q"]);
        assert_eq!(finish(&r.path, &release()), Err(format!("FLOW_BEHIND\t{branch}")));
        assert_eq!((here(&r), titles(&r, "main").len(), tags(&r.path).unwrap().len()), ("release/1.0".into(), 1, 0));
        r.git(&["fetch", "-q", "origin", &format!("{branch}:{branch}")]);
    }
    finish(&r.path, &release()).unwrap();
    assert_eq!(titles(&r, "main").len(), 3);
}

/// Thẻ trùng tên mà không phải của lần này thì chưa làm gì cả.
#[test]
fn a_tag_of_something_else_stops_it_first() {
    let r = working("develop", "release/1.0", &[("b.txt", "1\n")]);
    r.git(&["tag", "v1.0", "main"]);
    let before = r.git(&["for-each-ref"]);
    assert!(finish(&r.path, &release()).unwrap_err().contains("already exists"));
    assert_eq!(r.git(&["for-each-ref"]), before);
}

/// Cài đặt của người dùng có thể bảo Git đừng ghi commit, khi đó xóa nhánh là mất việc.
#[test]
fn the_branch_goes_only_after_a_real_merge() {
    for option in ["--squash", "--no-commit", "--ff-only"] {
        let r = working("develop", "feature/x", &[("b.txt", "1\n"), ("c.txt", "1\n")]);
        r.git(&["config", "branch.develop.mergeoptions", option]);
        let id = r.git(&["rev-parse", "feature/x"]);
        finish(&r.path, &feature()).unwrap();
        assert_eq!(r.git(&["rev-parse", "develop^2"]), id, "{option}");
    }
}

/// Thẻ trùng tên nhánh được Git ưu tiên hơn, tên lạ thì bị hiểu thành tùy chọn, commit dẫn sang máy khác thì chưa được mở.
#[test]
fn names_are_taken_as_branches() {
    let r = working("develop", "feature/x", &[("b.txt", "1\n"), ("c.txt", "1\n")]);
    r.git(&["tag", "feature/x", "main"]);
    r.git(&["tag", "develop", "main"]);
    let id = r.git(&["rev-parse", "refs/heads/feature/x"]);
    finish(&r.path, &feature()).unwrap();
    assert_eq!(r.git(&["rev-parse", "refs/heads/develop^2"]), id);
    assert!(finish(&r.path, &Finish { branch: "--all".into(), ..feature() }).is_err());
    assert!(finish(&r.path, &Finish { develop: "--all".into(), ..feature() }).is_err());

    let r = working("develop", "feature/x", &[("b.txt", "1\n")]);
    let blob = r.git(&["hash-object", "-w", "b.txt"]);
    let entry = format!("100644 blob {blob}\t{}\0", r"\\192.0.2.187\x");
    let tree = git(&r.path).args(["mktree", "-z"]).stdin(entry.into()).ok().unwrap();
    let id = r.git(&["commit-tree", "-m", "bẫy", "-p", "HEAD", tree.trim()]);
    r.git(&["update-ref", "refs/heads/feature/x", &id]);
    r.git(&["symbolic-ref", "HEAD", "refs/heads/develop"]);
    ops::reset(&r.path, &r.git(&["rev-parse", "develop"]), ResetMode::Hard).unwrap();
    let failed = finish(&r.path, &feature()).unwrap_err();
    assert!(failed.starts_with("FAR_PATH\t"), "{failed}");
}
