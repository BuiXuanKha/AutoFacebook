# ScanPostFB — Cài extension trên Chrome / Edge

## Bước 1 — Chuẩn bị icon

```powershell
node D:\AuToFacebook\extension\scripts\gen-icons.mjs
```

(Hoặc chạy script `generate-icons.ps1` nếu có .NET — icon cam 48×128.)

## Bước 2 — Load extension

1. Mở **Chrome** hoặc **Edge**.
2. Vào `chrome://extensions` (Edge: `edge://extensions`).
3. Bật **Chế độ dành cho nhà phát triển** (Developer mode).
4. **Load unpacked** / **Tải tiện ích đã giải nén**.
5. Chọn thư mục: `D:\AuToFacebook\extension`.

## Bước 3 — Xem giao diện không cần Facebook

1. Bấm icon extension trên thanh công cụ.
2. Chọn **Xem demo giao diện** → trang mô phỏng bài đăng + nút cam.
3. Bấm nút cam để xem dữ liệu parse (tên, link, SĐT).

## Bước 4 — Dùng trên Facebook thật

1. **Options**: URL `http://localhost:3847`, token như file `.env` (nếu đã chạy API).
2. Mở trang bạn bè / News Feed trên facebook.com.
3. Mỗi bài có nút tròn **cam** cạnh **tên người đăng** (giống ảnh mẫu).
4. Bấm để lưu; toast góc phải báo kết quả.

**Mẹo:** Nếu API chưa chạy, giữ **Shift** + bấm nút → copy tạm tên/profile/SĐT vào clipboard.

## Không thấy nút?

- Refresh trang (Ctrl+F5).
- Kiểm tra extension **đang bật** và có quyền `facebook.com`.
- Facebook đôi khi đổi giao diện — báo lại để chỉnh selector trong `content.js`.