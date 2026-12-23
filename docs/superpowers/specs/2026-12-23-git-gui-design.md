# Thiết kế: app Git thay SourceTree

Trạng thái: đã duyệt bản đầu. Đợt 2 (cùng ngày) thêm phần Git còn thiếu và vẽ lại giao diện bằng shadcn theo yêu cầu của bạn. Đợt 3 (cùng ngày) thêm stage từng dòng, rebase interactive và hai thứ tiếng **[Bạn chốt]**. Đợt 4 (cùng ngày) thay toàn bộ giao diện vì bạn thấy bản đợt 2 xấu; bạn chọn từ ba bản vẽ thử.

Ký hiệu: **[Bạn chốt]** là điều bạn đã quyết; **[Đề xuất]** là tôi tự chọn, bạn sửa được.

## 1. Vì sao làm

SourceTree hay lỗi account. Đã kiểm trên máy: có 2 tài khoản GitHub được lưu, nhưng không repo nào ghi rõ dùng tài khoản nào, nên Git phải hỏi lại; chọn nhầm thì GitHub báo "Repository not found".

App này là công cụ Git có giao diện, chạy trên Windows, cho một người dùng. Điểm khác SourceTree: **mỗi repo gắn với một tài khoản, chọn một lần, app không có đăng nhập riêng.**

## 2. Mục tiêu

- Fetch/pull/push cả 4 repo đang dùng mà không bị hỏi tài khoản lại.
- Làm được việc Git hằng ngày mà không cần mở SourceTree.

**Coi là thất bại nếu:** app tự giữ mật khẩu/token, tự có hệ thống đăng nhập riêng, hoặc làm mất thay đổi chưa commit mà không hỏi.

## 3. Phạm vi

| Nhóm | Có |
|---|---|
| Repo | Thêm thư mục có sẵn, clone từ URL, gỡ khỏi danh sách (không xóa file) |
| Tài khoản | Chọn tài khoản cho từng repo, thêm tài khoản mới |
| Thay đổi | Danh sách file, diff, stage/bỏ stage/bỏ thay đổi theo file, **theo từng đoạn và từng dòng**, commit, amend |
| Lịch sử | Sơ đồ nhánh, nhãn nhánh/tag, file và diff của từng commit, **cherry-pick, revert**, reset về một commit, **rebase interactive: đổi thứ tự, gộp, bỏ, sửa nội dung commit** |
| Nhánh | Tạo, chuyển, merge, **rebase, xóa (trên máy và trên remote), bấm vào nhánh để nhảy tới commit của nó** |
| Tag | **Tạo, push, xóa trên máy, bấm để nhảy tới commit** |
| Mạng | Fetch, pull, push, **force push** |
| Stash | Tạo, **xem nội dung**, apply, pop, xóa |
| Đang làm dở | Merge: xử lý xung đột, commit hoặc hủy. **Rebase, cherry-pick, revert: tiếp tục, bỏ qua commit, hủy** |
| Khung | **Kéo giãn được, app nhớ kích thước** |
| Ngôn ngữ | **Tiếng Việt hoặc tiếng Anh, đổi trong app** |

Chữ đậm là phần thêm ở đợt 2 và 3. Push tag và xóa tag trên máy là tôi thêm **[Đề xuất]**: tạo tag mà không push hay sửa sai được thì chưa dùng được.

**Chưa làm:** submodule, LFS, git-flow, Mercurial, pull request, tự fetch định kỳ, tự cập nhật app, macOS/Linux.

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

Dùng shadcn (kiểu Mira, nền Base UI) **[Bạn chốt shadcn]**. Sáng/tối theo Windows.

**Hai thứ tiếng [Bạn chốt]:** mỗi lúc cả app chỉ dùng một thứ tiếng, đổi ở cuối menu tên repo, mặc định tiếng Việt. Bản tiếng Việt dịch cả thuật ngữ Git (commit là "bản ghi", stage là "chọn", push là "gửi lên"…). Những thứ app không dịch được: nguyên văn lỗi của Git và GitHub, nội dung do Git tự đặt như "Merge branch …", hộp chọn thư mục của Windows và cửa sổ đăng nhập GitHub.

**Pull và push nói rõ nơi lấy, nơi gửi [Bạn chốt]:** nút ghi "Lấy từ GitHub", "Gửi lên GitHub", các câu khác cũng gọi tên GitHub. Repo có địa chỉ nào không ở github.com thì ghi "máy chủ".

