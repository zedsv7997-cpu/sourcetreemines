# Thiết kế: app Git thay SourceTree

Trạng thái: chờ duyệt. Ngày: 2026-12-23.

Ký hiệu: **[Bạn chốt]** là điều bạn đã quyết; **[Đề xuất]** là tôi tự chọn, bạn sửa được.

## 1. Vì sao làm

SourceTree hay lỗi account. Đã kiểm trên máy: có 2 tài khoản GitHub được lưu, nhưng không repo nào ghi rõ dùng tài khoản nào, nên Git phải hỏi lại; chọn nhầm thì GitHub báo "Repository not found".

App này là công cụ Git có giao diện, chạy trên Windows, cho một người dùng. Điểm khác SourceTree: **mỗi repo gắn với một tài khoản, chọn một lần, app không có đăng nhập riêng.**

## 2. Mục tiêu

- Fetch/pull/push cả 4 repo đang dùng mà không bị hỏi tài khoản lại.
- Làm được việc Git hằng ngày mà không cần mở SourceTree.

**Coi là thất bại nếu:** app tự giữ mật khẩu/token, tự có hệ thống đăng nhập riêng, hoặc làm mất thay đổi chưa commit mà không hỏi.

## 3. Phạm vi bản đầu

| Nhóm | Có |
|---|---|
| Repo | Thêm thư mục có sẵn, clone từ URL, gỡ khỏi danh sách (không xóa file) |
| Tài khoản | Chọn tài khoản cho từng repo, thêm tài khoản mới |
| Thay đổi | Danh sách file, diff, stage/unstage theo file, bỏ thay đổi, commit, amend |
| Lịch sử | Danh sách commit có sơ đồ nhánh, nhãn nhánh/tag, xem file và diff của từng commit |
| Nhánh | Tạo, chuyển, merge vào nhánh hiện tại, reset về một commit |
| Mạng | Fetch, pull, push |
| Stash | Tạo, xem danh sách, apply, pop, xóa |
| Xung đột | Hiện file xung đột, mở file, đánh dấu đã xử lý, hủy merge |

Hai mục tôi thêm so với danh sách đã nói trong chat **[Đề xuất]**: *clone* (lỗi tài khoản xảy ra ngay ở bước này) và *xử lý xung đột* (merge/pull sẽ gặp).

**Chưa làm:** stage từng đoạn/từng dòng, force push, xóa nhánh, tạo tag, rebase, cherry-pick, revert, submodule, LFS, git-flow, Mercurial, pull request, tự fetch định kỳ, tự cập nhật app, macOS/Linux.

## 4. Các cách đã cân nhắc

**Khung app — [Bạn chốt] Tauri.**

- Tauri: nhẹ, máy đã đủ công cụ build, một dự án khác cũng dùng Tauri.
- Electron: dễ sửa hơn nhưng nặng.
- WPF: thuần Windows nhưng phải cài thêm .NET SDK và tự vẽ sơ đồ nhánh.

**Phần lõi Git — [Bạn chốt] gọi Git đang cài trên máy.**

- Git trên máy: có bản vá bảo mật thì chỉ cập nhật Git, app giữ nguyên.
- Đóng gói MinGit: không cần cài Git, nhưng nặng thêm khoảng 50 MB và phải cập nhật app theo Git.
- libgit2: app phải tự đăng nhập và giữ token.
- gitoxide: chưa có push, chuyển nhánh, merge, stash.

## 5. Giao diện

Bố cục theo SourceTree để không phải học lại. Chữ tiếng Việt, giữ nguyên thuật ngữ Git (commit, push, stash…) **[Đề xuất]**. Màu sáng/tối theo Windows **[Đề xuất]**.

```
┌──────────────────────────────────────────────────────────────────────┐
│ [cua-hang-web ▾]   Fetch  Pull ↓2  Push ↑1  Stash    👤 zedsv7997-cpu │
├───────────────┬──────────────────────────────────────────────────────┤
│ THAY ĐỔI (5)  │ ●   main  origin/main  Sửa màn hình chào    10:21    │
│ LỊCH SỬ       │ ●─╮ Merge nhánh fix-ui                      09:58    │
│               │ │ ● fix-ui  Đổi màu nút                     09:40    │
│ NHÁNH         │ ●─╯ Thêm trang cài đặt                      hôm qua  │
│  ✓ main       ├──────────────────────┬───────────────────────────────┤
│    fix-ui     │ M app/src/main.tsx   │ @@ -10,3 +10,4 @@             │
│ REMOTE        │ A app/src/hello.tsx  │ -  const a = 1                │
│  origin/main  │                      │ +  const a = 2                │
│ STASH (1)     │                      │ +  const b = 3                │
└───────────────┴──────────────────────┴───────────────────────────────┘
```

Màn hình **Thay đổi**: bên trái là "Đã stage" và "Chưa stage", bên phải là diff, dưới cùng là ô nội dung commit, ô chọn Amend và nút Commit.

## 6. Tài khoản

Áp dụng cho remote `https://github.com/...`. Remote SSH hoặc máy chủ khác thì để Git xử lý như bình thường.

