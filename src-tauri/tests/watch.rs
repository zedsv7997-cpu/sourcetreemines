mod common;
use common::Repo;
use std::{
    fs,
    path::Path,
    sync::mpsc::{Receiver, channel},
    thread::sleep,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use treemine_lib::{
    read,
    watch::{Watch, watch},
};

struct Seen {
    watch: Watch,
    got: Receiver<(u64, bool)>,
}

fn start(repo: &Path, trusted: bool) -> Seen {
    start_while(repo, false, move || trusted)
}

fn start_while(repo: &Path, writing: bool, trusted: impl Fn() -> bool + Send + 'static) -> Seen {
    let (send, got) = channel();
    let watch = watch(repo, move || writing, trusted, move |at, git| _ = send.send((at, git))).unwrap();
    // Luồng theo dõi vừa mới chạy, chờ nó bắt đầu nghe.
    sleep(Duration::from_millis(150));
    Seen { watch, got }
}

impl Seen {
    #[track_caller]
    fn told(&self, what: &str) -> u64 {
        self.told_all(what).0
    }

    #[track_caller]
    fn told_all(&self, what: &str) -> (u64, bool) {
        let (at, mut git) = self.got.recv_timeout(Duration::from_secs(15)).unwrap_or_else(|_| panic!("không báo: {what}"));
        // Một việc có thể được báo làm vài lần, lấy nốt để không lẫn sang việc sau.
        while let Ok(more) = self.got.recv_timeout(Duration::from_millis(700)) {
            git |= more.1;
        }
        (at, git)
    }

    #[track_caller]
    fn quiet(&self, what: &str) {
        assert!(self.got.recv_timeout(Duration::from_millis(1500)).is_err(), "báo thừa: {what}");
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64
}

#[test]
fn edited_files_are_told() {
    let r = Repo::new();
    r.commit("thư mục/có dấu.txt", "1\n", "một");
    let seen = start(&r.path, true);
    let before = now();
    r.write("thư mục/có dấu.txt", "2\n");
    let at = seen.told("sửa tệp");
    assert!((before..=now()).contains(&at), "{before} {at}");
    r.write("mới.txt", "");
    seen.told("tệp mới");
    fs::remove_file(r.path.join("thư mục/có dấu.txt")).unwrap();
    seen.told("xóa tệp");
}

#[test]
fn ignored_files_are_not_told() {
    let r = Repo::new();
    r.write("kept.log", "1");
    r.git(&["add", "kept.log"]);
    r.commit(".gitignore", "target/\n*.log\n", "một");
    fs::create_dir(r.path.join("src")).unwrap();
    let seen = start(&r.path, true);
    r.write("target/debug/a.txt", "1");
    r.write("src/b.log", "1");
    r.write("c.log", "1");
    seen.quiet("tệp bị bỏ qua");
    r.write("kept.log", "2");
    seen.told("tệp đang theo dõi thì luôn báo");
    r.write("c.log", "2");
    r.write("d.txt", "1");
    seen.told("lẫn cả tệp thường");
}

#[test]
fn git_in_a_terminal_is_told() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    for n in ["2\n", "3\n"] {
        r.write("a.txt", n);
        r.git(&["stash", "-q"]);
    }
    r.write("a.txt", "4\n");
    let seen = start(&r.path, true);
    for args in [
        &["add", "a.txt"][..],
        &["commit", "-q", "-m", "hai"],
        &["branch", "mới"],
        &["tag", "v1"],
        &["stash", "drop", "-q", "stash@{1}"],
        &["symbolic-ref", "HEAD", "refs/heads/mới"],
        &["remote", "add", "origin", "https://example.com/a.git"],
    ] {
        r.git(args);
        seen.told(&args.join(" "));
    }
}

/// Chỉ tệp hay index đổi thì giao diện khỏi đọc lại nhánh, lịch sử và cài đặt.
#[test]
fn files_alone_are_told_apart() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let seen = start(&r.path, true);
    r.write("a.txt", "2\n");
    assert!(!seen.told_all("sửa tệp").1);
    r.git(&["add", "a.txt"]);
    assert!(!seen.told_all("đưa vào index").1);
    for args in
        [&["commit", "-q", "-m", "hai"][..], &["branch", "index"], &["config", "user.name", "Khác"], &["stash", "-q", "-u"]]
    {
        r.write("b.txt", args[0]);
        r.git(args);
        assert!(seen.told_all(args[0]).1, "{args:?}");
    }
}

