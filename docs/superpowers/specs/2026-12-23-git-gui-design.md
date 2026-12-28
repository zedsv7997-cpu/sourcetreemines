# Thiết kế: app Git thay SourceTree

Trạng thái: đã duyệt bản đầu. Đợt 2 (cùng ngày) thêm phần Git còn thiếu và vẽ lại giao diện bằng shadcn theo yêu cầu của bạn. Đợt 3 (cùng ngày) thêm stage từng dòng, rebase interactive và hai thứ tiếng **[Bạn chốt]**. Đợt 4 (cùng ngày) thay toàn bộ giao diện vì bạn thấy bản đợt 2 xấu; bạn chọn từ ba bản vẽ thử. Đợt 5 (24/12) thêm những việc hằng ngày Sourcetree có mà app còn thiếu: remote, hộp Push, Pull, Fetch, chọn nhiều file, lấy nguyên một bên khi xung đột, đổi tên nhánh, chuyển sang một commit hoặc tag, blame, so sánh ảnh, phím tắt, tự làm mới. Đợt 6 (cùng ngày) thêm patch, submodule, Git LFS, Git-flow.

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
| Thay đổi | Danh sách file, diff, stage/bỏ stage/bỏ thay đổi theo file, **theo từng đoạn và từng dòng**, commit, amend. **Chọn nhiều file; bỏ qua, thôi theo dõi, mở, hiện trong Explorer** |
| Xem file | **So sánh hai bản của ảnh; blame: ai sửa từng dòng, ở commit nào** |
| Lịch sử | Sơ đồ nhánh, nhãn nhánh/tag, file và diff của từng commit, **cherry-pick, revert, chuyển sang một commit**, reset về một commit, **rebase interactive: đổi thứ tự, gộp, bỏ, sửa nội dung commit** |
| Nhánh | Tạo, chuyển, merge, **đổi tên, rebase, xóa (trên máy và trên remote), bấm vào nhánh để nhảy tới commit của nó** |
| Tag | **Tạo, push, xóa trên máy, chuyển sang, bấm để nhảy tới commit** |
| Mạng | Fetch, pull, push, **chọn remote, nhánh và cách gộp, force push; thêm, sửa, bỏ remote** |
| Stash | Tạo, **xem nội dung**, apply, pop, xóa |
| Patch | **Tạo từ thay đổi hoặc từ commit; áp dụng vào file, vào index, hoặc nhập như commit** |
| Submodule | **Thêm, mở, cập nhật, đổi địa chỉ, gỡ; đi theo khi repo ngoài sang commit khác** |
| Git LFS | **Bật cho repo, chọn loại file, lấy về, dọn bản cũ** |
| Git-flow | **Bật cho repo, bắt đầu và kết thúc feature, release, hotfix** |
| Đang làm dở | Merge: xử lý xung đột, **lấy nguyên một bên**, commit hoặc hủy. **Rebase, cherry-pick, revert: tiếp tục, bỏ qua commit, hủy** |
| Khung | **Kéo giãn được, app nhớ kích thước; phím tắt; tự làm mới khi file đổi** |
| Ngôn ngữ | **Chỉ tiếng Anh** |
| Cập nhật app | **Mở app là hỏi bản mới, có thì hiện nút Update; hỏi lại bằng Check for updates trong menu Help** |

Chữ đậm là phần thêm từ đợt 2. Push tag và xóa tag trên máy là tôi thêm **[Đề xuất]**: tạo tag mà không push hay sửa sai được thì chưa dùng được.

**Chưa làm:** subtree, Mercurial, pull request, tự fetch định kỳ, macOS/Linux.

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

**Chỉ tiếng Anh [Bạn chốt 26/12, thay cho hai thứ tiếng trước đó]:** mọi chỗ bấm được (nút, menu, cột trái) mang tên như Sourcetree **[Bạn chốt]**, câu chữ và bộ cài cũng là tiếng Anh.

**Bảng Hướng dẫn [Bạn chốt]:** không giải thích nút bằng chú thích khi rê chuột, mà gom hết vào một bảng, mở trong menu Help. Rê chuột chỉ còn hiện tên của nút chỉ có hình, đường dẫn và tên bị cắt.

**Ý chính [Bạn chốt]: kiểu "Than chì". Khung không có màu, chỉ nhánh và phần thêm, xóa, cảnh báo mới có màu.** Hai hướng bị loại: giống ứng dụng có sẵn của Windows 11, và giống vở ô ly.