**Ý chính [Bạn chốt]: kiểu "Than chì". Khung không có màu, chỉ nhánh và phần thêm, xóa, cảnh báo mới có màu.** Hai hướng bị loại: giống ứng dụng có sẵn của Windows 11, và giống vở ô ly.

- **Màu nhánh** tính từ tên nên mở lại vẫn như cũ; `main` luôn trắng trên nền tối, đen trên nền sáng. Có 7 màu, hai nhánh chỉ chung màu khi đã hết màu trống, nên thêm nhánh mới có thể làm một nhánh khác đổi màu. Màu này dùng cho đường trong sơ đồ, chấm ở cột nhánh, nhãn commit, và vạch trên cùng cửa sổ (theo nhánh đang đứng). Nút chính, ô đánh dấu và dòng đang chọn chỉ dùng trắng, đen, xám.
- **Phông:** Mona Sans và JetBrains Mono, đủ dấu tiếng Việt, đóng gói kèm app.
- **Thanh trên** gộp thanh tiêu đề với thanh công cụ: repo và nhánh ở trái, Thay đổi/Lịch sử ở giữa (thiếu chỗ thì lùi sang trái), các nút mạng và nút cửa sổ ở phải. Cửa sổ hẹp thì Kiểm tra và Cất tạm chỉ còn hình, hẹp nữa thì bỏ tên nhánh vì cột trái cũng có.
- **Cột trái** chỉ có nhánh, tag, stash; tài khoản nằm dưới cùng.
- **Lịch sử:** danh sách chiếm hết chiều cao; nội dung, file và diff của commit nằm bên phải. Hôm nay ghi giờ, trong tuần ghi thứ, cũ hơn ghi ngày, rê chuột thì thấy đủ. Nhánh trên remote ở cùng commit với nhánh cùng tên trên máy thì chung một nhãn, có hình đám mây.
- **File** hiện tên trước, thư mục mờ phía sau, cuối dòng ghi Mới/Sửa/Xóa bằng chữ.
- **Diff** có số dòng, ẩn phần đầu kỹ thuật của Git, mỗi đoạn có nút riêng.

```
┌ cua-hang-game ⌄  ● fix-ui   ( Thay đổi 3 │ Lịch sử )   Kiểm tra  Lấy từ GitHub 2  Gửi lên GitHub 1 ⌄  Cất tạm   ─ □ ✕ ┐
├───────────────┬────────────────────────────┬──────────────────────────────────────────────────────────────────────────┤
│ Nhánh       + │ Đã chọn 1      Bỏ chọn hết │ main.ts  app/src                                 Bỏ thay đổi…  Chọn tệp  │
│ ● fix-ui      │ ☑ main.ts  app/src     Sửa │ Dòng 10–14  function start()                        Bỏ đoạn…  Chọn đoạn  │
│ ● main        │ Chưa chọn 2       Chọn hết │   10 10     const a = 5                                                  │
│ Trên GitHub   │ ☐ ghi chú.md  thư mục  Sửa │ ▌ 11    −   const b = 2                                                  │
│ ● origin/main │ ☐ [id].ts  app/src     Mới │ ▌    11 +   const b = 3                                                  │
│ Thẻ           ├────────────────────────────┤                                                                          │
│ Cất tạm       │ Nội dung bản ghi           │                                                                          │
│ tai-khoan-gh… │ ☐ Sửa bản ghi cuối  [Ghi…] │                                                                          │
└───────────────┴────────────────────────────┴──────────────────────────────────────────────────────────────────────────┘
```

## 6. Tài khoản

Áp dụng cho remote `https://github.com/...` và `https://gitlab.com/...`. Remote SSH hoặc máy chủ khác thì để Git xử lý như bình thường.

**Phải có ít nhất một tài khoản còn đăng nhập mới thêm được repo [Bạn chốt]**, kể cả repo không có remote; GitHub hay GitLab đều được. Có rồi thì không hỏi lại. Repo đã có trong danh sách vẫn mở bình thường.

**App chỉ biết tài khoản người dùng tự thêm [Bạn chốt].** Bản đầu tự liệt kê mọi tài khoản Windows đang giữ, người dùng thấy như app tự ý thêm. Không chọn cách xóa đăng nhập khỏi Windows vì Git ở terminal và SourceTree dùng chung.