/// Cài đặt của kho có khi kèm theo một tệp trong thư mục làm việc, lúc đó tệp đổi cũng có thể là cài đặt đổi.
#[test]
fn files_may_be_settings_when_the_config_includes_one() {
    let r = Repo::new();
    r.commit("chung.cfg", "[user]\n\tname = Cũ\n", "một");
    r.git(&["config", "include.path", "../chung.cfg"]);
    let seen = start(&r.path, true);
    r.write("chung.cfg", "[user]\n\tname = Mới\n");
    assert!(seen.told_all("tệp cài đặt").1);
    // Đưa vào index ngay sau đó thì hai thay đổi được báo chung.
    r.write("chung.cfg", "[user]\n\tname = Khác\n");
    r.git(&["add", "chung.cfg"]);
    assert!(seen.told_all("tệp cài đặt rồi index").1);
}

/// App đọc kho mỗi lần được báo, nên việc đọc mà cũng bị báo thì app làm mới mãi không thôi.
#[test]
fn reading_is_not_told() {
    let r = Repo::with_submodule();
    r.commit("đọc.txt", "1\n", "hai");
    r.write("đọc.txt", "2\n");
    r.write("phu/a.txt", "3\n");
    let seen = start(&r.path, true);
    let status = read::status(&r.path).unwrap();
    assert_eq!(status.files.len(), 2);
    for file in &status.files {
        read::diff_file(&r.path, file, false).unwrap();
    }
    let log = read::log(&r.path, 9, read::LogView::ALL).unwrap();
    read::commit_files(&r.path, &log[0].id).unwrap();
    read::branches(&r.path).unwrap();
    read::remotes(&r.path).unwrap();
    read::tags(&r.path).unwrap();
    read::stashes(&r.path).unwrap();
    read::config(&r.path).unwrap();
    seen.quiet("đọc kho");
    // fsmonitor và LFS ghi vào đây mỗi lần xem trạng thái.
    for path in ["objects/aa/bb", "lfs/tmp/1", "fsmonitor--daemon/cookies/1", "index.lock", "refs/heads/main.lock"] {
        r.write(&format!(".git/{path}"), "x");
    }
    seen.quiet("file tạm của Git");
    fs::remove_file(r.path.join(".git/index.lock")).unwrap();
    seen.quiet("bỏ khóa");
}

/// App so lúc này với lần đọc gần nhất để khỏi đọc thừa, nên file tạm và tệp bị bỏ qua đến sau không được làm nó muộn đi.
#[test]
fn time_is_that_of_the_last_change_that_matters() {
    let r = Repo::new();
    r.commit(".gitignore", "*.log\n", "một");
    r.commit("a.txt", "1\n", "hai");
    let seen = start(&r.path, true);
    for (path, noise) in
        [("a.txt", ".git/lfs/tmp/1"), ("a.txt", "b.log"), (".git/HEAD", "c.log"), (".git/HEAD", ".git/objects/ab/1")]
    {
        r.write(path, &r.read(path));
        sleep(Duration::from_millis(100));
        let later = now();
        r.write(noise, "x");
        let at = seen.told(path);
        assert!(at < later, "{path} {noise}: {at} {later}");
    }
}

/// Ở worktree phụ, .git chỉ là một file ghi đường dẫn; nhánh nằm ở kho chính.
#[test]
fn linked_worktree_is_told() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let dir = r.path.parent().unwrap().join("phụ");
    r.git(&["worktree", "add", "-q", "-b", "b", dir.to_str().unwrap()]);
    let seen = start(&dir, true);
    r.git(&["branch", "c"]);
    assert!(seen.told_all("nhánh mới ở kho chính").1);
    let index = r.path.join(".git/worktrees/phụ/index");
    fs::write(&index, fs::read(&index).unwrap()).unwrap();
    assert!(!seen.told_all("index của worktree").1);
}