- **Màu nhánh** tính từ tên nên mở lại vẫn như cũ; `main` luôn trắng trên nền tối, đen trên nền sáng. Có 7 màu, hai nhánh chỉ chung màu khi đã hết màu trống, nên thêm nhánh mới có thể làm một nhánh khác đổi màu. Màu này dùng cho đường trong sơ đồ, ô vuông ở đầu nhãn nhánh, và vòng tròn của nhánh đang đứng. Nút chính, ô đánh dấu và dòng đang chọn chỉ dùng trắng, đen, xám.
- **Phông:** Segoe UI và Consolas có sẵn trong Windows, như Sourcetree.
- **Bố cục [Bạn chốt]:** y như Sourcetree 3.4 trên Windows, riêng màu giữ nguyên của app. Góc vuông, chữ 12px, dòng sát nhau. Chức năng Sourcetree có mà app chưa làm (Commit options, danh sách kho trên máy chủ…) thì không để nút giả.
- **Ba hàng trên cùng:** thanh menu File, Edit, View, Repository, Actions, Tools, Help rồi số phiên bản **[Bạn chốt]**; hàng tab; thanh công cụ có hình ở trên, chữ ở dưới. Force push nằm trong menu Repository.
- **Tab [Bạn chốt]:** giống Sourcetree, nút X, chuột giữa hoặc Ctrl+W chỉ đóng tab, repo vẫn còn trong danh sách để mở lại. Chuột phải vào repo (tab hoặc danh sách) có Open, Show in Explorer, View Remote, Open in Terminal, Delete như Sourcetree. Delete hỏi: chỉ gỡ khỏi danh sách, hoặc xóa cả thư mục trên máy **[Bạn chốt]**; xóa thì đưa vào Thùng rác của Windows, và từ chối ổ đĩa hay thư mục cá nhân. Tab giữ nguyên chỗ khi chuyển repo, đóng tab đang mở thì sang tab bên phải. Nút + mở New tab: trang Local repositories có ô tìm, nhánh và số tệp thay đổi của từng repo, bấm đúp để mở; thanh công cụ lúc đó là năm tab Local, Remote, Clone, Add, Create như Sourcetree, mỗi tab một trang, không bật hộp. Remote là nơi xem, thêm, gỡ tài khoản, chưa liệt kê kho trên máy chủ. Các ô Name, Local Folder và Repository Type của Sourcetree thì bỏ, vì app chưa có tên riêng hay thư mục cho kho. Không có tab nào, hoặc chưa có repo nào, thì app mở ở trang này.
- **Cột trái** có File Status, History, Search ở trên, rồi tới ô lọc, nhánh, tag, remote, stash, submodule nếu có; lần đầu chỉ mở nhóm nhánh. Nhánh đang đứng in đậm, có vòng tròn; mỗi remote là một nhóm con có menu riêng; tài khoản nằm dưới cùng.
- **File Status:** ngăn Staged ở trên, Unstaged ở dưới, kéo được vạch chia. Đầu dòng là biểu tượng thêm, sửa, xóa, tiếp theo là đường dẫn đầy đủ, cuối dòng có nút + hoặc − để stage, bỏ stage; bỏ thay đổi nằm trong menu chuột phải. Ctrl, Shift, Ctrl+A chọn nhiều tệp trong một ngăn, nút Selected và menu chuột phải làm với mọi tệp đang chọn. Trên cùng có cách xếp và ô lọc, đang lọc thì các nút All chỉ làm với tệp đang thấy. Khung ghi nằm ngang phía dưới, có tên người ghi và ô gửi lên ngay sau khi ghi.
- **History:** danh sách ở trên với các cột Graph, Description, Date, Author, Commit; cửa sổ hẹp thì ẩn bớt. Lọc được theo nhánh đang đứng, nhánh trên remote, xếp theo ngày hoặc theo nhánh. Có thay đổi thì dòng đầu là Uncommitted changes. Nội dung, file và diff của commit nằm bên dưới. Mỗi nhánh một nhãn, quá hai thì gom sau dấu …
- **Diff** có số dòng, ẩn phần đầu kỹ thuật của Git, mỗi đoạn có nút riêng.
- **Phím tắt** lấy theo menu của Sourcetree 3.4, ghi ở bên phải từng mục. Phím của việc app chưa làm được thì không gán cho việc khác. Đang mở hộp, mở menu hay đang chạy thao tác thì phím không có tác dụng.

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◆ File  Edit  View  Repository  Actions  Tools  Help  v0.3.5                                                ─ □ ✕    │
│ [ cua-hang-game ✕ ][ web ][ New tab ] + ⌄                                                                            │
│ Commit 3   Pull 2  Push 1  Fetch   Branch  Merge   Stash   Discard  Tag  Git-flow   Remote  Terminal Explorer Settings│
├──────────────────────┬───────────────────────────────────────────────────────────────────────────────────────────────┤
│ WORKSPACE            │ [Pending files, sorted by file status ⌄]                                        [Search     ] │
│    File Status       ├────────────────────────────────────────────────┬──────────────────────────────────────────────┤
│    History           │ Staged files (1 file)  [Unstage All][Selected] │ ✎ app/src/main.ts                        …   │
│    Search            │ ✎ app/src/main.ts                          [−] │ Hunk 1 : Lines 10-14       [Unstage hunk]    │
│ [Search          ]   │                                                │   10 10  │ const a = 5                       │
│ ⌄ BRANCHES           │                                                │ ▌ 11    −│ const b = 2                       │
│    ○ fix-ui          ├────────────────────────────────────────────────┤ ▌    11 +│ const b = 3                       │
│      main            │ Unstaged files (2 files)  [Stage All][Selected]│                                              │
│ › TAGS               │ ✎ thư mục/ghi chú.md                       [+] │                                              │
│ › REMOTES            │ ? app/src/[id].ts                          [+] │                                              │
│ › STASHES            ├────────────────────────────────────────────────┴──────────────────────────────────────────────┤
│                      │ Tên <email>                                                                                   │
│                      │ Nội dung bản ghi                                                                              │
│ tài khoản            │ ☐ Push changes immediately to origin/fix-ui   ☐ Amend latest commit                  [Commit] │
└──────────────────────┴───────────────────────────────────────────────────────────────────────────────────────────────┘
```

## 6. Tài khoản

Áp dụng cho remote `https://github.com/...` và `https://gitlab.com/...`. Remote SSH hoặc máy chủ khác thì để Git xử lý như bình thường.

