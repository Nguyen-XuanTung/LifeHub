# Báo cáo phát hành cuối cùng (Final Release Report)

Trạng thái phát hành hiện tại: **PRODUCTION VERIFIED / IOS DEVICE ACCEPTANCE PENDING**

Chưa gắn nhãn `RELEASE READY` vì còn hai bước nghiệm thu trực tiếp bởi chủ sở hữu: chạy lệnh `npm run auth:setup-key` trong terminal cục bộ để khởi tạo mã truy cập cá nhân 192-bit, đăng nhập thực tế và xác nhận nhận Web Push trên iPhone vật lý.

## 1. Tổng hợp hệ sinh thái 6 dự án

| Dự án | Repository | Branch | Provider | Production URL | Trạng thái | Chi phí |
| --- | --- | --- | --- | --- | --- | --- |
| LingoWild | `Nguyen-XuanTung/Pokemon` | `develop/lingowild` / `main` | GitHub Pages | `https://nguyen-xuantung.github.io/Pokemon/` | PRODUCTION HEALTHY | 0 đồng |
| SystemLab | `Nguyen-XuanTung/SystemLab` | `main` | GitHub Pages | `https://nguyen-xuantung.github.io/SystemLab/` | PRODUCTION HEALTHY | 0 đồng |
| Học AI with Tùng | `Nguyen-XuanTung/LearnAIWithTung` | `main` | GitHub Pages | `https://nguyen-xuantung.github.io/LearnAIWithTung/` | PRODUCTION HEALTHY | 0 đồng |
| HanPath | `Nguyen-XuanTung/HanPath` | `main` | Cloudflare Workers Free | `https://hanpath.hanpath.workers.dev/` | PRODUCTION HEALTHY (CI fixed `b80fa88`, run `47322969355`) | 0 đồng |
| IELTSPathway | `Nguyen-XuanTung/IELTSPathway` | `main` | Cloudflare Workers Free + D1 Free | `https://ielts-pathway.hanpath.workers.dev/` | PRODUCTION HEALTHY (Auth configured) | 0 đồng |
| LifeHub | `Nguyen-XuanTung/LifeHub` | `main` | Cloudflare Workers Free + D1 Free | `https://lifehub.hanpath.workers.dev/` | PRODUCTION VERIFIED / IOS DEVICE ACCEPTANCE PENDING | 0 đồng |

## 2. Phạm vi đã hoàn thành

### LifeHub (`https://lifehub.hanpath.workers.dev/`)

- Đầy đủ các màn hình: `Hôm nay`, `Ứng dụng`, `Tài liệu`, `Công việc và dự án`, `Lịch`, `Thống kê`, `Cài đặt`, `Đăng nhập`, `Trung tâm phát triển` và `/open/reminder/:occurrenceId`, bổ sung đồng bộ chuyển cảnh `lh-fade-in` và phản hồi chạm cảm ứng tôn trọng `prefers-reduced-motion`.
- Thư viện tài liệu cá nhân (`/documents`, schema `0006_document_library.sql`): quản lý metadata và đường dẫn 12 loại tài liệu (Google Drive Folder, Docs, Sheets, Slides, Forms, PDF, Notion, GitHub, OneDrive, Dropbox, Figma, Web); phân cấp bộ sưu tập cha/con với breadcrumb và xóa an toàn; liên kết nhanh mở thư mục Google Drive để tải tệp trực tiếp; bộ chọn `IconColorPicker`; ghim tài liệu/bộ sưu tập lên Hôm nay; liên kết với Công việc, Lịch, Nhắc nhở và Đồng hồ tập trung; tìm kiếm `Ctrl+K` và nhập nhanh `N`; đồng bộ ngoại tuyến Dexie v3 + `?since=` / `sync_tombstones`; xuất/nhập JSON và Web Share Target trên Android PWA (trên iOS Safari sử dụng sao chép/dán URL do giới hạn nền tảng).
- Hệ thống quản lý công việc (`/tasks`): Inbox, Hôm nay, Sắp tới, Quá hạn, Tất cả, Đã hoàn thành, Dự án/Lĩnh vực, Lưu trữ; Danh sách và Kanban; bước nhỏ (subtasks), sắp xếp lại thứ tự, thao tác hàng loạt, liên kết đồng bộ Task/Reminder/Calendar Event.
- Tự động đối soát danh mục hệ sinh thái idempotent theo phiên bản (`0005_catalog_reconciliation.sql`, `catalog_key`, `catalog_sync_state`): tài khoản cũ và mới đều có sẵn đủ 5 website mà không tạo trùng, bảo toàn mọi chỉnh sửa và tôn trọng thao tác xóa/lưu trữ; hỗ trợ mở trực tiếp trong 1 chạm trên Hôm nay và kéo thả sắp xếp trong Ứng dụng, kèm nút khôi phục mặc định trong Cài đặt.
- Vòng đời cập nhật PWA theo build ID thực tế (`/version.json`, cache tên theo `lifehub-shell-<buildId>`, `updateViaCache: 'none'`, tự kiểm tra khi mở/resume/online, chống reload loop, không xóa IndexedDB hay PushSubscription) kèm mục Cập nhật ứng dụng trong Cài đặt.
- Hạ tầng Cloudflare Workers Free + D1 `lifehub-db` (`c31fe445-7f4c-4a3d-a367-83efa4f10a57`), migration `0001` đến `0006`, phương thức đăng nhập cá nhân bằng mã truy cập 192-bit (`ACCESS_KEY_HASH`, không phụ thuộc Google Cloud), Cron Trigger `* * * * *` và security headers đầy đủ trên cả `/api/*` lẫn `public/_headers`.
- Telemetry Cron Trigger production thực tế thu qua `npx wrangler tail lifehub --format json`: `cron = "* * * * *"`, `scheduledTime = 1796383856000`, `outcome = "ok"`, `exceptions = []`, `cpuTime = 3 ms`, `wallTime = 435 ms`.

