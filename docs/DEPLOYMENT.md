# Hướng dẫn triển khai Production trên Cloudflare (0 đồng/tháng)

Tài liệu này mô tả quy trình triển khai LifeHub lên gói Cloudflare Workers Free và D1 Free mà không kích hoạt bất kỳ dịch vụ trả phí nào.

## 1. Điều kiện chuẩn bị

- Tài khoản Cloudflare (gói Free, không cần nâng cấp Workers Paid).
- Google Cloud Console project với OAuth 2.0 Client ID (loại Web application).
- Cài đặt dependencies trong dự án (`npm ci`).

## 2. Đăng nhập Cloudflare và tạo cơ sở dữ liệu D1

```bash
npx wrangler login
npx wrangler d1 create lifehub-db
```

Sau khi tạo xong, sao chép `database_id` từ đầu ra của lệnh trên và cập nhật vào trường `d1_databases[0].database_id` trong [wrangler.jsonc](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/wrangler.jsonc).

Chạy migration lên cơ sở dữ liệu production:

```bash
npm run db:migrate:remote
```

## 3. Tạo cặp khóa VAPID Web Push

```bash
node scripts/generate-vapid.mjs
```

Không lưu private key vào tệp cấu hình được commit lên Git. Chỉ nạp các giá trị bí mật bằng `wrangler secret put`.

## 4. Cấu hình Google OAuth

1. Trong Google Cloud Console, vào **APIs & Services > Credentials > Create Credentials > OAuth client ID**.
2. Chọn **Web application**.
3. Thêm Authorized redirect URI:
   `https://lifehub.<ten-subdomain-cua-ban>.workers.dev/api/auth/google/callback`
4. Lưu lại `Client ID` và `Client secret`.

## 5. Nạp secret lên Cloudflare Worker

Chạy lần lượt các lệnh sau và dán giá trị tương ứng khi được nhắc (trình soạn lệnh sẽ ẩn giá trị khi nhập):

```bash
npx wrangler secret put OWNER_EMAIL
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put VAPID_SUBJECT
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
```

Lưu ý:
- `VAPID_SUBJECT` có dạng `mailto:email-cua-ban@gmail.com`.
- `OWNER_EMAIL` là địa chỉ Gmail duy nhất được phép truy cập LifeHub.
- Không đặt `AUTH_DEV_BYPASS_ENABLED` trong môi trường production.

## 6. Build và Deploy

```bash
npm run build
npx wrangler deploy
```

## 7. Kiểm tra khói sau triển khai (Smoke Test)

Thay `<URL>` bằng URL `https://lifehub.<subdomain>.workers.dev` vừa nhận được:

1. `curl -i <URL>/api/health` trả về `200 OK` và header bảo mật (`X-Frame-Options: DENY`, `Strict-Transport-Security`).
2. `curl -i <URL>/api/apps` trả về `401 Unauthorized` (xác nhận fail-closed).
3. `curl -i -X POST <URL>/api/auth/dev-login` trả về `403 Forbidden` (xác nhận dev login đã khóa ở production).
4. Truy cập `<URL>/manifest.webmanifest` và `<URL>/sw.js` trả về `200 OK`.
5. Đăng nhập bằng Google OAuth, kiểm tra danh sách ứng dụng và bật thông báo Web Push trên iPhone theo [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).
6. Kiểm tra mục **Workers & Pages > lifehub > Triggers** trên Cloudflare Dashboard để xác nhận Cron `* * * * *` đã hoạt động.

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
