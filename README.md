# TreeMine

Ứng dụng Git có giao diện cho Windows. Nút và menu là tiếng Anh như Sourcetree, câu giải thích và thông báo là tiếng Việt. Mỗi kho gắn với một tài khoản GitHub: chọn một lần, những lần sau không bị hỏi lại, máy có nhiều tài khoản cũng không lẫn.

![Phần History: sơ đồ nhánh, nội dung và khác biệt của một bản ghi](docs/anh/lich-su.png)

## Làm được gì

Mục Hướng dẫn trong menu Help giải thích từng nút. Dưới đây, trong ngoặc là tên trên nút hoặc tên gốc của Git.

- **Thêm kho (New tab):** sao chép kho về máy (clone), thêm kho đang có trên máy (add), tạo kho mới (create). Mỗi việc một trang như Sourcetree, tài khoản nằm ở tab Remote. Mỗi kho mở thành một tab.
- **Thay đổi (File Status):** chọn (stage) hoặc bỏ thay đổi theo một hay nhiều tệp, theo đoạn, theo từng dòng; ghi (commit) và sửa bản ghi cuối (amend); bỏ qua (ignore) hoặc thôi theo dõi tệp.
- **Xem tệp:** khác biệt theo từng dòng, hai bản của một ảnh đặt cạnh nhau, ai sửa từng dòng và ở bản ghi nào (blame).
- **Lịch sử (History):** sơ đồ nhánh, mỗi nhánh một màu; tìm bản ghi theo nội dung, tác giả hoặc mã. Chép (cherry-pick), hoàn tác (revert), đưa nhánh về một bản ghi cũ (reset), sắp xếp lại (rebase interactive) để đổi thứ tự, gộp, bỏ hoặc sửa nội dung bản ghi.
- **Nhánh và thẻ:** tạo, chuyển, đổi tên, gộp (merge), dời (rebase), xóa nhánh trên máy và trên GitHub; tạo và gửi thẻ (tag); chuyển sang một bản ghi cũ hoặc một thẻ (checkout).
- **GitHub hoặc máy chủ Git khác:** kiểm tra có gì mới (fetch), lấy về (pull), gửi lên (push), chọn được nơi, nhánh và cách gộp. Một kho nối được với nhiều nơi (remote). Gửi đè (force push) không ghi đè được bản ghi của người khác mà bạn chưa gộp.
- **Cất tạm (stash):** đặt được tên, xem được bên trong trước khi lấy ra.
- **Bản vá (patch):** lưu thay đổi hoặc bản ghi thành một tệp để gửi cho người khác, và áp dụng tệp nhận được.
- **Kho con (submodule):** thêm, mở, cập nhật, đổi địa chỉ, gỡ. Kho con đang khớp thì tự đi theo khi bạn chuyển nhánh, lấy về hay gộp.
- **Git LFS:** chọn loại tệp lớn cần cất riêng, lấy chúng về, dọn bản cũ trên máy.
- **Git-flow:** bắt đầu và kết thúc nhánh cho tính năng, bản phát hành, bản sửa gấp. Máy không cần có chương trình git-flow.
- **Xung đột và việc dở dang:** có thanh báo chỉ bước tiếp theo, lúc nào cũng hủy được. Tệp xung đột thì sửa tay hoặc lấy nguyên một bên ('Mine' hoặc 'Theirs').
- **Lỗi của Git:** lỗi hay gặp có lời giải thích tiếng Việt, kèm nguyên văn.
- **Phím tắt** như Sourcetree, ghi ngay trong menu. Trong kho có gì đổi thì app tự làm mới.

Chuột phải vào một kho để mở thư mục, cửa sổ lệnh, trang web của nó, gỡ nó khỏi danh sách hoặc xóa cả thư mục vào Thùng rác.

![New tab: danh sách kho trên máy và menu chuột phải của một kho](docs/anh/new-tab.png)