**Phải có ít nhất một tài khoản còn đăng nhập mới thêm được repo [Bạn chốt]**, kể cả repo không có remote; GitHub hay GitLab đều được. Có rồi thì không hỏi lại. Repo đã có trong danh sách vẫn mở bình thường.

**App chỉ biết tài khoản người dùng tự thêm [Bạn chốt].** Bản đầu tự liệt kê mọi tài khoản Windows đang giữ, người dùng thấy như app tự ý thêm. Không chọn cách xóa đăng nhập khỏi Windows vì Git ở terminal và SourceTree dùng chung.

1. Danh sách tài khoản nằm trong `repos.json`, chỉ có tên và nickname, lúc đầu trống. Mở repo: nếu URL không chứa sẵn tên tài khoản, và `credential.https://github.com.username` chưa có hoặc là tên chưa thêm vào app, hiện "Chọn tài khoản". Bấm Fetch/Pull/Push sẽ mở hộp chọn trước.
2. Thêm tài khoản: đăng nhập trên trình duyệt (`git credential-manager github login --web`), hoặc bấm "Lấy từ Windows" rồi chọn (`git credential-manager github list`). Đăng nhập trúng tài khoản Windows đã có thì app mời chọn nó, không tự thêm. Gỡ thì chỉ gỡ tên khỏi app.
3. Chọn xong, app thử `git -c credential.https://github.com.username=<tên> ls-remote <remote>` ở chế độ không hỏi. **Thành công mới lưu**; thất bại thì hiện lỗi và để chọn lại.
4. Lưu bằng `git config --local credential.https://github.com.username <tên>`, nên terminal cũng dùng đúng tài khoản.
5. Clone: chọn tài khoản ngay trong trang Clone, chạy `git clone -c credential.https://github.com.username=<tên> -- <url>`; Git tự lưu lựa chọn vào repo mới.
6. Trước mỗi thao tác mạng, app xem tài khoản của repo còn trong `git credential-manager github list` không. Còn thì chạy luôn; mất thì không gọi Git mà mở hộp chọn, nói rõ tên, đăng nhập lại xong thì làm tiếp.
7. Mọi lệnh mạng chạy với `credential.https://github.com.interactive=never`, gitlab.com cũng vậy: máy chủ từ chối đăng nhập đã lưu thì báo lỗi một lần, không bật cửa sổ hỏi. Máy chủ khác vẫn hỏi như thường.

8. **GitLab:** Git Credential Manager không có lệnh đăng nhập và liệt kê cho GitLab, và lưu mọi tài khoản đăng nhập bằng trình duyệt dưới một tên chung (`oauth2`). Nên cả máy chỉ có một tài khoản GitLab, repo không phải chọn. Đăng nhập là `git credential fill | git credential approve`, kiểm tra là `git credential fill >/dev/null`, chạy trong một alias tạm để token không đi qua app. Repo có cả remote GitHub lẫn GitLab thì cần cả hai. URL ghi sẵn tên người dùng GitLab (`https://ten@gitlab.com/…`) chưa dùng được với cách này, app báo lỗi chứ không hỏi lặp lại.

**Nickname bắt buộc cho mỗi tài khoản GitHub [Bạn chốt]**, vì ai cũng đọc được tên và email trong commit đã push, và Gmail thật đã từng bị lộ như vậy.

1. Thêm tài khoản xong là hỏi nickname. Bỏ qua thì tài khoản vẫn trong danh sách nhưng chưa chọn được. Nickname không được là địa chỉ email.
2. Email đi cùng là địa chỉ ẩn của GitHub, `<số>+<tên>@users.noreply.github.com`; số hỏi từ `api.github.com/users/<tên>`, không cần đăng nhập. Tài khoản do công ty quản lý không có trang công khai thì bỏ phần số.
3. Cả hai nằm trong `repos.json` và được ghi vào `user.name`, `user.email` của từng repo lúc đặt nickname, chọn tài khoản hoặc clone, nên commit ở terminal cũng mang theo.
4. Lệnh nào tạo commit hoặc đưa commit lên thì phần Rust xem lại trước khi chạy (kiểu `Signed` trong lib.rs). Thiếu tài khoản hay nickname thì không chạy, giao diện hỏi xong rồi chạy lại đúng lệnh đó.
5. Remote GitHub dùng SSH, kể cả tên máy chủ tự đặt như `github-work`, cũng phải chọn tài khoản để biết là nickname nào, nhưng không thử kết nối. GitLab và máy chủ khác thì không áp dụng.
6. **Chốt lúc push [Bạn chốt: phải hết lộ hẳn]:** trước khi gửi, app đọc các commit chưa có ở remote nào và các thẻ sắp gửi (emails.rs). Còn email thật ở người viết, người ghi, người đặt thẻ hay dòng `Signed-off-by` thì không gửi, hiện danh sách để người dùng đánh dấu cái nào là của mình. Đây là chỗ bắt được commit làm trước khi có nickname, commit ở repo lúc chưa có remote, và commit cũ được amend hay rebase.
7. Cái được đánh dấu thì viết lại mọi commit chưa gửi ở mọi nhánh: đổi thẳng trong nội dung commit nên cây tệp, ngày giờ và index giữ nguyên, chỉ mã commit đổi và chữ ký cũ bị bỏ. Cái không đánh dấu là của người khác, app nhớ để khỏi hỏi lại.
8. Commit đã nằm trên GitHub thì app không đụng tới, vì sửa phải ghi đè lịch sử chung.

