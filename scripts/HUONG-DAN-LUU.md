# ScanPostFB — Lưu thông tin vào PostgreSQL

## Luồng

1. Bấm nút **cam** trên bài Facebook.
2. Extension lấy: **tên**, **link profile**, **nội dung bài**, **SĐT** (regex VN).
3. `POST http://localhost:3847/api/land-owners` → bảng `contacts` + `captures`.

## Bật server (bắt buộc để lưu DB)

### Cách A — Docker có sẵn

```powershell
cd D:\AuToFacebook
docker compose up -d
cd backend
npm run dev
```

### Cách B — PostgreSQL cài sẵn trên Windows

1. Tạo DB `autofacebook`, user/password trùng `.env` hoặc sửa `DATABASE_URL`.
2. Chạy SQL trong `backend/migrations/001_init.sql`.
3. `cd backend` → `npm run dev`.

### Cách C — một lệnh (PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File D:\AuToFacebook\scripts\start-dev.ps1
```

## Extension (sau bản 1.0.3)

- Token dev **tự điền** — Reload extension trên `chrome://extensions`.
- **Options** → **Kiểm tra API** → phải báo *API đang chạy*.
- Bấm nút cam → toast xanh *Đã lưu DB*.

## Xem dữ liệu đã lưu

```powershell
cd D:\AuToFacebook\frontend
npm run dev
```

Mở http://localhost:5174

## Không có API tạm thời

**Shift + click** nút cam → copy tên | profile | SĐT (không ghi DB).