1. Danh sách tài khoản nằm trong `repos.json`, chỉ có tên, lúc đầu trống. Mở repo: nếu URL không chứa sẵn tên tài khoản, và `credential.https://github.com.username` chưa có hoặc là tên chưa thêm vào app, hiện "Chọn tài khoản". Bấm Fetch/Pull/Push sẽ mở hộp chọn trước.
2. Thêm tài khoản: đăng nhập trên trình duyệt (`git credential-manager github login --web`), hoặc bấm "Lấy từ Windows" rồi chọn (`git credential-manager github list`). Đăng nhập trúng tài khoản Windows đã có thì app mời chọn nó, không tự thêm. Gỡ thì chỉ gỡ tên khỏi app.
3. Chọn xong, app thử `git -c credential.https://github.com.username=<tên> ls-remote <remote>` ở chế độ không hỏi. **Thành công mới lưu**; thất bại thì hiện lỗi và để chọn lại.
4. Lưu bằng `git config --local credential.https://github.com.username <tên>`, nên terminal cũng dùng đúng tài khoản.
5. Clone: chọn tài khoản ngay trong hộp clone, chạy `git clone -c credential.https://github.com.username=<tên> -- <url>`; Git tự lưu lựa chọn vào repo mới.
6. Trước mỗi thao tác mạng, app xem tài khoản của repo còn trong `git credential-manager github list` không. Còn thì chạy luôn; mất thì không gọi Git mà mở hộp chọn, nói rõ tên, đăng nhập lại xong thì làm tiếp.
7. Mọi lệnh mạng chạy với `credential.https://github.com.interactive=never`, gitlab.com cũng vậy: máy chủ từ chối đăng nhập đã lưu thì báo lỗi một lần, không bật cửa sổ hỏi. Máy chủ khác vẫn hỏi như thường.

8. **GitLab:** Git Credential Manager không có lệnh đăng nhập và liệt kê cho GitLab, và lưu mọi tài khoản đăng nhập bằng trình duyệt dưới một tên chung (`oauth2`). Nên cả máy chỉ có một tài khoản GitLab, repo không phải chọn. Đăng nhập là `git credential fill | git credential approve`, kiểm tra là `git credential fill >/dev/null`, chạy trong một alias tạm để token không đi qua app. Repo có cả remote GitHub lẫn GitLab thì cần cả hai. URL ghi sẵn tên người dùng GitLab (`https://ten@gitlab.com/…`) chưa dùng được với cách này, app báo lỗi chứ không hỏi lặp lại.

Token do Git Credential Manager giữ trong kho mật khẩu Windows. App không đọc, không ghi, không hiện token.

## 7. Cấu trúc

```
app/src/      React + TypeScript + Vite + Tailwind + shadcn
  App.tsx       trạng thái, làm mới, chạy từng thao tác
  actions.ts    các thao tác Git, menu và hộp xác nhận của chúng
  text.ts       toàn bộ chữ của app ở hai thứ tiếng, lời giải thích cho lỗi hay gặp
  Rearrange.tsx hộp rebase interactive
  graph.ts      xếp làn, màu theo nhánh
  diff.ts       đọc diff thành từng đoạn có số dòng
src-tauri/src/  Rust
  git.rs        chạy git.exe: thư mục, tham số, stdin; trả stdout/stderr/mã thoát
  read.rs       đọc: status, log, nhánh, tag, stash, diff
  patch.rs      cắt diff thành từng đoạn, hoặc chỉ vài dòng của đoạn, để stage riêng
  ops.rs        ghi: stage, commit, nhánh, merge, rebase, stash, push…
  accounts.rs   mục 6
  repos.rs      danh sách repo, tài khoản, repo đã tin (file JSON, không có mật khẩu hay token)
  trust.rs      tìm cài đặt và hook đáng ngờ trong repo, chặn mọi lệnh khi chưa được tin
  lib.rs        các lệnh giao diện được gọi
```

