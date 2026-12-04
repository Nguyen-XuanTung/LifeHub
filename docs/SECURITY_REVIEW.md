# Đánh giá bảo mật và mô hình đe dọa (Security Review)

## 1. Mô hình đe dọa và biện pháp phòng vệ

| Mối đe dọa | Cơ chế kiểm soát đã triển khai | Tệp nguồn chính |
| --- | --- | --- |
| Truy cập trái phép (Broken Access Control) | Toàn bộ API riêng tư gọi `authenticateRequest` và trả về `401` khi thiếu session hợp lệ (fail-closed). | [auth.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/middleware/auth.ts) |
| Xác thực chủ sở hữu bằng mã truy cập cá nhân | Sinh mã ngẫu nhiên 192-bit CSPRNG, chỉ lưu hash SHA-256 salted trong Worker Secret `ACCESS_KEY_HASH`, so sánh constant-time, giới hạn tốc độ theo IP (5 lần/15 phút) và khóa brute-force toàn cục (10 lần sai/30 phút), tự động thu hồi phiên cũ khi đổi mã thông qua `auth_key_fp`. | [accessKey.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/infrastructure/accessKey.ts) |
| Giả mạo chủ sở hữu OAuth (tùy chọn) | Kiểm tra chữ ký RS256 bằng Google JWKS (`jose`), kiểm tra `iss`, `aud`, `exp`, `nonce`, `email_verified === true`, đối chiếu `OWNER_EMAIL` và khóa cứng `google_sub` sau lần đăng nhập đầu tiên. | [googleOidc.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/infrastructure/googleOidc.ts) |
| Lạm dụng Dev Login ở Production | Endpoint `POST /api/auth/dev-login` yêu cầu đồng thời `ENVIRONMENT=development`, `AUTH_DEV_BYPASS_ENABLED=true` và hostname là `localhost` hoặc `127.0.0.1`; trả `403` trong mọi trường hợp khác. | [authRoutes.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/routes/authRoutes.ts) |
| CSRF & Cross-Origin Mutation | Double-submit cookie `lh_csrf` đối chiếu header `X-CSRF-Token` và kiểm tra `Origin` trên mọi phương thức ghi (`POST`, `PUT`, `PATCH`, `DELETE`). | [auth.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/middleware/auth.ts) |
| SQL Injection | 100% truy vấn D1 dùng câu lệnh tham số hóa (`.prepare(...).bind(...)`). | [appsRoutes.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/routes/appsRoutes.ts) |
| SSRF (Fetch metadata & manifest) | Chỉ chấp nhận `https://` cổng `443`, chặn `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, tối đa 2 redirect được kiểm tra lại, timeout 4 giây, giới hạn 128 KB. | [safeFetch.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/infrastructure/safeFetch.ts) |
| Unsafe URL Schemes & XSS | Từ chối `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, ký tự điều khiển và URL chứa thông tin đăng nhập qua `isValidSafeWebUrl` và `isValidDocumentUrl` (`http:` / `https:` cho đường dẫn tài liệu). Không dùng `dangerouslySetInnerHTML`. | [validation.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/shared/domain/validation.ts) |
| Quyền sở hữu & Không làm mất tài liệu | Xác minh `user_id` của cả tài liệu và thực thể đích (`task`, `project`, `event`, `reminder`, `goal`, `focus`) trong `documentsService.ts` trước khi gắn liên kết; xóa bộ sưu tập luôn chuyển tài liệu/thư mục con về gốc hoặc bộ sưu tập đích an toàn. Không ghi log URL tài liệu cá nhân. | [documentsService.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/application/documentsService.ts) |
| Open Redirect khi chạm thông báo | `notificationclick` chỉ điều hướng tới route cùng origin `/open/reminder/:occurrenceId`; trang đích tra cứu URL đã đăng ký trong D1 và xác thực lại trước khi mở. | [sw.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/sw.ts) |
| Clickjacking & Header thiếu | Thiết lập `Content-Security-Policy` (`frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy` và `Strict-Transport-Security` trên cả API ([securityHeaders.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/middleware/securityHeaders.ts)) và static assets Cloudflare ([_headers](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/public/_headers)). | [securityHeaders.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/middleware/securityHeaders.ts) |
| Rò rỉ token / VAPID secret | Session token, mã ghép nối thiết bị và API key tích hợp chỉ lưu giá trị băm `SHA-256`; không ghi log token hoặc private key; `.dev.vars` nằm trong `.gitignore`. | [auth.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/middleware/auth.ts) |
| Lạm dụng endpoint nhạy cảm | Rate limit lưu trên D1 cho `/api/auth/pair/redeem` (5 lần/15 phút), `/api/push/test` (5 lần/5 phút), `/api/apps/fetch-metadata` (15 lần/phút), `/api/integrations/events` (60 lần/phút). | [rateLimit.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/worker/middleware/rateLimit.ts) |
| Rò rỉ dữ liệu offline sau logout | Khi gọi đăng xuất hoặc gặp `401`, xóa toàn bộ bảng Dexie IndexedDB v3 (bao gồm `documentCollections`, `documents`, `documentAssociations`), `localStorage` theme và gửi `CLEAR_PRIVATE_CACHE` tới Service Worker. | [AppStateContext.tsx](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/context/AppStateContext.tsx) |

## 2. Kết quả kiểm tra lỗ hổng phụ thuộc

- `npm audit --omit=dev`: **0 vulnerabilities** trên toàn bộ dependency runtime (cả frontend và Worker).
- `npm audit` (bao gồm devDependencies): **0 vulnerabilities** sau khi nâng cấp `sharp` lên phiên bản `0.35.6`.

## 3. Hạn chế bảo mật còn tồn tại

- Do kiến trúc trình duyệt và Web Push chuẩn, dữ liệu IndexedDB ngoại tuyến trên thiết bị cá nhân không mã hóa bằng khóa phần cứng riêng biệt; người dùng nên bật khóa màn hình trên iPhone và Windows.
- Mã truy cập cá nhân chỉ nên được lưu trong trình quản lý mật khẩu bảo mật (Apple Passwords, Bitwarden, 1Password) và có thể xoay vòng bất kỳ lúc nào qua `npm run auth:rotate-key` để thu hồi ngay toàn bộ phiên cũ.