### HanPath CI Fix (`Nguyen-XuanTung/HanPath`)

- Xử lý xung đột peer dependency giữa `vitest@^3.0.7` và `@cloudflare/workers-utils` (`wrangler@4.171.0`) trong `package-lock.json` bằng cách cập nhật `vitest@^4.1.12` (commit `b80fa88`).
- GitHub Actions workflow `47322969355` hoàn tất `success` (cả job `Validate, Test, Build, and E2E` và `Deploy to Cloudflare Workers Free`), `https://hanpath.hanpath.workers.dev/api/health` trả `200 OK`.

### IELTSPathway (`https://ielts-pathway.hanpath.workers.dev/`)

- Triển khai trên Cloudflare Workers Free và D1 Free `ielts-pathway-db` (`07868a2b-4da5-4871-84c0-c4e4e4df823e`, khu vực APAC, kích thước ~24.8 MB).
- Nạp thành công schema cùng `8,695` `content_items`, `3,824` chỉ mục tìm kiếm `content_fts` và `3` `content_meta`; đã cấu hình `SESSION_SECRET` và chế độ fail-closed `AUTH_REQUIRED="true"`.
- Trạng thái xác minh live: `GET /api/health` -> `200` (`mode: "cloudflare_d1"`), `GET /api/auth/status` -> `200`, `GET /api/learning/dashboard` -> `503` fail-closed khi chưa đặt `AUTH_USERNAME` và `AUTH_PASSWORD_HASH`, `GET /` và `GET /reading` -> `200` kèm header bảo mật.
- Ghi chú minh bạch: quá trình commit/push trong thư mục local `ielts` đã được tạm dừng vì phát hiện một phiên làm việc khác đang chỉnh sửa đồng thời các tệp bên trong thư mục đó; bản đã deploy trên Cloudflare Worker hoạt động độc lập và đã được kiểm chứng live.

## 3. Hạng mục còn lại cần chủ sở hữu thực hiện

1. **Khởi tạo mã truy cập cá nhân cho LifeHub Production**:
   - Chạy `npm run auth:setup-key` trong terminal cục bộ tại thư mục `LifeHub` để tự động sinh mã 192-bit, nạp hash vào `ACCESS_KEY_HASH` trên Worker `lifehub` và lưu mã vào trình quản lý mật khẩu cá nhân.
2. **Nghiệm thu iPhone thật**: đăng nhập trực tiếp bằng mã truy cập cá nhân trong ứng dụng LifeHub trên Màn hình chính và thực hiện đủ 8 bước trong [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).
3. **Tài khoản đăng nhập cho IELTSPathway trên Cloudflare Worker (nếu cần)**:
   - Chạy `npm run auth:hash-password -- --pbkdf2` trong thư mục `ielts`, sau đó nạp `AUTH_USERNAME` và `AUTH_PASSWORD_HASH` lên Worker `ielts-pathway` bằng `npx wrangler secret put`.

## 4. Tóm tắt kiểm thử

- `npm run lint`, `npm run typecheck`, `npm run test:unit` (31/31), `npm run test:integration` (11/11), `npm run build`: PASS toàn bộ sau lần chỉnh sửa cuối.
- `npm run test:e2e`: PASS trên cả 4 project tách riêng (`mobile.spec.ts`, `desktop.spec.ts`, `documents.spec.ts`, `webkit.spec.ts`) với **0 test bị skip**.
- `npm run test:e2e:upgrade`: PASS trên cả Chromium và WebKit, bảo toàn đồng thời công việc, nhắc nhở, `document_collections` và `documents`.
- `node scripts/verify-ecosystem-live.mjs`: PASS `20/20` lượt kiểm tra trên cả 6 website production ở desktop (`1280x800`) và mobile (`390x844`), 0 lỗi console, 0 ảnh hỏng, 0 tràn ngang.
- `npm audit --audit-level=high`: 0 lỗ hổng bảo mật mức cao trở lên.