- App tên là TreeMine. Tên tạm lúc đầu là SourceTreeMine, đổi vì gần giống Sourcetree của Atlassian. Mã định danh vẫn là `vn.sourcetreemine.desktop`, vì thư mục dữ liệu đặt theo mã này: đổi là mất danh sách repo đã thêm.
- Giao diện chỉ gọi được các hành động có tên (`commit`, `push`…), không gửi được lệnh Git tùy ý.
- Tên nhánh, tên remote, URL bắt đầu bằng `-` bị từ chối; đường dẫn file truyền qua stdin, không ghép vào dòng lệnh.
- Diff và nội dung commit luôn hiện dạng chữ thuần, không dựng thành HTML.
- **Repo cài bẫy:** `.git/config` và hook của người khác (repo tải dạng ZIP) có thể chạy chương trình ngay ở `git status`. Mọi lệnh đụng tới repo nhận kiểu `Trusted` (`lib.rs`), kiểu này xem lại repo ngay trước khi lệnh chạy, vì chuyển nhánh hay pull cũng làm cấu hình đổi (`include`, `includeIf`, hook nằm trong repo). Việc xem chỉ dùng `git config`, `git rev-parse`, `git ls-files`, `git hash-object --no-filters` là những lệnh không chạy gì theo cấu hình. Có gì đáng ngờ thì lệnh báo `UNTRUSTED` và giao diện hiện màn hình hỏi. App nhớ đúng danh sách người dùng đã thấy, kể cả mã nội dung của hook, khác đi là hỏi lại. Các lệnh của một đợt làm mới dùng chung một lần xem, thêm khoảng 80 ms. Không chọn cách tự tắt các cài đặt đó vì sẽ hỏng repo dùng hook hay LFS thật.
- Đáng ngờ gồm: cài đặt chứa lệnh, chương trình hoặc file cấu hình khác; đổi hướng địa chỉ (`insteadOf`, `proxy`); đường dẫn sang máy khác (Windows gửi thông tin đăng nhập tới đó); remote là thư mục đi kèm repo (gửi lên thì Git chạy hook của thư mục đó); `core.worktree` trỏ ra ngoài; và mọi thứ đó trong submodule. `uploadpack.packObjectsHook` không tính, vì Git bỏ qua khóa này trong cấu hình của repo.
- **Chưa chặn được:** file mà hook gọi tới (Husky, npm) bị đổi, và hook trong repo bị thay ngay trong lệnh pull rồi chạy ở chính lệnh đó.
- Cửa sổ lệnh: PowerShell gọi bằng đường dẫn đầy đủ vì `start` tìm trong repo trước; Windows Terminal nhận repo qua thư mục đang đứng vì nó hiểu `;` trong tham số là lệnh mới.
- URL có mật khẩu hoặc token bị từ chối khi clone, vì Git lưu nguyên vào `.git/config`.
- Giao diện chỉ có đúng các quyền cửa sổ nó dùng (`capabilities/main.json`), không dùng bộ `core:default`.
- Lỗi do phần Rust tự báo là một mã (`DETACHED`, `CHANGED`…), giao diện dịch ra chữ.
- Mỗi repo chỉ chạy một thao tác ghi tại một thời điểm; trong lúc chạy các nút bị khóa.
- Làm mới khi cửa sổ được chọn lại, sau mỗi thao tác và khi bấm F5. Không theo dõi file liên tục.
- Trên Windows, riêng việc mở `git.exe` đã mất khoảng 60 ms, nên mỗi lần đọc chỉ gọi Git một lần và các lần đọc của một đợt làm mới chạy cùng lúc.

## 8. Hành vi cần đúng

