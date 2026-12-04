# Báo cáo phát hành cuối cùng (Final Release Report)

Trạng thái phát hành hiện tại: **PRODUCTION DEPLOYED / IOS DEVICE VERIFICATION PENDING**

Chưa gắn nhãn `RELEASE READY` vì còn hai bước nghiệm thu thủ công do chủ sở hữu thực hiện trên trình duyệt/thiết bị cá nhân: cấu hình Google OAuth Client ID/Secret trên Cloudflare Worker và kiểm thử Web Push thực tế trên iPhone vật lý.

## 1. Tổng hợp hệ sinh thái 6 dự án

| Dự án | Repository | Branch | Provider | Production URL | Trạng thái | Chi phí |
| --- | --- | --- | --- | --- | --- | --- |
| LingoWild | `Nguyen-XuanTung/Pokemon` | `develop/lingowild` / `main` | GitHub Pages | `https://nguyen-xuantung.github.io/Pokemon/` | PRODUCTION HEALTHY | 0 đồng |
| SystemLab | `Nguyen-XuanTung/SystemLab` | `main` | GitHub Pages | `https://nguyen-xuantung.github.io/SystemLab/` | PRODUCTION HEALTHY | 0 đồng |
| Học AI with Tùng | `Nguyen-XuanTung/LearnAIWithTung` | `main` | GitHub Pages | `https://nguyen-xuantung.github.io/LearnAIWithTung/` | PRODUCTION HEALTHY | 0 đồng |
| HanPath | `Nguyen-XuanTung/HanPath` | `main` | Cloudflare Workers Free | `https://hanpath.hanpath.workers.dev/` | PRODUCTION HEALTHY | 0 đồng |
| LifeHub | `Nguyen-XuanTung/LifeHub` | `main` | Cloudflare Workers Free + D1 Free | `https://lifehub.hanpath.workers.dev/` | PRODUCTION DEPLOYED / IOS DEVICE VERIFICATION PENDING | 0 đồng |
| IELTSPathway | `Nguyen-XuanTung/IELTSPathway` | `main` | Render Free + Turso Free | Chưa cấu hình | DEPLOYMENT BLOCKED | 0 đồng (dự kiến) |

## 2. Phạm vi đã hoàn thành trên LifeHub

- Đầy đủ các màn hình: `Hôm nay`, `Ứng dụng`, `Công việc và dự án`, `Lịch`, `Thống kê`, `Cài đặt`, `Đăng nhập`, `Trung tâm phát triển` (tùy chọn) và `/open/reminder/:occurrenceId`.
- Hệ thống quản lý công việc hoàn chỉnh (`/tasks`): Inbox, Hôm nay, Sắp tới, Quá hạn, Tất cả, Đã hoàn thành, Dự án/Lĩnh vực, Lưu trữ; xem Danh sách hoặc Kanban; bước nhỏ (subtasks), sắp xếp lại thứ tự, thao tác hàng loạt và đồng bộ một nguồn chân lý giữa Task, Reminder và Calendar Event.
- Hộp Ghi nhận nhanh tiếng Việt (phím `N`) và Bảng lệnh tìm kiếm hợp nhất (`Ctrl+K` / nút tìm kiếm).
- Hỗ trợ Light/Dark mode, responsive từ `320px` đến `1440px` và hướng ngang, Dexie v2 offline cache + outbox sync, ICS import/export và JSON backup/restore.
- Triển khai thực tế lên Cloudflare Workers Free (`https://lifehub.hanpath.workers.dev`), tạo remote D1 `lifehub-db` (`c31fe445-7f4c-4a3d-a367-83efa4f10a57`), chạy migration `0001` đến `0003`, kích hoạt Cron `* * * * *`, nạp 4 secret (`OWNER_EMAIL`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) và áp dụng security headers trên cả API lẫn static assets (`public/_headers`).

## 3. Hạng mục còn lại cần chủ sở hữu thực hiện

1. **Google OAuth cho LifeHub Production**:
   - Tạo Web OAuth Client trong Google Cloud Console với `Authorized JavaScript origins = https://lifehub.hanpath.workers.dev` và `Authorized redirect URIs = https://lifehub.hanpath.workers.dev/api/auth/google/callback`.
   - Chạy `npx wrangler secret put GOOGLE_CLIENT_ID` và `npx wrangler secret put GOOGLE_CLIENT_SECRET`.
2. **Nghiệm thu iPhone thật**: thực hiện đủ 8 bước trong [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md) trên `https://lifehub.hanpath.workers.dev`.
3. **IELTSPathway (tùy chọn khi sẵn sàng deploy)**: thiết lập Render Free deploy hook và Turso Free database secrets rồi chạy deploy trên repository `IELTSPathway`.

## 4. Bằng chứng kiểm thử sau thay đổi cuối cùng

- `npm run lint`: PASS (0 lỗi, 0 cảnh báo).
- `npm run typecheck`: PASS (`tsconfig.app.json` và `tsconfig.worker.json`).
- `npm run test:unit`: PASS (2 tệp, 19/19 test đạt).
- `npm run test:integration`: PASS (1 tệp, 7/7 test đạt trên D1 cục bộ).
- `npm run build`: PASS (entry JS 106.29 kB gzip, CSS 7.36 kB gzip, SW 1.30 kB gzip).
- `npm run test:e2e`: PASS (`chromium-mobile`, `chromium-desktop` và `webkit-mobile` WebKit 27.2 đều đạt, 0 tràn ngang trên toàn bộ viewport từ `320px` đến `1440px`).
- `node scripts/verify-ecosystem-live.mjs`: PASS trên cả 5 website đang live (`LingoWild`, `SystemLab`, `LearnAIWithTung`, `HanPath`, `LifeHub`) ở 1280x800 và 390x844.
- `npm audit --audit-level=high`: 0 lỗ hổng trên cả devDependencies lẫn runtime dependencies.
