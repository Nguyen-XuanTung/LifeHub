# Hướng dẫn triển khai Production trên Cloudflare (0 đồng/tháng)

Tài liệu này mô tả quy trình triển khai LifeHub lên gói Cloudflare Workers Free và D1 Free mà không kích hoạt bất kỳ dịch vụ trả phí nào.

## 1. Điều kiện chuẩn bị

- Tài khoản Cloudflare (gói Free, không cần nâng cấp Workers Paid, không cần Google Cloud hay thẻ thanh toán).
- Cài đặt dependencies trong dự án (`npm ci`).

## 2. Cơ sở dữ liệu D1 và trạng thái triển khai hiện tại

- Live URL LifeHub: `https://lifehub.hanpath.workers.dev`
- Cloudflare D1 Database: `lifehub-db` (`database_id`: `c31fe445-7f4c-4a3d-a367-83efa4f10a57`, khu vực APAC)
- Các migration đã áp dụng trên remote: `0001_initial_schema.sql`, `0002_integration_and_sync.sql`, `0003_tasks_projects_areas.sql`, `0004_session_key_version.sql`, `0005_catalog_reconciliation.sql`, `0006_document_library.sql`
- Các secret trên Worker `lifehub`: `OWNER_EMAIL`, `ACCESS_KEY_HASH`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`

Nếu cần tái tạo trên tài khoản mới:

```bash
npx wrangler login
npx wrangler d1 create lifehub-db
```

Sau khi tạo xong, cập nhật `database_id` trong [wrangler.jsonc](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/wrangler.jsonc) rồi chạy `npm run db:migrate:remote`.

## 3. Tạo cặp khóa VAPID Web Push

```bash
node scripts/generate-vapid.mjs
```

Không lưu private key vào tệp cấu hình được commit lên Git. Chỉ nạp các giá trị bí mật bằng `wrangler secret put`.

## 4. Thiết lập và đổi mã truy cập cá nhân (phương thức đăng nhập chính)

LifeHub sử dụng mã truy cập cá nhân có độ dài entropy 192-bit sinh ngẫu nhiên an toàn bằng `crypto.randomBytes(24)`, chỉ lưu giá trị băm SHA-256 có muối (`sha256$<salt>$<digest>`) trong Cloudflare Worker Secret `ACCESS_KEY_HASH`. Không cần Google Cloud Console hay thẻ thanh toán.

Để khởi tạo mã truy cập lần đầu trên production, chạy trực tiếp trong terminal cục bộ:

```bash
npm run auth:setup-key
```

Script tự động sinh mã, nạp hash vào `ACCESS_KEY_HASH` trên Worker `lifehub` qua stdin, thu hồi các phiên cũ và in mã truy cập một lần duy nhất trên màn hình terminal để bạn lưu vào trình quản lý mật khẩu cá nhân (Apple Passwords, iCloud Keychain, Bitwarden hoặc Chrome Password Manager) cho trang `https://lifehub.hanpath.workers.dev`.

Khi cần đổi mã truy cập mới và thu hồi ngay lập tức mọi phiên đăng nhập cũ:

```bash
npm run auth:rotate-key
```

Để thử nghiệm cục bộ với `wrangler dev`, dùng `npm run auth:setup-key -- --local`.

## 5. Danh sách secret trên Cloudflare Worker

Các secret cần có trên Worker `lifehub`:
- Bắt buộc cho vận hành đầy đủ: `OWNER_EMAIL`, `ACCESS_KEY_HASH`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
- Tùy chọn (không bắt buộc): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` nếu muốn bật thêm nút đăng nhập bằng Google

Không đặt `AUTH_DEV_BYPASS_ENABLED` trong môi trường production.

## 6. Build, Deploy và trạng thái 5 website còn lại

Lệnh triển khai chuẩn cho LifeHub:

```bash
npm run build
npx wrangler deploy
```

Ghi chú hệ sinh thái (toàn bộ chi phí 0 đồng/tháng):
- `LingoWild`, `SystemLab`, `Học AI with Tùng`: chạy ổn định trên GitHub Pages.
- `HanPath`: đã sửa xung đột `vitest` lockfile (commit `b80fa88`) và chạy khỏe trên Cloudflare Workers Free (`https://hanpath.hanpath.workers.dev/`).
- `IELTSPathway`: đã triển khai lên Cloudflare Workers Free + D1 Free (`https://ielts-pathway.hanpath.workers.dev/`), cơ sở dữ liệu `ielts-pathway-db` (`07868a2b-4da5-4871-84c0-c4e4e4df823e`) đã nạp đủ `8,695` học liệu và `3,824` bản ghi tìm kiếm FTS5 cùng `SESSION_SECRET`. Để mở đăng nhập cá nhân trên Worker `ielts-pathway`, chạy `npm run auth:hash-password -- --pbkdf2` trong thư mục `ielts` và nạp:

```bash
npx wrangler secret put AUTH_USERNAME
npx wrangler secret put AUTH_PASSWORD_HASH
```

## 7. Kiểm tra khói sau triển khai (Smoke Test)

Kiểm tra nhanh trên `https://lifehub.hanpath.workers.dev`:

1. `GET /api/health` trả về `200 OK` kèm header bảo mật (`Content-Security-Policy`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`).
2. `GET /` trả về `200 OK` kèm đầy đủ header bảo mật từ `public/_headers`.
3. `GET /api/apps`, `GET /api/tasks` và `GET /api/documents` trả về `401 Unauthorized` (xác nhận fail-closed).
4. `POST /api/auth/dev-login` trả về `403 Forbidden` (xác nhận dev login đã khóa ở production).
5. `GET /manifest.webmanifest` và `GET /sw.js` trả về `200 OK`.
6. Cron Trigger `* * * * *` đã xác minh qua `npx wrangler tail lifehub --format json` với `outcome: "ok"`, `exceptions: []`, `cpuTime: 3 ms`, `wallTime: 435 ms`.
7. Sau khi chạy `npm run auth:setup-key`, đăng nhập bằng mã truy cập cá nhân trên máy tính và iPhone PWA, rồi thực hiện danh sách kiểm tra tại [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).

## 8. Quy trình hoàn tác (Rollback)

Nếu bản deploy mới gặp sự cố:

```bash
npx wrangler deployments list
npx wrangler rollback <DEPLOYMENT_ID>
```

Nếu sự cố liên quan tới dữ liệu D1 (bao gồm dữ liệu sau khi áp dụng `0006_document_library.sql`), sử dụng tính năng D1 Time Travel (lưu lịch sử 7 ngày trên gói Free) để khôi phục về mốc thời gian trước migration:

```bash
npx wrangler d1 time-travel info lifehub-db
npx wrangler d1 time-travel restore lifehub-db --timestamp=<ISO_TIMESTAMP>
```