- **Diff:** file nhị phân chỉ báo "file nhị phân"; diff quá 5.000 dòng thì cắt và báo rõ.
- **Lịch sử:** tải 500 commit mỗi lần. Diff của commit merge so với cha thứ nhất.
- **Pull:** theo cấu hình Git trên máy (hiện là merge).
- **Push:** nhánh chưa có upstream thì tạo cùng tên trên remote. Bị từ chối thì báo cần pull trước.
- **Amend:** cảnh báo nếu commit cuối đã được push. Commit cuối đổi (chuyển nhánh, pull…) hoặc có thao tác đang dở thì tự tắt, chỉ giữ nội dung người dùng tự gõ.
- **Stash:** đặt được tên; có ô chọn gồm cả file chưa được Git theo dõi, mặc định bật.
- **Từng đoạn:** nếu file đã đổi so với lúc hiện diff thì báo và không làm gì. Không có nút theo đoạn cho file mới, file đổi tên, file nhị phân, file xung đột, và đoạn bị cắt không hiện hết.
- **Từng dòng:** bấm, kéo hoặc Shift+bấm trên các dòng thay đổi của một đoạn thì nút của đoạn đó chỉ làm với các dòng này. Chỗ nào có nút theo đoạn thì chọn được dòng.
- **Rebase interactive:** từ commit được bấm tới đầu nhánh. Không làm khi có commit merge ở giữa, khi còn thay đổi chưa commit, hoặc khi nhánh đã đổi từ lúc mở hộp. Có commit đã push thì báo trước là phải force push. Gặp xung đột thì xử lý như rebase thường, hủy thì về như cũ.
- **Xóa nhánh:** hộp xác nhận ghi số commit chỉ có trên nhánh đó, tức là sẽ mất.
- **Force push:** dùng `--force-with-lease --force-if-includes`, nên không ghi đè được commit của người khác mà bạn chưa gộp.
- **Cherry-pick, revert một commit merge:** tính theo cha thứ nhất, giống phần diff.
- **Hỏi xác nhận, có ghi tên file/nhánh, trước khi:** bỏ thay đổi, reset hard, xóa stash, xóa nhánh/tag, rebase, force push, hủy thao tác đang dở. File chưa được Git theo dõi khi bỏ sẽ bị xóa hẳn, hộp thoại nói rõ điều đó.
- **Đang làm dở:** hiện thanh báo nói rõ bước tiếp theo. Merge: xử lý hết xung đột thì commit để kết thúc. Rebase, cherry-pick, revert: bấm Tiếp tục, app dùng lại nội dung commit cũ. Stash pop bị xung đột thì chỉ hiện file xung đột, stash vẫn còn.
- **Lỗi:** lỗi hay gặp thì giải thích bằng tiếng đang dùng, nguyên văn của Git nằm ngay bên dưới; lỗi khác hiện thẳng nguyên văn. Riêng lỗi do sai tài khoản thì nói rõ là không có quyền và có nút đổi tài khoản. Dừng vì xung đột thì thanh báo thay cho câu của Git.
- **Thao tác mạng:** có nút Hủy.
- **Không tìm thấy Git:** hiện màn hình báo cần cài Git.
- **Repo chưa có commit nào:** mở được và commit lần đầu được.

## 9. Kiểm thử

- Rust: test với Git thật trên repo tạm; chạy lại với biến môi trường `GIT_DEFAULT_HASH=sha256` để thử trên repo SHA-256; dùng bare repo trên đĩa làm remote để thử push, pull, push bị từ chối, merge xung đột, stash.
- TypeScript: test thuật toán xếp nhánh, màu nhánh, đọc diff, và các luồng chính trên giao diện với Git giả. Có test chặn chữ của thứ tiếng này lẫn vào thứ tiếng kia.
- App thật: script bấm chuột qua các luồng trên repo mẫu và bản clone, sáng và tối.
- Tài khoản: kiểm tay trên 4 repo thật, chỉ dùng thao tác đọc (fetch, ls-remote).

**Xong khi:**

1. Thêm 4 repo, chọn tài khoản, fetch cả 4 không hiện hộp đăng nhập.
2. Chọn nhầm tài khoản thì app báo lỗi và không lưu.
3. Sau khi chọn trong app, `git fetch` ở terminal cũng không hỏi.
4. Mọi mục ở phần 3 chạy được và test qua.
5. Tên file và nội dung commit tiếng Việt hiện đúng.
6. Sơ đồ nhánh của một repo thật khớp với `git log --graph`.
7. Bộ cài build được, cài và mở được trên máy này.

## 10. Repo này dùng SHA-256

Repo `sourcetreemine` trên GitHub được tạo theo SHA-256, nên repo trên máy cũng phải là SHA-256 thì mới push được. Lúc đầu tôi đoán ngược lại và tạo lại repo trên máy bằng SHA-1; lần push thật đầu tiên bị GitHub từ chối, sau đó đã chuyển về SHA-256 và giữ nguyên mọi commit. App chạy được với cả hai kiểu.

Trong lúc làm, tôi commit trên máy theo từng bước; **chỉ push khi bạn bảo** **[Đề xuất]**.

## 11. Để người làm tự quyết

Thư viện giao diện nhỏ, icon, phím tắt, kích thước cửa sổ, cách chia component.
