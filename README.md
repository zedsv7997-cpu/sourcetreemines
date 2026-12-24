# TreeMine

Ứng dụng Git có giao diện cho Windows, mặc định tiếng Việt. Mỗi kho gắn với một tài khoản GitHub: chọn một lần, những lần sau không bị hỏi lại, máy có nhiều tài khoản cũng không lẫn.

![Phần Lịch sử: sơ đồ nhánh, nội dung và khác biệt của một bản ghi](docs/anh/lich-su.png)

## Làm được gì

Tên nút là tiếng Anh như Sourcetree, câu chữ là tiếng Việt. Mục Hướng dẫn trong menu Help giải thích từng nút. Dưới đây, trong ngoặc là tên trên nút hoặc tên gốc của Git.

- **Thay đổi (File Status):** chọn (stage) hoặc bỏ thay đổi theo tệp, theo đoạn, theo từng dòng; ghi (commit) và sửa bản ghi cuối (amend).
- **Lịch sử (History):** sơ đồ nhánh, mỗi nhánh một màu. Chép (cherry-pick), hoàn tác (revert), đưa nhánh về một bản ghi cũ (reset), sắp xếp lại (rebase interactive) để đổi thứ tự, gộp, bỏ hoặc sửa nội dung bản ghi.
- **Nhánh và thẻ:** tạo, chuyển, gộp (merge), dời (rebase), xóa nhánh trên máy và trên GitHub; tạo và gửi thẻ (tag).
- **GitHub hoặc máy chủ Git khác:** kiểm tra có gì mới (fetch), lấy về (pull), gửi lên (push). Gửi đè (force push) không ghi đè được bản ghi của người khác mà bạn chưa gộp.
- **Cất tạm (stash):** đặt được tên, xem được bên trong trước khi lấy ra.
- **Xung đột và việc dở dang:** có thanh báo chỉ bước tiếp theo, lúc nào cũng hủy được.
- **Lỗi của Git:** lỗi hay gặp có lời giải thích tiếng Việt, kèm nguyên văn.

Việc có thể làm mất dữ liệu đều hỏi lại trước. Giao diện sáng hoặc tối theo Windows. Đổi giao diện hoặc sang tiếng Anh trong nút Settings.

![Phần Thay đổi: chọn riêng một dòng trong một đoạn](docs/anh/chon-tung-dong.png)

Chưa có: submodule, LFS, pull request, tự kiểm tra định kỳ, tự cập nhật, macOS và Linux.

## Tài khoản

Mới cài thì app chưa có tài khoản nào, và phải đăng nhập ít nhất một tài khoản GitHub hoặc GitLab rồi mới thêm được kho. Bạn đăng nhập trên trình duyệt, hoặc tự lấy một tài khoản GitHub có sẵn trong Windows. GitHub dùng được nhiều tài khoản, GitLab (gitlab.com) chỉ một. Gỡ tài khoản khỏi app thì Windows và các app khác vẫn giữ đăng nhập của nó.

Trước khi lấy về hoặc gửi lên, app kiểm tra tài khoản của kho còn đăng nhập trên máy không. Còn thì chạy luôn, không hỏi. Mất thì app báo rõ tên để bạn đăng nhập lại, Git không tự bật cửa sổ hỏi.

App không giữ mật khẩu hay token. Git Credential Manager, có sẵn trong Git cho Windows, giữ chúng trong kho mật khẩu của Windows. App chỉ ghi tên tài khoản vào cấu hình của từng kho, nên lệnh `git` trong cửa sổ lệnh cũng dùng đúng tài khoản đó.

## Bảo mật

- Kho tải về dạng ZIP có thể mang sẵn cài đặt Git và hook tự chạy chương trình, gửi code sang nơi khác hoặc làm lộ đăng nhập. App xem trước, kể cả trong kho con (submodule), có thì liệt kê ra và hỏi bạn có tin kho không, chưa tin thì chưa mở.
- App xem lại trước mọi thao tác. Tin rồi thì chỉ hỏi lại khi có cài đặt hoặc hook mới, hay hook đã đổi nội dung.
- App không đụng tới kho con: chuyển nhánh hay lấy về thì kho con giữ nguyên, muốn cập nhật thì dùng `git submodule update`.
- Ký tự ẩn làm đảo chiều chữ hiện thành mã như `[U+202E]`, để code bạn xem đúng là code sẽ chạy.
- Giới hạn: hook gọi sang file khác trong kho (ví dụ Husky) thì file đó đổi app không biết. Hook nằm trong kho mà bị thay ngay trong lúc lấy về thì vẫn có thể chạy ở chính lần đó. Nên chỉ tin kho của người bạn tin.
- Địa chỉ kho có kèm mật khẩu hoặc token thì app không sao chép, vì Git sẽ lưu nó thành chữ thường trên máy.

## Cài đặt

Chưa có bản cài sẵn để tải, cần tự build. Máy cần có:

- [Git cho Windows](https://git-scm.com), để app chạy được
- [Node.js](https://nodejs.org) 24.15 trở lên
- [Rust](https://rustup.rs) và Visual Studio Build Tools, phần C++
- Tauri CLI: `cargo install tauri-cli --locked --version "^2"`

Rồi chạy ở thư mục gốc của kho:

```powershell
cd app
npm ci
cd ..
cargo tauri build
```

Bộ cài nằm trong `src-tauri/target/release/bundle/nsis/`.

## Phát triển

| Việc | Lệnh | Chạy ở |
|---|---|---|
| Mở bản thử | `cargo tauri dev` | thư mục gốc |
| Test giao diện | `npm test` | `app/` |
| Test phần Git, chạy với Git thật | `cargo test` | `src-tauri/` |

`cargo test` cần giao diện đã được build, bằng `npm run build` trong `app/`.

Giao diện viết bằng React và TypeScript, phần gọi Git viết bằng Rust trên Tauri 2. Phạm vi, hành vi và lý do của từng lựa chọn nằm trong [bản thiết kế](docs/superpowers/specs/2026-12-23-git-gui-design.md).