1. Mở repo: nếu chưa có `credential.https://github.com.username` và URL không chứa sẵn tên tài khoản, hiện "Chưa chọn tài khoản". Bấm Fetch/Pull/Push sẽ mở hộp chọn trước.
2. Hộp chọn lấy danh sách từ `git credential-manager github list`. Nút "Thêm tài khoản" chạy `git credential-manager github login --web`, đăng nhập diễn ra trên trình duyệt.
3. Chọn xong, app thử `git -c credential.https://github.com.username=<tên> ls-remote <remote>` ở chế độ không hỏi. **Thành công mới lưu**; thất bại thì hiện lỗi và để chọn lại.
4. Lưu bằng `git config --local credential.https://github.com.username <tên>`, nên terminal cũng dùng đúng tài khoản.
5. Clone: chọn tài khoản ngay trong hộp clone, chạy `git clone -c credential.https://github.com.username=<tên> -- <url>`; Git tự lưu lựa chọn vào repo mới.

Token do Git Credential Manager giữ trong kho mật khẩu Windows. App không đọc, không ghi, không hiện token.

## 7. Cấu trúc

```
app/          React + TypeScript + Vite + Tailwind (giống một dự án khác) [Đề xuất]
src-tauri/    Rust
  git.rs        chạy git.exe: thư mục, tham số, stdin; trả stdout/stderr/mã thoát
  parse.rs      đọc kết quả status, log, danh sách nhánh, stash
  accounts.rs   mục 6
  repos.rs      danh sách repo đã thêm (file JSON, chỉ chứa đường dẫn)
  commands.rs   các lệnh giao diện được gọi
```

- Giao diện chỉ gọi được các hành động có tên (`commit`, `push`…), không gửi được lệnh Git tùy ý.
- Tên nhánh, URL bắt đầu bằng `-` bị từ chối; đường dẫn file truyền qua stdin, không ghép vào dòng lệnh.
- Diff và nội dung commit luôn hiện dạng chữ thuần, không dựng thành HTML.
- Mỗi repo chỉ chạy một thao tác ghi tại một thời điểm; trong lúc chạy các nút bị khóa.
- Làm mới khi cửa sổ được chọn lại và sau mỗi thao tác. Không theo dõi file liên tục.

## 8. Hành vi cần đúng

- **Diff:** file nhị phân chỉ báo "file nhị phân"; diff quá 5.000 dòng thì cắt và báo rõ.
- **Lịch sử:** tải 500 commit mỗi lần. Diff của commit merge so với cha thứ nhất.
- **Pull:** theo cấu hình Git trên máy (hiện là merge).
- **Push:** nhánh chưa có upstream thì tạo cùng tên trên remote. Bị từ chối thì báo cần pull trước.
- **Amend:** cảnh báo nếu commit cuối đã được push.
- **Stash:** đặt được tên; có ô chọn gồm cả file chưa được Git theo dõi, mặc định bật.
- **Hỏi xác nhận, có ghi tên file/nhánh, trước khi:** bỏ thay đổi, reset hard, xóa stash. File chưa được Git theo dõi khi bỏ sẽ bị xóa hẳn, hộp thoại nói rõ điều đó.
- **Đang merge dở:** hiện thanh báo với nút "Hủy merge"; xử lý hết xung đột thì commit để kết thúc. Stash pop bị xung đột thì chỉ hiện file xung đột, stash vẫn còn.
- **Lỗi:** hiện nguyên văn thông báo của Git. Riêng "Repository not found" thì thêm gợi ý đổi tài khoản.
- **Thao tác mạng:** có nút Hủy.
- **Không tìm thấy Git:** hiện màn hình báo cần cài Git.
- **Repo chưa có commit nào:** mở được và commit lần đầu được.

## 9. Kiểm thử

- Rust: test với Git thật trên repo tạm; dùng bare repo trên đĩa làm remote để thử push, pull, push bị từ chối, merge xung đột, stash.
- TypeScript: test thuật toán xếp nhánh của sơ đồ.
- Tài khoản: kiểm tay trên 4 repo thật, chỉ dùng thao tác đọc (fetch, ls-remote).

**Xong khi:**

1. Thêm 4 repo, chọn tài khoản, fetch cả 4 không hiện hộp đăng nhập.
2. Chọn nhầm tài khoản thì app báo lỗi và không lưu.
3. Sau khi chọn trong app, `git fetch` ở terminal cũng không hỏi.
4. Mọi mục ở phần 3 chạy được và test qua.
5. Tên file và nội dung commit tiếng Việt hiện đúng.
6. Sơ đồ nhánh của một repo thật khớp với `git log --graph`.
7. Bộ cài build được, cài và mở được trên máy này.

## 10. Việc chuẩn bị: tạo lại repo này

Repo `sourcetreemine` đang dùng SHA-256, nhiều khả năng không push lên GitHub được. Trước khi viết code:

1. Kiểm lại là repo vẫn chưa có commit và stash nào. Nếu có thì dừng và hỏi.
2. Xóa `.git`, tạo lại bằng `git init -b main --object-format=sha1`, thêm lại remote `origin` như cũ.
3. Gắn tài khoản `zedsv7997-cpu`.

File trong thư mục không bị đụng tới. Trong lúc làm, tôi commit trên máy theo từng bước; **chỉ push khi bạn bảo** **[Đề xuất]**.

## 11. Để người làm tự quyết

Thư viện giao diện nhỏ, icon, phím tắt, kích thước cửa sổ, cách chia component, tên app (tạm gọi SourceTreeMine).
