# Báo cáo phát hành cuối cùng (Final Release Report)

Trạng thái phát hành hiện tại: **LOCAL VERIFIED / IOS DEVICE VERIFICATION PENDING**

Chưa gắn nhãn `RELEASE READY` vì chưa triển khai lên Cloudflare production (chờ người dùng đăng nhập Cloudflare/Google OAuth) và chưa nghiệm thu trực tiếp Web Push trên thiết bị iPhone thật.

## 1. Tóm tắt phạm vi đã hoàn thành

- Đầy đủ 5 màn hình chính (`Hôm nay`, `Ứng dụng`, `Lịch`, `Thống kê`, `Cài đặt`), màn hình đăng nhập, màn hình `Trung tâm phát triển` tùy chọn và màn hình điều hướng thông báo `/open/reminder/:occurrenceId`.
- Hỗ trợ chế độ sáng (`Light`) và chế độ tối (`Dark`) độc lập cùng responsive layout từ `320px` đến `1440px` và hướng ngang.
- Hệ thống xác thực Google OIDC PKCE/JWKS, mã liên kết thiết bị dùng một lần cho iPhone PWA, CSRF protection, rate limit và SSRF-safe metadata fetch.
- Bộ máy nhắc nhở 10 kiểu lặp theo múi giờ `Asia/Ho_Chi_Minh`, scheduler Worker idempotent với lease 90 giây, xử lý `410 Gone` và retry có giới hạn.
- Đồng bộ ngoại tuyến Dexie IndexedDB + hàng đợi mutation có phát hiện xung đột, nhập/xuất JSON, nhập/xuất ICS và hợp đồng tích hợp Level 1/2/3.

## 2. Các hạng mục chưa hoàn thành ở môi trường hiện tại và lý do

- **Triển khai Cloudflare Production và cấu hình OAuth/VAPID secret**: Máy hiện tại chưa đăng nhập tài khoản Cloudflare (`npx wrangler whoami` báo chưa xác thực) và không có Google OAuth Client Secret.
- **Đẩy code lên GitHub**: Repository `https://github.com/Nguyen-XuanTung/LifeHub.git` chưa được tạo trên GitHub và chưa có GitHub CLI (`gh`) đăng nhập.
- **Kiểm thử trên iPhone vật lý**: Cần thiết bị iPhone thật của chủ sở hữu để cài PWA lên Màn hình chính và xác minh APNs Web Push end-to-end.

## 3. Bằng chứng kỹ thuật và kiểm chứng cục bộ

- `npm run lint`: PASS (0 lỗi, 0 cảnh báo).
- `npm run typecheck`: PASS (`tsconfig.app.json` và `tsconfig.worker.json`).
- `npm run spike:webpush`: PASS (RFC 8291 Appendix A khớp byte-for-byte, 1.52 ms/push).
- `npm run test:unit`: PASS (15/15 test).
- `npm run test:integration`: PASS (6/6 test trên D1 cục bộ).
- `npm run build`: PASS (entry JS 97.96 kB gzip, CSS 6.70 kB gzip, SW 1.30 kB gzip).
- `npm run test:e2e`: PASS (24 luồng chính trên mobile `390x844` và desktop `1440x900`, không tràn ngang trên 8 kích thước CSS từ `320px` đến `1440px`).
- `npm audit --omit=dev`: 0 lỗ hổng runtime.

## 4. Danh sách nghiệm thu thủ công tiếp theo cho chủ sở hữu

1. Tạo private repository `LifeHub` trên tài khoản GitHub `Nguyen-XuanTung` và push nhánh `main`.
2. Thực hiện các lệnh trong [docs/DEPLOYMENT.md](DEPLOYMENT.md) (`npx wrangler login`, tạo D1, `npm run db:migrate:remote`, tạo Google OAuth Client, nạp 6 secret qua `wrangler secret put` và chạy `npx wrangler deploy`).
3. Thực hiện đầy đủ 8 bước kiểm thử trên iPhone thật theo [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).
