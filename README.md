# AuToFacebook

Extension Chrome lưu **link profile Facebook** + **SĐT** (nếu có trong bài) vào **PostgreSQL** qua API. Web FE xem danh sách chủ lô đất.

## Cấu trúc

| Thư mục | Mô tả |
|---------|--------|
| `extension/` | **ScanPostFB** (Manifest V3) — nút sao chép trên mỗi bài |
| `backend/` | Express + `pg` |
| `frontend/` | Vite + React |

## Chạy lần đầu

### 1. PostgreSQL

```powershell
cd D:\AuToFacebook
docker compose up -d
```

Cổng DB: **5433** (tránh trùng Postgres local).

### 2. Biến môi trường

```powershell
copy .env.example .env
```

Sửa `API_TOKEN` trong `.env` (cùng giá trị cho backend, extension Options, `VITE_API_TOKEN`).

### 3. API

```powershell
cd backend
npm install
npm run dev
```

API: `http://localhost:3847` — `GET /health`

### 4. Web

```powershell
cd frontend
npm install
npm run dev
```

Mở `http://localhost:5174`

### 5. Extension

```powershell
node extension/scripts/gen-icons.mjs
```

Chrome → **Extensions** → **Load unpacked** → chọn `extension/` (tên hiển thị: **ScanPostFB**).

Chuột phải icon extension → **Options** → nhập URL API + Token.

## API

| Method | Path | Mô tả |
|--------|------|--------|
| `POST` | `/api/land-owners` | Lưu / cập nhật contact + thêm capture |
| `GET` | `/api/land-owners?q=` | Danh sách |
| `GET` | `/api/land-owners/:id` | Chi tiết + lịch sử capture |
| `PATCH` | `/api/land-owners/:id` | `status`, `note` |

Header: `Authorization: Bearer <API_TOKEN>`

### Trùng profile

Cùng `profile_url` → **cập nhật** tên/SĐT (merge), **luôn** thêm bản ghi `captures` mới.

### Không có SĐT

Vẫn lưu; API trả `phone_warning: true`; extension hiện toast vàng.

## Lưu ý

- Facebook đổi DOM thường xuyên — có thể phải chỉnh `extension/content.js`.
- Chỉ dùng nội bộ; tuân thủ quy định dữ liệu cá nhân và điều khoản Meta.