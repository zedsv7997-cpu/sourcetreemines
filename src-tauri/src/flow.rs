//! Git-flow: đặt tên nhánh theo loại việc, và gộp theo một thứ tự định sẵn khi xong. Cài đặt ghi giống chương trình git-flow để
//! dùng xen kẽ với nó được. Git cho Windows bản mới không còn kèm chương trình đó nên app tự làm bằng lệnh Git thường.

use crate::{git::git, ops, read, trust::Again};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::Path};

type Done = Result<(), String>;

/// Tên hai nhánh chính, và phần đứng đầu tên của từng loại nhánh và của thẻ.
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Flow {
    pub production: String,
    pub develop: String,
    pub feature: String,
    pub release: String,
    pub hotfix: String,
    pub tag: String,
}

#[derive(Deserialize)]
pub struct Mark {
    pub name: String,
    pub message: String,
}

/// Nhánh `branch` đã xong. `production` có khi đó là bản phát hành hoặc bản vá gấp, `tag` là thẻ gắn vào đó.
#[derive(Deserialize)]
pub struct Finish {
    pub branch: String,
    pub production: Option<String>,
    pub develop: String,
    pub rebase: bool,
    pub tag: Option<Mark>,
    pub delete: bool,
}

/// Chưa bật thì không có.
pub fn flow(repo: &Path) -> Result<Option<Flow>, String> {
    let out = git(repo).read_only().args(["config", "-z", "--get-regexp", r"^gitflow\."]).run()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let all: HashMap<_, _> = text.split('\0').filter_map(|entry| entry.split_once('\n')).collect();
    let get = |key: &str| all.get(&*format!("gitflow.{key}")).map(|value| value.to_string());
    let read = || {
        Some(Flow {
            production: get("branch.master")?,
            develop: get("branch.develop")?,
            feature: get("prefix.feature")?,
            release: get("prefix.release")?,
            hotfix: get("prefix.hotfix")?,
            tag: get("prefix.versiontag").unwrap_or_default(),
        })
    };
    Ok(read())
}

/// Chưa có nhánh `develop` thì lấy ở remote, không có nữa thì tách ra từ nhánh chính, rồi chuyển sang đó.
pub fn init(repo: &Path, flow: &Flow, again: Again) -> Done {
    let Flow { production, develop, feature, release, hotfix, tag } = flow;
    [production, develop, feature, release, hotfix].into_iter().try_for_each(|name| ops::check_name(name))?;
    if tag.starts_with('-') {
        return Err(format!("BAD_NAME\t{tag}"));
    }
    let start = git(repo).read_only().args(["rev-parse", "--verify", &format!("refs/heads/{production}")]).ok()?;
    let branches = read::branches(repo)?;
    if !branches.iter().any(|b| !b.remote && b.name == *develop) {
        match branches.iter().find(|b| b.remote && b.name.split_once('/').is_some_and(|(_, name)| name == develop)) {
            Some(b) => ops::checkout(repo, &b.name, true)?,
            None => ops::create_branch(repo, develop, start.trim_end())?,
        }
        again()?;
    }
    // Hai loại nhánh sau app không dùng, nhưng thiếu chúng thì chương trình git-flow coi là chưa bật.
    let settings = [
        ("branch.master", production),
        ("branch.develop", develop),
        ("prefix.feature", feature),
        ("prefix.release", release),
        ("prefix.hotfix", hotfix),
        ("prefix.versiontag", tag),
        ("prefix.bugfix", &"bugfix/".into()),
        ("prefix.support", &"support/".into()),
    ];
    settings.iter().try_for_each(|(key, value)| git(repo).args(["config", &format!("gitflow.{key}"), value]).ok().map(drop))
}

/// `rev` đã có hết các commit của nhánh `branch`. Không có `rev` thì coi như chưa.
fn inside(repo: &Path, branch: &str, rev: &str) -> Result<bool, String> {
    Ok(git(repo).read_only().args(["merge-base", "--is-ancestor", &format!("refs/heads/{branch}"), rev]).run()?.code == 0)
}

/// Đã gộp rồi thì Git không làm gì.
fn merge(repo: &Path, branch: &str, into: &str, how: &str, again: Again) -> Done {
    ops::checkout(repo, into, false)?;
    again()?;
    let from = ops::branch_ref(repo, branch)?;
    ops::check_trees(repo, [&from])?;
    // Người dùng có thể đã đặt để Git gộp mà không ghi commit.
    git(repo).no_graph().args(["merge", "--no-edit", "--commit", "--no-squash", how, &from]).ok()?;
    again()
}

/// Dừng giữa chừng vì xung đột thì sửa xong gọi lại, những bước đã xong được bỏ qua. Cuối cùng đứng ở `develop`.
pub fn finish(repo: &Path, how: &Finish, again: Again) -> Done {
    let Finish { branch, develop, .. } = how;
    for name in how.production.iter().chain([develop]) {
        let lacks = format!("refs/heads/{name}..{name}@{{upstream}}");
        // Chưa gắn với nhánh nào ở remote thì lệnh này báo lỗi.
        let count = git(repo).read_only().args(["rev-list", "--count", &lacks, "--"]).run()?;
        if count.code == 0 && count.stdout != b"0\n" {
            return Err(format!("FLOW_BEHIND\t{name}"));
        }
    }
    let tag = how.tag.as_ref().filter(|tag| !inside(repo, branch, &format!("refs/tags/{}", tag.name)).unwrap_or_default());
    if tag.is_some_and(|tag| read::tags(repo).is_ok_and(|all| all.iter().any(|t| t.name == tag.name))) {
        return Err(format!("fatal: tag '{}' already exists", tag.unwrap().name));
    }
    let stopped = |e: String| if e.contains("CONFLICT") { format!("FLOW_STOPPED\t{branch}") } else { e };
    if let Some(production) = &how.production {
        merge(repo, branch, production, "--no-ff", again).map_err(stopped)?;
        if let Some(tag) = tag {
            let id = git(repo).read_only().args(["rev-parse", &format!("refs/heads/{production}")]).ok()?;
            ops::create_tag(repo, &tag.name, id.trim_end(), &tag.message)?;
        }
        merge(repo, production, develop, "--no-ff", again).map_err(stopped)?;
    } else {
        if how.rebase {
            ops::checkout(repo, branch, false)?;
            again()?;
            ops::rebase(repo, develop).map_err(stopped)?;
            again()?;
        }
        // Như git-flow: một commit thì đặt thẳng lên `develop`.
        let new = format!("refs/heads/{develop}..refs/heads/{branch}");
        let one = git(repo).read_only().args(["rev-list", "--count", &new, "--"]).ok()? == "1\n";
        merge(repo, branch, develop, if one { "--ff" } else { "--no-ff" }, again).map_err(stopped)?;
    }
    // Mọi commit của nó đã nằm trong `develop`.
    if how.delete { ops::delete_branch(repo, branch) } else { Ok(()) }
}
