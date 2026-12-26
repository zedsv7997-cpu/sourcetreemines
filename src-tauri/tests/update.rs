//! Bản mới của app: chỉ số lớn hơn bản đang chạy mới được tính.

use treemine_lib::update::newer;

fn ask(latest: &str) -> Result<Option<String>, String> {
    newer(latest.as_bytes(), &"0.3.9".parse().unwrap()).map(|v| v.map(|v| v.to_string()))
}

#[test]
fn only_a_higher_version_is_offered() {
    assert_eq!(ask(r#"{"version":"0.3.10"}"#).unwrap().as_deref(), Some("0.3.10"), "so theo số, không theo chữ");
    assert_eq!(ask(r#"{"version":"0.3.9"}"#).unwrap(), None);
    assert_eq!(ask(r#"{"version":"0.3.8"}"#).unwrap(), None, "không quay về bản cũ");
}

#[test]
fn an_unreadable_answer_is_an_error() {
    for bad in ["", "<html>", "{}", r#"{"version":"../../x"}"#] {
        assert!(ask(bad).unwrap_err().starts_with("UPDATE_FAILED\t"), "{bad}");
    }
}
