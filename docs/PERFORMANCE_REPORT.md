# Báo cáo hiệu năng và ngân sách tài nguyên Free Tier

## 1. Số liệu đo thực tế

### Kích thước bundle production (`npm run build`)

| Thành phần | Kích thước gốc | Kích thước gzip |
| --- | --- | --- |
| `index.html` | 1.33 kB | 0.62 kB |
| CSS tổng (`tokens.css` + Tailwind) | 35.22 kB | 7.36 kB |
| Entry JS chính (`index-*.js`) | 338.56 kB | 106.29 kB |
| Vendor chunk (`react`, `react-dom`, `react-router-dom`) | 52.01 kB | 18.41 kB |
| Storage chunk (`dexie`, `zod`) | 193.13 kB | 59.14 kB |
| Các màn hình lazy-load (`Apps`, `Tasks`, `Calendar`, `Analytics`, `Settings`, `Developer`, `Handoff`) | 4.13 đến 31.93 kB/màn hình | 1.53 đến 7.96 kB/màn hình |
| Service Worker (`sw.js`) | 3.49 kB | 1.30 kB |

### Thời gian tải, API và Web Push

- **Thời gian khởi tạo trang trên local `wrangler dev`** (đo bằng `PerformanceNavigationTiming` trong Playwright desktop): `domContentLoadedEventEnd = 46 ms`, `loadEventEnd = 46 ms`, `GET /api/sync/pull = 73 ms`.
- **Chi phí CPU Web Push (`scripts/spike-webpush.mjs`)**: 10 lần thực hiện đầy đủ ECDH P-256 + HKDF + AES-128-GCM + ký JWT VAPID ES256 mất tổng `15.20 ms` (trung bình `1.52 ms` mỗi lần gửi). Với giới hạn `MAX_DELIVERIES_PER_TICK = 3`, tổng chi phí CPU mã hóa mỗi phút rơi vào khoảng `4.56 ms`, nằm an toàn dưới ngưỡng `10 ms` CPU của Cloudflare Workers Free.
- **Chỉ mục truy vấn D1**: Đã kiểm tra bằng `EXPLAIN QUERY PLAN` trong integration test (`worker.test.ts`), truy vấn lấy reminder đến hạn sử dụng trực tiếp index `idx_reminders_due` thay vì quét toàn bảng.

## 2. Tính toán ngân sách Cloudflare Free Tier (3 kịch bản)

Giới hạn gói miễn phí đã xác minh từ tài liệu Cloudflare:
- Workers Free: `100,000` requests/ngày, `10 ms` CPU time/lần chạy (không tính thời gian chờ I/O), tối đa `3` Cron Triggers/Worker. Static assets không chạy Worker khi cấu hình `run_worker_first: ["/api/*"]`.
- D1 Free: `5,000,000` rows read/ngày, `100,000` rows written/ngày, `500 MB`/database.

| Chỉ số ước tính | Sử dụng thông thường (1 người) | Ngày cao điểm | Dài hạn (1 năm tích lũy) |
| --- | --- | --- | --- |
| Cron invocations/ngày (`* * * * *`) | 1,440 | 1,440 | 1,440 |
| HTTP API requests/ngày | 40 đến 120 | 500 | 150 |
| Số lần gửi Web Push/ngày | 5 đến 10 | 40 | 10 |
| D1 rows read/ngày | ~1,600 (từ index khi idle = 0 row khớp) | ~8,000 | ~3,000 (nhờ index `idx_reminders_due`) |
| D1 rows written/ngày | ~150 | ~1,200 | ~250 |
| Dung lượng D1 & Backup JSON | < 1 MB | < 1 MB | ~5 đến 15 MB (có dọn log delivery > 90 ngày lúc 03:00 UTC) |
| Tỷ lệ sử dụng hạn mức Free Tier | < 2% requests, < 1.5% D1 writes | < 2% requests, < 2% D1 writes | < 3% dung lượng 500 MB |

Ghi chú giới hạn: gói Free của Cloudflare có thể thay đổi chính sách theo thời gian và áp dụng ngắt cứng tới `00:00 UTC` nếu vượt hạn mức đọc/ghi D1 trong ngày.