Token do Git Credential Manager giữ trong kho mật khẩu Windows. App không đọc, không ghi, không hiện token.

## 7. Cấu trúc

```
app/src/      React + TypeScript + Vite + Tailwind + shadcn
  App.tsx       trạng thái, làm mới, chạy từng thao tác
  actions.ts    các thao tác Git, menu và hộp xác nhận của chúng
  Start.tsx     New tab: danh sách repo trên máy
  text.ts       toàn bộ chữ của app, lời giải thích cho lỗi hay gặp
  Rearrange.tsx hộp rebase interactive
  Blame.tsx     hộp blame
  Patch.tsx, Submodules.tsx, Lfs.tsx, Flow.tsx  các hộp của từng phần đó
  graph.ts      xếp làn, màu theo nhánh
  diff.ts       đọc diff thành từng đoạn có số dòng
src-tauri/src/  Rust
  git.rs        chạy git.exe: thư mục, tham số, stdin; trả stdout/stderr/mã thoát
  read.rs       đọc: status, log, nhánh, tag, stash, diff
  patch.rs      cắt diff thành từng đoạn, hoặc chỉ vài dòng của đoạn, để stage riêng
  ops.rs        ghi: stage, commit, nhánh, merge, rebase, stash, push…
  patches.rs    tạo và áp dụng file patch
  submodules.rs submodule
  lfs.rs        Git LFS
  flow.rs       Git-flow
  accounts.rs   mục 6
  emails.rs     dò và đổi email thật trong commit chưa gửi
  repos.rs      danh sách repo, tài khoản, nickname, repo đã tin (file JSON, không có mật khẩu hay token)
  trust.rs      tìm cài đặt và hook đáng ngờ trong repo, chặn mọi lệnh khi chưa được tin
  watch.rs      báo khi file trong repo đổi
  lib.rs        các lệnh giao diện được gọi
```

