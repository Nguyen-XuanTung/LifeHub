# Hướng dẫn triển khai Production trên Cloudflare (0 đồng/tháng)

Tài liệu này mô tả quy trình triển khai LifeHub lên gói Cloudflare Workers Free và D1 Free mà không kích hoạt bất kỳ dịch vụ trả phí nào.

## 1. Điều kiện chuẩn bị

- Tài khoản Cloudflare (gói Free, không cần nâng cấp Workers Paid).
- Google Cloud Console project với OAuth 2.0 Client ID (loại Web application).
- Cài đặt dependencies trong dự án (`npm ci`).

## 2. Cơ sở dữ liệu D1 và trạng thái triển khai hiện tại

- Live URL LifeHub: `https://lifehub.hanpath.workers.dev`
- Cloudflare D1 Database: `lifehub-db` (`database_id`: `c31fe445-7f4c-4a3d-a367-83efa4f10a57`, khu vực APAC)
- Các migration đã áp dụng trên remote: `0001_initial_schema.sql`, `0002_integration_and_sync.sql`, `0003_tasks_projects_areas.sql`
- Các secret đã nạp lên Worker `lifehub`: `OWNER_EMAIL`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`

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

## 4. Cấu hình Google OAuth (bước thủ công do sandbox trình duyệt chặn đăng nhập Google)

Google Cloud CLI hiện không hỗ trợ tạo Web OAuth Client trực tiếp qua dòng lệnh cho màn hình xác nhận cá nhân, và trình duyệt tự động bị chính sách sandbox chặn truy cập `https://accounts.google.com`. Thực hiện một lần trong Google Cloud Console đang đăng nhập trên Chrome cá nhân:

1. Vào **Google Auth Platform > Branding** và **Audience**, đặt tên ứng dụng `LifeHub`; ưu tiên chế độ **Personal Mode** (hoặc **External Testing** kèm email thử nghiệm `nguyenxuantung17032006@gmail.com`).
2. Vào **Google Auth Platform > Clients > Create client** (hoặc **APIs & Services > Credentials > Create Credentials > OAuth client ID**).
3. Chọn **Application type**: `Web application`, **Name**: `LifeHub`.
4. Trong **Authorized JavaScript origins**, thêm:
   `https://lifehub.hanpath.workers.dev`
5. Trong **Authorized redirect URIs**, thêm:
   `https://lifehub.hanpath.workers.dev/api/auth/google/callback`
6. Chỉ sử dụng các scope tối thiểu `openid`, `email`, `profile`.
7. Lưu lại `Client ID` và `Client secret`, rồi nạp lên Worker bằng hai lệnh sau (không in giá trị secret ra chat hoặc lưu vào Git):

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

## 5. Danh sách secret trên Cloudflare Worker

Các secret cần có trên Worker `lifehub`:
- Đã nạp: `OWNER_EMAIL`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
- Nạp thêm sau bước Google OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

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
3. `GET /api/apps` và `GET /api/tasks` trả về `401 Unauthorized` (xác nhận fail-closed).
4. `POST /api/auth/dev-login` trả về `403 Forbidden` (xác nhận dev login đã khóa ở production).
5. `GET /manifest.webmanifest` và `GET /sw.js` trả về `200 OK`.
6. Cron Trigger `* * * * *` đã xác minh qua `npx wrangler tail lifehub --format json` với `outcome: "ok"`, `exceptions: []`, `cpuTime: 3 ms`, `wallTime: 435 ms`.
7. Sau khi nạp `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET`, đăng nhập Google OAuth và thực hiện danh sách kiểm tra iPhone tại [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).

## 8. Quy trình hoàn tác (Rollback)

Nếu bản deploy mới gặp sự cố:

```bash
npx wrangler deployments list
npx wrangler rollback <DEPLOYMENT_ID>
```

Nếu sự cố liên quan tới dữ liệu D1, sử dụng tính năng D1 Time Travel (lưu lịch sử 7 ngày trên gói Free):

```bash
npx wrangler d1 time-travel info lifehub-db
npx wrangler d1 time-travel restore lifehub-db --timestamp=<ISO_TIMESTAMP>
```