Việc có thể làm mất dữ liệu đều hỏi lại trước. Giao diện sáng hoặc tối theo Windows. Đổi giao diện, hoặc đổi cả câu chữ sang tiếng Anh, trong nút Settings.

![Phần File Status: chọn riêng một dòng trong một đoạn](docs/anh/chon-tung-dong.png)

Chưa có: xem danh sách kho trên GitHub, subtree, pull request, tự kiểm tra định kỳ, tự cập nhật, macOS và Linux.

## Tài khoản

Mới cài thì app chưa có tài khoản nào, và phải đăng nhập ít nhất một tài khoản GitHub hoặc GitLab rồi mới thêm được kho. Thêm và gỡ tài khoản ở New tab, tab Remote. Bạn đăng nhập trên trình duyệt, hoặc tự lấy một tài khoản GitHub có sẵn trong Windows. GitHub dùng được nhiều tài khoản, GitLab (gitlab.com) chỉ một. Gỡ tài khoản khỏi app thì Windows và các app khác vẫn giữ đăng nhập của nó.

Trước khi lấy về hoặc gửi lên, app kiểm tra tài khoản của kho còn đăng nhập trên máy không. Còn thì chạy luôn, không hỏi. Mất thì app báo rõ tên để bạn đăng nhập lại, Git không tự bật cửa sổ hỏi.

App không giữ mật khẩu hay token. Git Credential Manager, có sẵn trong Git cho Windows, giữ chúng trong kho mật khẩu của Windows. App chỉ ghi tên tài khoản vào cấu hình của từng kho, nên lệnh `git` trong cửa sổ lệnh cũng dùng đúng tài khoản đó.

## Bảo mật

- Kho tải về dạng ZIP có thể mang sẵn cài đặt Git và hook tự chạy chương trình, gửi code sang nơi khác hoặc làm lộ đăng nhập. App xem trước, kể cả trong kho con (submodule), có thì liệt kê ra và hỏi bạn có tin kho không, chưa tin thì chưa mở.
- App xem lại trước mọi thao tác. Tin rồi thì chỉ hỏi lại khi có cài đặt hoặc hook mới, hay hook đã đổi nội dung.
- Kho con lấy về cũng được xem trước như khi sao chép kho. Địa chỉ của nó là một thư mục thì app không mở, vì Git cũng chặn. Còn thay đổi chưa ghi, hay có bản ghi chưa nhánh nào giữ, thì app không gỡ và không chuyển kho con đi.
- Hook do chính Git LFS ghi vào kho thì app nhận ra và không hỏi, chỉ cần khác một chữ là hỏi.
- Ký tự ẩn làm đảo chiều chữ hiện thành mã như `[U+202E]`, để code bạn xem đúng là code sẽ chạy.
- Giới hạn: hook gọi sang file khác trong kho (ví dụ Husky) thì file đó đổi app không biết. Hook nằm trong kho mà bị thay ngay trong lúc lấy về thì vẫn có thể chạy ở chính lần đó. Nên chỉ tin kho của người bạn tin.
- Commit của người khác có thể chứa tệp mang tên dạng `\\máy\thư-mục`, hoặc tệp `.lfsconfig` trỏ tới một máy như vậy. Git chép ra đĩa thì Windows gửi thông tin đăng nhập của bạn tới máy đó. App xem trước khi sao chép, lấy về, chuyển nhánh, gộp, áp dụng bản vá hay lấy lại bản cất tạm, gặp thì dừng lại và nói rõ. Git ở cửa sổ lệnh thì không chặn.
- Địa chỉ kho có kèm mật khẩu hoặc token thì app không sao chép và không thêm, vì Git sẽ lưu nó thành chữ thường trên máy.

## Cài đặt

Tải bộ cài ở [Releases](https://github.com/zedsv7997-cpu/sourcetreemine/releases/latest). Máy cần có [Git cho Windows](https://git-scm.com) để app chạy được. Bộ cài chưa ký số nên Windows có thể cảnh báo, khi đó bấm More info rồi Run anyway.

Muốn tự build thì cần thêm:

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