- App tên là TreeMine. Tên tạm lúc đầu là SourceTreeMine, đổi vì gần giống Sourcetree của Atlassian. Mã định danh vẫn là `vn.sourcetreemine.desktop`, vì thư mục dữ liệu đặt theo mã này: đổi là mất danh sách repo đã thêm.
- Giao diện chỉ gọi được các hành động có tên (`commit`, `push`…), không gửi được lệnh Git tùy ý.
- Tên nhánh, tên remote, URL bắt đầu bằng `-` bị từ chối; đường dẫn file truyền qua stdin, không ghép vào dòng lệnh.
- Diff và nội dung commit luôn hiện dạng chữ thuần, không dựng thành HTML.
- **Repo cài bẫy:** `.git/config` và hook của người khác (repo tải dạng ZIP) có thể chạy chương trình ngay ở `git status`. Mọi lệnh đụng tới repo nhận kiểu `Trusted` (`lib.rs`), kiểu này xem lại repo ngay trước khi lệnh chạy, vì chuyển nhánh hay pull cũng làm cấu hình đổi (`include`, `includeIf`, hook nằm trong repo). Việc xem chỉ dùng `git config`, `git rev-parse`, `git ls-files`, `git cat-file --batch`, `git hash-object --no-filters` là những lệnh không chạy gì theo cấu hình. Các lệnh đó chạy với `GIT_NO_LAZY_FETCH=1`, không thì repo thiếu file làm `git ls-files` tự đi lấy về bằng `core.sshCommand` ghi trong repo. Có gì đáng ngờ thì lệnh báo `UNTRUSTED` và giao diện hiện màn hình hỏi. App nhớ những dòng người dùng đã thấy, kể cả mã nội dung của hook; có dòng nào mới là hỏi lại, bớt dòng thì thôi. Chỉ lưu mã SHA-256 của từng dòng, vì trong đó có thể có token. Các lệnh của một đợt làm mới dùng chung một lần xem, thêm khoảng 80 ms. Việc gồm nhiều lệnh Git (submodule đi theo, kết thúc nhánh Git-flow, nhập patch) thì xem lại sau mỗi lệnh đổi file, vì cài đặt có khi kèm một file nằm trong code. Giới hạn: một lệnh Git tự gọi lệnh con (rebase, dọn kho sau khi gộp) thì app không chen vào giữa được; chỉ gặp khi bạn đã tin một kho có `include` trỏ vào chính code của nó. Không chọn cách tự tắt các cài đặt đó vì sẽ hỏng repo dùng hook hay LFS thật.
- Đáng ngờ gồm: cài đặt chứa lệnh, chương trình hoặc file cấu hình khác; đổi hướng địa chỉ (`insteadOf`, `proxy`); đường dẫn sang máy khác (Windows gửi thông tin đăng nhập tới đó); remote hay địa chỉ LFS là thư mục đi kèm repo hoặc ở máy khác (gửi lên thì Git chạy hook của thư mục đó); remote gửi lên máy chủ khác với nơi lấy về; `core.worktree` trỏ ra ngoài; tắt `core.protectNTFS`; và mọi thứ đó trong submodule. Ngoài cấu hình còn có: rebase, cherry-pick dở dang có dòng `exec` hoặc `strategy` là đường dẫn; `.git/rebase-apply` thiếu dấu hiệu của cả rebase lẫn `git am`, vì khi đó Git áp dụng thẳng bản vá có sẵn trong đó; `.git/index` chứa tên mà Git không bao giờ tự ghi (`.git/config`, `../x`, `//máy/x`); `.git/remotes` và `.git/branches` đời cũ. `uploadpack.packObjectsHook` không tính, vì Git bỏ qua khóa này trong cấu hình của repo.
- Có những cài đặt trông vô hại nhưng Git ghép giá trị vào lệnh khác, đã thử và chạy được chương trình thật: nhóm `remotes.*`, `pull.twohead` là đường dẫn, `rebase.instructionFormat`, `extensions.partialClone`, bảng mã `i18n.*` khác UTF-8. Thêm `core.unsetenvvars` (gỡ các biến app đặt), `core.disambiguate` (đổi mã viết tắt trong danh sách rebase sang commit khác), `fetch.bundleURI`, `submodule.*.gitdir`, `format.signatureFile` (chép một file trên máy, như khóa SSH, vào cuối patch), `promisor.acceptFromServerUrl` (máy chủ tự thêm được remote, kể cả đường dẫn mạng) và `lfs.storage` (LFS tự xóa file cũ trong thư mục con `tmp` ở đó, ngay khi app xem trạng thái). `.git/lfs` hay `.git/lfs/tmp` là đường nối thì cũng mất file như vậy, nên cũng hỏi. Git hoặc Git LFS có bản mới thì soát lại theo danh sách của `git help --config` và `git lfs help config`.
- **Hỏi hai bước khi repo dẫn sang nơi khác:** `include`, `core.worktree`, `extensions.refStorage`, `commondir`, `objects/info/alternates` trỏ sang máy khác thì lệnh Git nào cũng đụng tới, kể cả `git rev-parse`. Nên `trust.rs` tự tìm `.git` và tự đọc những chỗ đó trước (file cấu hình thì nhờ `git config --file` đứng ngoài repo). Người dùng tin rồi mới chạy Git trong repo để xem phần còn lại. Repo lồng bên trong mà `.git` dẫn sang máy khác thì từ chối ngay lúc thêm, vì xem từng thư mục ở mọi lệnh thì quá chậm.
- **Submodule do app tự lo, không để Git tự làm:** mọi lệnh khác chạy với `submodule.recurse=false`, Fetch và Pull có `--no-recurse-submodules`, vì địa chỉ và commit của submodule do người khác viết. App clone từng cái như clone một repo: không tới máy khác bằng đường dẫn mạng (Git có chặn `file://` nhưng vẫn đi theo `//máy/x`), không lấy từ thư mục, xem commit rồi mới chép ra đĩa. Kho của submodule được gộp vào `.git/modules` như Git làm. Thao tác nào đổi commit đang đứng thì xong việc app đưa theo những submodule đang mở mà trước đó đứng đúng commit repo ngoài ghi, cái nào người dùng để khác đi thì giữ nguyên. Commit chưa nhánh nào giữ thì không bỏ lại. Submodule ghi `update = none` thì chỉ mở khi được chỉ đích danh.
- Merge, rebase và push vẫn mở kho của submodule đang đóng trong `.git/modules`, nên cổng xem cả những kho đó. Thư mục trong đó lồng tới 50 lớp thì không mở repo, vì đi hết mất hàng chục giây ở mỗi lệnh. Riêng Push giữ `push.recurseSubmodules=check` của người dùng, vì đó là lời nhắc chứ không chạy gì. `git switch` luôn có `-q`, không thì chuyển xong Git chạy `git status` trong submodule của nhánh mới trước khi app kịp xem.
- **Patch của người khác:** Git hỏi tới từng file rồi mới xét tên, kể cả khi chỉ xem thử, nên tên dạng `\\máy\x` làm lộ đăng nhập ngay lúc đó. App tự đọc mọi dòng mà Git lấy tên ra từ đó, cả trong thư đã mã hóa (`git mailinfo`), gặp thì báo `FAR_PATCH`. Patch đụng tới `.lfsconfig` cũng bị từ chối. Không khớp một chỗ thì không file nào đổi.
- **Hook của Git LFS:** git-lfs tự ghi bốn hook vào repo ngay khi clone. Nội dung giống từng chữ với bản của git-lfs thì cổng không hỏi. App bật LFS không dùng `--force` như Sourcetree, để không đè lên hook người dùng tự viết. Chỉ xem danh sách thì không ghi gì vào repo. Ảnh do LFS giữ thì đọc từ `.git/lfs/objects`, không chạy LFS.
- **Git-flow:** Git cho Windows không còn kèm chương trình git-flow nên app gộp, gắn thẻ và xóa nhánh bằng lệnh thường; cài đặt `gitflow.*` ghi đủ để chương trình đó dùng lại được.
- Lệnh không gắn với repo nào chạy từ thư mục Windows, vì app có thể được mở từ trong một repo cài bẫy.
- Ký tự đảo chiều chữ (U+202A–202E, U+2066–2069) hiện thành mã trong diff, hộp xác nhận và màn hình hỏi, để code không hiện ra khác với thứ sẽ chạy.
- **Chưa chặn được:** file mà hook gọi tới (Husky, npm) bị đổi, và hook trong repo bị thay ngay trong lệnh pull rồi chạy ở chính lệnh đó. Repo tải về cố ý có hai file `.pack` cùng chứa một mã mà nội dung khác nhau thì Git có thể chép ra đĩa cây khác với cây app đã xem, vì Git đọc mà không đối chiếu mã.
- **Đường sang máy khác nằm trong commit của người khác:** Git trên Windows hỏi tới file tên dạng `\\máy\x` rồi mới từ chối tên. LFS thì tới nơi ghi trong `.lfsconfig` để lấy file, đọc cả file được `include` và giải mã địa chỉ như `%2F`. Cả hai làm máy đó nhận thông tin đăng nhập Windows, đã đo bằng kết nối thật. Nên thao tác nào đưa commit xuống đĩa (clone, pull, checkout, merge, rebase, cherry-pick, revert, reset, stash apply, làm tiếp hay hủy việc đang dở) cũng xem commit trước, gặp thì báo `FAR_PATH`. Cổng xem thêm commit đang đứng, `.lfsconfig` trên đĩa và trong index, và những commit mà việc đang dở sắp chép ra. Chỉ tên ở ngoài cùng mới tới được máy khác, và Git trên Windows vốn không chép được tên như vậy, nên chặn không làm hỏng repo thật. Riêng LFS đặt trên ổ mạng và khai trong `.lfsconfig` thì app không dùng được. App cũng không xem diff, ảnh, blame của tên như vậy. Các thao tác đó và việc xem trước chạy với `core.commitGraph=false`: Git tin file `commit-graph` hơn chính commit, mà file đó trong repo tải về có thể ghi một cây khác.
- **Clone và Pull làm hai bước** để xem được commit vừa lấy về: `git clone --no-checkout` rồi `git checkout`; `git fetch` rồi `git merge FETCH_HEAD` hoặc `git rebase --onto FETCH_HEAD`. Những gì `git pull` tự lo (`pull.ff`, `pull.autoStash`, bỏ commit mà remote đã bỏ) thì app làm lại, các test về việc này đã chạy qua cả `git pull` thật.
- Ảnh hiện bằng thẻ `<img>` từ `blob:`, nên SVG không chạy được mã và không gọi ra ngoài.
- Cửa sổ lệnh: PowerShell gọi bằng đường dẫn đầy đủ vì `start` tìm trong repo trước; Windows Terminal nhận repo qua thư mục đang đứng vì nó hiểu `;` trong tham số là lệnh mới.
- URL có mật khẩu hoặc token bị từ chối khi clone và khi thêm remote, vì Git lưu nguyên vào `.git/config`. Remote có sẵn mà địa chỉ kèm mật khẩu thì hiện ra không có phần đó.
- Mở file bằng VS Code hoặc Notepad, không bằng chương trình mặc định vì `.js`, `.bat` sẽ chạy. File hay `.gitignore` là đường nối, hoặc nằm trong thư mục nối, thì không mở và không ghi.
- Giao diện chỉ có đúng các quyền cửa sổ nó dùng (`capabilities/main.json`), không dùng bộ `core:default`.
- **Cập nhật app [Bạn chốt: repo này công khai, bấm mới cài]:** bộ cài và `latest.json` nằm ở nhánh `releases`, đưa lên bằng `release.mjs`. Tên bộ cài có số phiên bản **[Bạn chốt]**, nên link tải trong README đổi theo từng bản. Nhánh đó chỉ giữ một commit, để bộ cài cũ không làm nặng repo. Bộ cài không có chữ ký **[Bạn chốt: không giữ khóa]**, nên ai chiếm được tài khoản GitHub thì đưa được bộ cài lạ tới mọi người dùng. App chỉ tải từ đúng nhánh đó, qua HTTPS, và chỉ nhận số phiên bản lớn hơn bản đang chạy. Không dùng plugin updater của Tauri vì nó bắt buộc có chữ ký. Bản 0.3.5 trở về trước còn đòi chữ ký, nên chỉ tự lên được 0.3.6, bản cuối cùng có ký.
- Lỗi do phần Rust tự báo là một mã (`DETACHED`, `CHANGED`…), giao diện dịch ra chữ.
- Mỗi repo chỉ chạy một thao tác ghi tại một thời điểm; trong lúc chạy các nút bị khóa.
- Làm mới khi file trong repo đổi, khi cửa sổ được chọn lại, sau mỗi thao tác và khi bấm F5. Theo dõi bằng `ReadDirectoryChangesW`, gom các thay đổi cách nhau dưới 0,3 giây, đổi liên tục thì 2 giây một lần. Trong `.git` chỉ tính index, cấu hình, nhánh và thao tác đang dở, vì chính các lệnh xem của Git cũng ghi file tạm vào đó. File bị `.gitignore` bỏ qua thì không tính. Cửa sổ đang thu nhỏ thì đợi mở lại. Ổ mạng không báo được thay đổi thì còn F5.
- Trên Windows, riêng việc mở `git.exe` đã mất khoảng 60 ms, nên mỗi lần đọc chỉ gọi Git một lần và các lần đọc của một đợt làm mới chạy cùng lúc.

