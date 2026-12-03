# Audit bug — ScanPostFB

Ngày rà: 2026-12-02. Phạm vi: `frontend/src`, `backend/src`, `extension`, `start-dev.bat`. Đây là danh sách lỗi tìm được khi đọc code và đối chiếu UI đang chạy tại http://localhost:5174. Chưa sửa.

Mức: **Cao** làm sai dữ liệu hoặc che nội dung người dùng cần xem. **Trung bình** sai trong một nhánh rõ. **Thấp** dễ gặp khi dữ liệu nhiều hơn hiện tại, hoặc chỉ gây hiểu nhầm khi vận hành.

## Danh sách đánh số

1. **Cao** — Nick Facebook dạng `profile.php?id=` bị gộp thành một chủ
2. **Cao** — Quét lại cùng một bài tạo thêm bản ghi mới
3. **Cao** — GPT lỗi thì báo «bài chưa lưu», nhưng chủ đã bị ghi
4. **Cao** — Thẻ bài không hiện nội dung khi chưa có bản GPT
5. **Trung bình** — Xóa trắng ghi chú rồi bấm Lưu thì ghi chú cũ vẫn còn
6. **Trung bình** — «Thêm chủ» với profile đã có sẽ sửa chủ cũ, không báo trùng
7. **Trung bình** — Số «Bài N» sai khi ô tìm bài đang lọc
8. **Trung bình** — Đổi chủ nhanh có thể làm panel bài trống
9. **Trung bình** — Ô tìm tên Facebook không bỏ dấu
10. **Trung bình** — Xóa chủ và xóa bài vẫn là hộp confirm của trình duyệt
11. **Trung bình** — Ảnh bài lưu URL fbcdn có thời hạn
12. **Trung bình** — Nút «Đã đăng bài vào nhóm này» không xuất hiện với nhóm URL dạng tên
13. **Trung bình** — Mark nhóm có thể gắn nhầm nick đang xem
14. **Trung bình** — «Xem thêm» trên Facebook được bấm nhưng nội dung đọc gần như ngay
15. **Trung bình** — Chuỗi số dài trong bài có thể thành số điện thoại của chủ
16. **Trung bình** — Hai profile Chrome dùng chung một bài đang đăng nhóm
17. **Thấp** — `start-dev.bat` nói Postgres cổng 5433 trong khi app đang nối 5432
18. **Thấp** — Danh sách chủ dừng ở 200 người
19. **Thấp** — API mở trên mọi interface, CORS không giới hạn origin
20. **Thấp** — Một số lỗi server trả nguyên `err.message` cho client
21. **Thấp** — Tìm số điện thoại có thể khớp nhầm chỗ nối hai số

Chi tiết từng số nằm ở các mục bên dưới, cùng số thứ tự.

---

## Cao

### 1. Nick Facebook dạng `profile.php?id=` bị gộp thành một chủ

`extension/content.js` nhận đúng link có `?id=`, rồi cắt bỏ query trước khi gửi API:

```65:65:extension/content.js
  const href = author.href.split("?")[0];
```

`https://www.facebook.com/profile.php?id=1000…` thành `https://www.facebook.com/profile.php`. Backend chuẩn hóa URL không còn `id` nên mọi nick không có tên riêng trên URL thành cùng một dòng `contacts`. Bài, tên và số điện thoại của các nick đó ghi đè lên nhau. Nick có vanity URL (ví dụ `/nguyen.phuong.nhung…`) không dính lỗi này.

### 2. Quét lại cùng một bài tạo thêm bản ghi mới

`POST /api/land-owners` luôn `INSERT` vào `captures`, không so `post_url` (`backend/src/routes/landOwners.js`, khoảng dòng 108).

Khi extension không thấy link permalink, nó tự bịa URL có mốc thời gian, nên lần quét sau không bao giờ trùng lần trước:

```104:105:extension/content.js
  return `${window.location.href.split("?")[0]}#scanpostfb-${Date.now()}`;