#[test]
fn many_changes_are_told_together() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let seen = start(&r.path, true);
    for n in 0..60 {
        r.write(&format!("nhiều/{n}.txt"), "x");
        sleep(Duration::from_millis(15));
    }
    let times = std::iter::from_fn(|| seen.got.recv_timeout(Duration::from_secs(3)).ok()).count();
    assert!((1..=3).contains(&times), "báo {times} lần");
}

/// Thay đổi liên tục thì vẫn phải báo, không chờ tới khi yên hẳn.
#[test]
fn endless_changes_are_still_told() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let seen = start(&r.path, true);
    for n in 0..100 {
        r.write("a.txt", &n.to_string());
        sleep(Duration::from_millis(50));
        if seen.got.try_recv().is_ok() {
            return;
        }
    }
    panic!("không báo lần nào trong lúc tệp đổi");
}

#[test]
fn folder_moved_in_is_told() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let away = r.path.parent().unwrap().join("ngoài");
    fs::create_dir(&away).unwrap();
    fs::write(away.join("x.txt"), "1").unwrap();
    let seen = start(&r.path, true);
    fs::rename(&away, r.path.join("trong")).unwrap();
    seen.told("thư mục chuyển vào");
}

/// Đóng tab rồi thì thôi báo và không giữ thư mục nữa: còn giữ thì thư mục chứa kho không đổi tên được.
#[test]
fn dropped_watch_lets_go() {
    let r = Repo::new();
    let home = r.path.parent().unwrap().join("nhà");
    let repo = home.join("kho");
    fs::create_dir(&home).unwrap();
    fs::rename(&r.path, &repo).unwrap();
    let Seen { watch, got } = start(&repo, true);
    assert!(fs::rename(&home, home.with_file_name("nhà khác")).is_err());
    drop(watch);
    fs::write(repo.join("a.txt"), "1").unwrap();
    assert!(got.recv_timeout(Duration::from_secs(1)).is_err());
    fs::rename(&home, home.with_file_name("nhà khác")).unwrap();
}

/// Cài đặt của kho vừa bị đổi thì không chạy Git để hỏi tệp có bị bỏ qua không, cứ báo để app xem lại.
#[test]
fn untrusted_repo_is_told_without_running_git() {
    let r = Repo::new();
    r.commit(".gitignore", "*.log\n", "một");
    let seen = start(&r.path, false);
    r.write("a.log", "1");
    seen.told("không được hỏi Git");
}

/// App đang ghi thì vẫn báo, nhưng không chạy Git để hỏi từng tệp.
#[test]
fn own_writes_are_told_without_running_git() {
    let r = Repo::new();
    r.commit(".gitignore", "*.log\n", "một");
    let seen = start_while(&r.path, true, || panic!("không được hỏi"));
    let before = now();
    r.write("a.log", "1");
    let at = seen.told("app đang ghi");
    assert!((before..=now()).contains(&at), "{before} {at}");
}

/// Đăng nhập hay thêm submodule thì app giữ quyền ghi rất lâu. Lúc đó mà báo cả file tạm của Git thì app đọc lại cả kho liên tục.
#[test]
fn noise_during_own_writes_is_not_told() {
    let r = Repo::new();
    r.commit("a.txt", "1\n", "một");
    let noise = [".git/fsmonitor--daemon/cookies/1", ".git/lfs/tmp/1", ".git/ghi.lock", "phu/.git/objects/pack/1"];
    for path in noise {
        fs::create_dir_all(r.path.join(path).parent().unwrap()).unwrap();
    }
    let seen = start_while(&r.path, true, || true);
    for path in noise {
        r.write(path, "x");
    }
    seen.quiet("file tạm của Git");
    r.git(&["branch", "mới"]);
    seen.told("nhánh mới");
}

#[test]
fn missing_folder_is_an_error() {
    assert!(watch(Path::new("C:/không/có/ở đây"), || false, || true, |_, _| {}).is_err());
}