## 8. Hành vi cần đúng

- **Diff:** file nhị phân chỉ báo "file nhị phân"; diff quá 5.000 dòng thì cắt và báo rõ.
- **Ảnh:** hai bản cạnh nhau, có kích thước và dung lượng, mỗi bản tới 20 MB. Đang xung đột thì hai bản là 'Mine' và 'Theirs'. SVG có cả hình lẫn diff chữ.
- **Blame:** mở từ file đang thay đổi hoặc file trong một commit, tính tới commit đó. Dòng chưa commit ghi là Uncommitted changes. Bấm đúp thì tới commit của dòng. File quá dài thì cắt và báo rõ. Tên người viết chỉ lấy 200 byte đầu, vì nó lặp lại ở từng dòng.
- **Lịch sử:** tải 500 commit mỗi lần, chỉ vẽ những dòng đang thấy. Search tìm trong toàn bộ lịch sử, kể cả phần chưa tải. Diff của commit merge so với cha thứ nhất. Một commit nén còn vài trăm KB mang được hàng trăm MB, nên nội dung quá 64 KB, tên hay email quá 4 KB thì cắt và báo rõ. Cả danh sách có hơn 4 MB nội dung dài thì những commit dài tiếp theo chỉ còn 4 KB. Commit bị cắt thì không rebase interactive và không nằm trong Recent commit messages, còn nội dung quá 64 KB thì không Amend, để phần bị cắt không mất khi ghi lại. Tên stash cắt ở 4 KB; nội dung merge dở quá 64 KB thì ô ghi commit để trống.
- **Pull:** hộp chọn remote, nhánh và cách gộp; chọn sẵn nơi Git đã gắn, đánh dấu sẵn Rebase nếu Git trên máy cài như vậy. Hai bên không có commit chung thì chỉ cách làm.
- **Push:** hộp chọn remote và các nhánh; đánh dấu sẵn nhánh đang đứng, tới đúng nơi Git đã gắn cho nó, chưa gắn thì cùng tên. Sẽ vào một nhánh có sẵn khác tên (tách nhánh bằng `git checkout -b feat origin/main`) thì hộp nói rõ. Nhánh đang theo dõi một nơi khác thì không tự đổi sang nơi vừa gửi. Bị từ chối thì báo cần pull trước. Ô "Push changes immediately" gửi thẳng nhánh đang đứng, không mở hộp.
- **Fetch:** mọi remote hoặc một remote; prune, lấy mọi tag, ghi đè tag trên máy đều tắt sẵn.
- **Repo chưa có remote:** bấm Push, Pull hay Fetch thì hỏi địa chỉ trước, thêm xong làm tiếp.
- **Đứng ở một commit hoặc tag:** báo trước là sẽ không ở nhánh nào. Rời đi mà bỏ lại commit không nhánh hay tag nào giữ thì hỏi, kèm số commit.
- **Lấy nguyên một bên khi xung đột:** hộp hỏi nói 'Mine' và 'Theirs' là gì, vì khi rebase hai bên đổi chỗ. Bên được lấy không có file thì file bị xóa, tên file đó được đánh dấu.
- **Amend:** cảnh báo nếu commit cuối đã được push. Commit cuối đổi (chuyển nhánh, pull…) hoặc có thao tác đang dở thì tự tắt, chỉ giữ nội dung người dùng tự gõ.
- **Stash:** đặt được tên; có ô chọn gồm cả file chưa được Git theo dõi, mặc định bật.
- **Từng đoạn:** nếu file đã đổi so với lúc hiện diff thì báo và không làm gì. Không có nút theo đoạn cho file mới, file đổi tên, file nhị phân, file xung đột, và đoạn bị cắt không hiện hết.
- **Từng dòng:** bấm, kéo hoặc Shift+bấm trên các dòng thay đổi của một đoạn thì nút của đoạn đó chỉ làm với các dòng này. Chỗ nào có nút theo đoạn thì chọn được dòng.
- **Rebase interactive:** từ commit được bấm tới đầu nhánh. Không làm khi có commit merge ở giữa, khi còn thay đổi chưa commit, hoặc khi nhánh đã đổi từ lúc mở hộp. Có commit đã push thì báo trước là phải force push. Gặp xung đột thì xử lý như rebase thường, hủy thì về như cũ.
- **Submodule:** Clone đánh dấu sẵn Recurse submodules. Gỡ thì còn phải commit; trong đó còn thay đổi hoặc có commit mới thì Git từ chối, app nói rõ. Vừa thêm mà chưa commit thì gỡ được ngay, repo trở lại như chưa thêm. Cập nhật tất cả mà một cái hỏng thì vẫn làm những cái còn lại.
- **Git LFS:** repo nối với nhiều remote thì phải chọn lấy ở đâu. Dọn thì chỉ bỏ bản mà remote cũng có (`--verify-remote`). File do LFS giữ chỉ stage hoặc bỏ được nguyên file, vì lấy vài dòng của phần chữ thay cho nó thì hỏng file. Ảnh thì vẫn hiện hai bản, bản chưa lấy về máy thì nói rõ.
- **Git-flow:** kết thúc feature là gộp vào nhánh phát triển; release và hotfix thì gộp vào nhánh chính, gắn thẻ, rồi gộp nhánh chính vào nhánh phát triển. Hộp ghi trước các bước sẽ làm. Còn thay đổi chưa commit, nhánh sắp gộp vào đang sau remote, hoặc thẻ trùng tên thì dừng trước khi làm gì. Dừng vì xung đột thì xử lý xong kết thúc lần nữa, bước đã xong được bỏ qua.
- **Xóa nhánh:** hộp xác nhận ghi số commit chỉ có trên nhánh đó, tức là sẽ mất.
- **Force push:** dùng `--force-with-lease --force-if-includes`, nên không ghi đè được commit của người khác mà bạn chưa gộp. Hai bên khác tên thì Git không làm được phần sau, chỉ còn chặn commit chưa lấy về. Hộp xác nhận liệt kê các commit sẽ mất, hỏi thẳng Git chứ không dựa vào phần lịch sử đang hiện.
- **Cherry-pick, revert một commit merge:** tính theo cha thứ nhất, giống phần diff.
- **Hỏi xác nhận, có ghi tên file/nhánh, trước khi:** bỏ thay đổi, lấy nguyên một bên, thôi theo dõi, reset hard, xóa stash, xóa nhánh/tag, bỏ remote, rebase, force push, hủy thao tác đang dở. File chưa được Git theo dõi khi bỏ sẽ bị xóa hẳn, hộp thoại nói rõ điều đó. Không bỏ thay đổi trong repo lồng bên trong hoặc trong thư mục nối (junction) sang chỗ khác.
- **Đang làm dở:** hiện thanh báo nói rõ bước tiếp theo. Merge: xử lý hết xung đột thì commit để kết thúc. Rebase, cherry-pick, revert: bấm Tiếp tục, app dùng lại nội dung commit cũ. Stash pop bị xung đột thì chỉ hiện file xung đột, stash vẫn còn.
- **Lỗi:** lỗi hay gặp thì giải thích bằng tiếng đang dùng, nguyên văn của Git nằm ngay bên dưới; lỗi khác hiện thẳng nguyên văn. Riêng lỗi do sai tài khoản thì nói rõ là không có quyền và có nút đổi tài khoản. Dừng vì xung đột thì thanh báo thay cho câu của Git.
- **Thao tác mạng:** có nút Hủy. Clone bị hủy hoặc hỏng thì dọn thư mục do chính nó tạo ra.
- **Có bản mới:** hỏi một lần lúc mở app, mất mạng thì im lặng. Bấm Check for updates thì hỏi ngay và luôn trả lời: đang là bản mới nhất, có bản mới, hay không hỏi được. Bấm Update thì khóa cửa sổ, tải (chưa tới 2 MB, quá 60 giây thì thôi, nên không có nút Hủy), cài đè rồi mở lại. **[Bạn chốt]** Mọi thứ giữ nguyên: danh sách repo, tab, tài khoản, cài đặt, cả nội dung commit đang gõ dở. Đang chạy lệnh Git thì không cài.
- **Tắt app [Bạn chốt]:** luôn hỏi lại, kể cả khi bấm Alt+F4 hay đóng từ thanh taskbar. Đang push, pull, clone hay chạy lệnh Git khác thì hộp hỏi có thêm cảnh báo. Nội dung commit đang gõ dở vẫn còn khi mở lại, tới khi commit; ô trống và nội dung cũ chưa sửa thì không nhớ.
- **Không tìm thấy Git:** hiện màn hình báo cần cài Git.
- **Repo chưa có commit nào:** mở được và commit lần đầu được.

## 9. Kiểm thử

- Rust: test với Git thật trên repo tạm; chạy lại với biến môi trường `GIT_DEFAULT_HASH=sha256` để thử trên repo SHA-256; dùng bare repo trên đĩa làm remote để thử push, pull, push bị từ chối, merge xung đột, stash; submodule thì lấy qua một máy chủ HTTP nhỏ chạy ngay trong test.
- TypeScript: test thuật toán xếp nhánh, màu nhánh, đọc diff, và các luồng chính trên giao diện với Git giả. Có test chặn tiếng Việt lẫn vào câu chữ của app.
- Bảo mật: `tests/trust.rs` dựng từng kiểu repo cài bẫy với chương trình vô hại rồi kiểm là nó không chạy, và máy khác (địa chỉ 192.0.2.1 dành cho ví dụ) không bị gọi tới.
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

Thư viện giao diện nhỏ, icon, kích thước cửa sổ, cách chia component.