```

Link permalink thật cũng đang giữ nguyên `comment_id` và tham số theo dõi, nên cùng một bài vẫn có thể thành hai URL khác nhau.

### 3. GPT lỗi thì báo «bài chưa lưu», nhưng chủ đã bị ghi

Trong `backend/src/routes/landOwners.js`, contact được tạo hoặc cập nhật tên/SĐT trước (khoảng dòng 52–74). GPT chạy sau đó. Nếu thiếu key hoặc GPT trả lỗi, API trả 502/503 với câu «bài chưa được lưu», còn dòng chủ thì đã nằm trong database. Chủ mới có thể không có bài nào. Quét lại sẽ cập nhật tiếp chủ đó thay vì hoàn tác.

### 4. Thẻ bài không hiện nội dung khi chưa có bản GPT

`CaptureItem` trong `frontend/src/App.jsx` (khoảng dòng 1146–1218) để `rawText` rỗng khi chưa bật «Xem bản gốc» và chưa có `post_text_refined`. Tiêu đề thành «Bài đăng», thân thẻ là «Chưa có bản GPT. Quét lại bằng extension.» dù `post_text` đã có.

Đã thấy trên danh sách của Nguyen Phuong Nhung: 4 trong 6 thẻ chỉ còn ảnh và câu chờ GPT. Nội dung gốc nằm sau một nút, không phải nội dung mặc định của thẻ.

---

## Trung bình

### 5. Xóa trắng ghi chú rồi bấm Lưu thì ghi chú cũ vẫn còn

Form gửi `note: null` khi ô ghi chú trống (`frontend/src/App.jsx`, khoảng dòng 335). `PATCH /api/land-owners/:id` gán `note = COALESCE($3, note)`. `COALESCE` bỏ qua `NULL`, nên không xóa được ghi chú đã có. Xóa trắng tên và số điện thoại thì được, vì hai trường đó không đi qua `COALESCE` theo cách này.

### 6. «Thêm chủ» với profile đã có sẽ sửa chủ cũ, không báo trùng

`POST /api/land-owners` upsert theo `profile_url`. Nếu URL đã tồn tại, tên mới ghi đè tên cũ và số điện thoại được gộp (`landOwners.js`, khoảng dòng 61–74). Modal Thêm coi đó là lưu thành công và chọn đúng chủ cũ. Không có 409.

### 7. Số «Bài N» sai khi ô tìm bài đang lọc

```593:597:frontend/src/App.jsx
          {filteredCaptures.map((cap, index) => (
            <CaptureItem
              key={cap.id}
              cap={cap}
              index={captures.length - index}
```

`index` là vị trí trong danh sách đã lọc, còn `captures.length` là tổng bài của chủ. Lọc còn 2 bài trong 6 bài thì thẻ đầu vẫn ghi «Bài 6».

### 8. Đổi chủ nhanh có thể làm panel bài trống

`getLandOwner(selectedId)` không hủy request cũ (`App.jsx`, khoảng dòng 84–92). Response của chủ trước có thể về sau và ghi đè `detail`. Panel chỉ hiện khi `detail.contact.id === selectedId`, nên màn hình phải chuyển thành «Chọn một tên bên trái» dù chủ mới đã được chọn.

### 9. Ô tìm tên Facebook không bỏ dấu

Tìm bài dùng `foldVi` (bỏ dấu, `đ` → `d`). Tìm chủ chỉ `toLowerCase()` (`App.jsx`, khoảng dòng 52–62). Gõ `nguyen` không ra «Nguyễn Kim».

### 10. Xóa chủ và xóa bài vẫn là hộp confirm của trình duyệt

`window.confirm` ở `App.jsx` khoảng dòng 356 (xóa chủ) và dòng 1029 (xóa bài, chữ «Xóa bài #…? Không hoàn tác.»). Chưa có modal Hủy / Xóa trong app. Esc và click nền không áp dụng cho hộp này.

### 11. Ảnh bài lưu URL fbcdn có thời hạn

`extension/content.js` (`getPostImages`) lưu link `scontent`/`fbcdn` trực tiếp. Link này thường gắn token và hết hạn. Thẻ trên web lúc đầu hiện ảnh, sau đó vỡ khung.

### 12. Nút «Đã đăng bài vào nhóm này» không xuất hiện với nhóm URL dạng tên

`extension/groups.js` dòng 6: `GROUP_PATH = /^\/groups\/(\d+)/`. Trang `/groups/ten-nhom` không gắn nút đánh dấu. Hangtag trang joins của nhóm chỉ có slug thì khớp theo tên đã chuẩn hóa, không theo id số. Tên trên thẻ joins lệch với `h1` lúc bấm đánh dấu thì hangtag giữ «Chưa».

### 13. Mark nhóm có thể gắn nhầm nick đang xem

`extension/background.js` (`readFbUserIdFromCookies`) lấy `c_user` trước `i_user`. Khi một Chrome profile đã chuyển sang nick khác trong cùng phiên đăng nhập, `i_user` mới là nick trên màn hình, `c_user` vẫn là nick gốc. Hangtag Đã/Chưa và dòng `group_post_marks` ghi theo nick gốc.

### 14. «Xem thêm» trên Facebook được bấm nhưng nội dung đọc gần như ngay

`expandSeeMore` chỉ `click()`. `buildPayload` chạy sau `warmPostImages`, và khoảng chờ 700ms là để ảnh lazy-load, không chờ chữ nở ra. Bài dài có thể lưu còn cụt, kèm chữ «Xem thêm». `getPostText` còn dừng sau 3 khối `div[dir="auto"]` (dòng 80–87), nên phần sau của bài dễ bị cắt dù đã nở.

### 15. Chuỗi số dài trong bài có thể thành số điện thoại của chủ

`PHONE_REGEX` trong `content.js` nhận `0` hoặc `84` rồi 8–12 chữ số. Mã thửa, dãy số trong bài có thể lọt vào `phones`. `POST /api/land-owners` gộp số vào contact và không gỡ số cũ. Một lần nhận nhầm thì số đó ở lại trên chủ.

### 16. Hai profile Chrome dùng chung một bài đang đăng nhóm

`active_posting_session` chỉ có dòng `id = 1` (`backend/migrations/003_group_posting.sql`). Chọn «Hỗ trợ đăng nhóm» trên web đổi bài active cho mọi profile. Mark Đã/Chưa thì tách theo `fb_user_id`, nhưng bài đang chọn thì không.

---

## Thấp

### 17. `start-dev.bat` nói Postgres cổng 5433 trong khi app đang nối 5432

Dòng 27–28 và dòng 89 của `start-dev.bat` bảo bật Docker hoặc Postgres cổng 5433. `DATABASE_URL` trong `.env` đang trỏ `localhost:5432`. `backend/src/db.js` chỉ rơi về cổng 5433 khi không có `DATABASE_URL`. Cửa sổ bat vẫn in lỗi Docker dù API đã nối được Postgres local. Không chặn server, nhưng dễ tưởng DB chưa chạy.

### 18. Danh sách chủ dừng ở 200 người

`listLandOwners({ limit: 200 })` và API cũng chặn tối đa 200 (`landOwners.js`). Không có trang tiếp. Ô tìm chỉ lọc mảng đã tải, nên chủ thứ 201 không xuất hiện và không tìm thấy.

### 19. API mở trên mọi interface, CORS không giới hạn origin

`backend/src/index.js`: `app.use(cors())` và `app.listen(port)` không khóa `127.0.0.1`. Token API nằm trong bundle frontend (`VITE_API_TOKEN`) và có giá trị mặc định cứng trong `extension/background.js`. Máy ở mạng nội bộ thì nơi khác gọi được API nếu đọc được token đó.

### 20. Một số lỗi server trả nguyên `err.message` cho client

`PATCH /api/captures/:id` và `POST /api/captures/:id/refine` (`backend/src/routes/captures.js`, khoảng dòng 154 và 218) gửi `err.message` ra JSON. Lỗi SQL hoặc thông báo từ OpenAI có thể hiện trên web.

### 21. Tìm số điện thoại có thể khớp nhầm chỗ nối hai số

`App.jsx` nối mọi số của một chủ rồi mới `includes`. Chủ có `0985615931` và `0985625931` sẽ khớp từ khóa cắt qua ranh giới hai số, ví dụ `159310`.

---

## Không tính là bug trong lần rà này

- Trang `groups/joins` không có loại nhóm bán hàng hay thảo luận trong DOM thẻ. Không nhận diện loại nhóm từ trang đó.
- Không có hướng vượt giới hạn «không thể mua hoặc bán» của nick Facebook.
- Khung ảnh thẻ 4:3 và lưới thẻ dọc đang đúng với lần kiểm tra gần nhất (4 cột, tỷ lệ ảnh 1.33).
