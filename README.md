# LifeHub

LifeHub là trung tâm quản lý hệ sinh thái ứng dụng web cá nhân dành cho iPhone (PWA) và máy tính Windows. Sản phẩm đóng vai trò bộ mở nhanh website, lịch học tập, đồng hồ tập trung và hệ thống gửi nhắc nhở Web Push thực sự, trong khi mỗi website chuyên biệt vẫn giữ nguyên repository, dữ liệu và deployment độc lập.

## Ảnh chụp màn hình thực tế

| Di động (390x844, Sáng) | Di động (390x844, Tối) |
| --- | --- |
| ![Màn hình Hôm nay trên di động chế độ sáng](docs/screenshots/mobile-today-light.png) | ![Màn hình Hôm nay trên di động chế độ tối](docs/screenshots/mobile-today-dark.png) |

| Desktop (1440x900, Sáng) | Quản lý công việc (Sáng) |
| --- | --- |
| ![Màn hình Hôm nay trên desktop](docs/screenshots/desktop-today-light.png) | ![Màn hình Công việc và dự án](docs/screenshots/desktop-tasks-light.png) |

| Quản lý công việc (Tối) | Tìm kiếm nhanh Ctrl+K |
| --- | --- |
| ![Màn hình Công việc chế độ tối](docs/screenshots/desktop-tasks-dark.png) | ![Bảng tìm kiếm và điều hướng nhanh](docs/screenshots/desktop-command-palette.png) |

| Thư viện tài liệu (Sáng) | Thư viện tài liệu (Tối) |
| --- | --- |
| ![Màn hình Tài liệu chế độ sáng](docs/screenshots/desktop-documents-light.png) | ![Màn hình Tài liệu chế độ tối](docs/screenshots/desktop-documents-dark.png) |

| Thư viện ứng dụng và KnowledgeVerse | Lối tắt KnowledgeVerse |
| --- | --- |
| ![Màn hình Ứng dụng có KnowledgeVerse](docs/screenshots/kv-apps-desktop-light.png) | ![Hộp thoại lối tắt KnowledgeVerse](docs/screenshots/kv-shortcuts-desktop.png) |

## Hệ sinh thái cá nhân đã kết nối

| Dự án | Repository | Branch | Triển khai | Trạng thái | URL Production |
| --- | --- | --- | --- | --- | --- |
| LingoWild | `Nguyen-XuanTung/Pokemon` | `develop/lingowild` / `main` | GitHub Pages | PRODUCTION HEALTHY | `https://nguyen-xuantung.github.io/Pokemon/` |
| SystemLab | `Nguyen-XuanTung/SystemLab` | `main` | GitHub Pages | PRODUCTION HEALTHY | `https://nguyen-xuantung.github.io/SystemLab/` |
| Học AI with Tùng | `Nguyen-XuanTung/LearnAIWithTung` | `main` | GitHub Pages | PRODUCTION HEALTHY | `https://nguyen-xuantung.github.io/LearnAIWithTung/` |
| HanPath | `Nguyen-XuanTung/HanPath` | `main` | Cloudflare Workers Free | PRODUCTION HEALTHY (CI fixed `b80fa88`) | `https://hanpath.hanpath.workers.dev/` |
| LifeHub | `Nguyen-XuanTung/LifeHub` | `main` | Cloudflare Workers Free + D1 Free | PRODUCTION VERIFIED / IOS DEVICE ACCEPTANCE PENDING | `https://lifehub.hanpath.workers.dev/` |
| IELTSPathway | `Nguyen-XuanTung/IELTSPathway` | `main` | Cloudflare Workers Free + D1 Free | PRODUCTION HEALTHY (Auth configured) | `https://ielts-pathway.hanpath.workers.dev/` |
| KnowledgeVerse | `Nguyen-XuanTung/KnowledgeVerse` | `main` | Cloudflare Workers Free + D1 Free | PRODUCTION HEALTHY | `https://knowledgeverse.hanpath.workers.dev/` |
| AI Cockpit | `Nguyen-XuanTung/AI_Cockpit` | `main` | Cloudflare Workers Free + D1 Free | Tích hợp trực tiếp tại `/ai-cockpit` | `https://ai-cockpit.hanpath.workers.dev/` |

## Tính năng đã triển khai

- Màn hình Hôm nay: hiển thị ứng dụng đã ghim (chạm một lần mở trực tiếp website đích, nút phụ hoặc nhấn giữ mở lối tắt nhanh), việc hôm nay và quá hạn kèm thêm nhanh, nhắc nhở sắp tới với nút hoàn thành/nhắc lại sau/bỏ qua, mục tiêu học tập, hoạt động trong ngày, ứng dụng mở gần đây và tùy chỉnh bố cục hiển thị.
- Công việc, Dự án và Lĩnh vực (`/tasks`): chế độ xem Inbox, Hôm nay, Sắp tới, Quá hạn, Tất cả, Đã hoàn thành, Dự án, Lưu trữ; chuyển đổi giữa Danh sách và Bảng Kanban (kéo thả và nút di chuyển trên điện thoại); quản lý bước nhỏ (subtasks), sắp xếp thứ tự, thao tác hàng loạt, liên kết dự án/ứng dụng/lịch/nhắc nhở đồng bộ một nguồn chân lý.
- Ghi nhận nhanh và Bảng lệnh (`N` / `Ctrl+K`): phân tích văn bản tiếng Việt tự nhiên (ngày, giờ, mức ưu tiên, lặp lại, ứng dụng liên kết, thẻ `#tag`) và tìm kiếm hợp nhất toàn bộ ứng dụng, công việc, dự án, nhắc nhở, sự kiện.
- Thư viện ứng dụng và tự đồng bộ hệ sinh thái: tự động đối soát idempotent theo `catalog_key` và `catalog_sync_state` (`STARTER_CATALOG_VERSION = 4`: tài khoản mới và cũ tự có đủ 7 ứng dụng gồm IELTSPathway, HanPath, LingoWild, SystemLab, Học AI with Tùng, KnowledgeVerse và AI Cockpit mà không ghi đè tùy chỉnh, tôn trọng xóa/lưu trữ, hỗ trợ khôi phục và cảnh báo trùng URL trong Cài đặt/Ứng dụng); thêm mới bằng URL chống SSRF, kéo thả sắp xếp thứ tự, chế độ lưới/danh sách, tìm kiếm và thêm/sửa/xóa/sắp xếp lối tắt con.
- AI Cockpit (`/ai-cockpit`): module tích hợp trực tiếp theo dõi hạn mức Google Antigravity, gói Google AI, thời điểm reset theo giờ Việt Nam, lịch sử 7 ngày và cảnh báo Web Push tôn trọng giờ yên tĩnh (chỉ dành cho chủ sở hữu LifeHub; xem [docs/AI_COCKPIT_USER_GUIDE_VI.md](docs/AI_COCKPIT_USER_GUIDE_VI.md)).
- Vòng đời cập nhật PWA chuẩn cho iOS và Desktop: gắn build ID thực tế từ git SHA vào cả bundle client, `sw.js` và `/version.json` (`Cache-Control: no-store`), `updateViaCache: 'none'`, tự kiểm tra khi mở lại ứng dụng (`visibilitychange`, `pageshow`, `online`) hoặc nhấn kiểm tra trong Cài đặt, chống reload loop, chỉ tự cập nhật khi an toàn và không xóa IndexedDB hay PushSubscription.
- Bộ máy nhắc nhở và Web Push: hỗ trợ 10 kiểu lặp (một lần, hằng ngày, theo thứ, hằng tuần, chu kỳ N ngày, ngày trong tháng xử lý cuối tháng và năm nhuận, trước hạn chót, sau thời gian chưa mở app, mục tiêu chưa xong, nhắc nhở cá nhân), giờ yên tĩnh (quiet hours), múi giờ `Asia/Ho_Chi_Minh`, mã hóa RFC 8291 (`aes128gcm`) và ký VAPID RFC 8292 thuần Web Crypto.
- Lịch và mục tiêu: xem theo lịch trình (agenda), tuần, tháng, hạn chót; tạo/sửa/xóa sự kiện và mục tiêu; hiển thị công việc đến hạn tránh đếm trùng với sự kiện liên kết; nhập và xuất tệp `.ics`.
- Thư viện tài liệu cá nhân (`/documents`, hiển thị **Tài liệu**): quản lý metadata và đường dẫn Google Drive (Folder, Docs, Sheets, Slides, Forms), PDF, Notion, GitHub, OneDrive, Dropbox, Figma, liên kết web; phân cấp bộ sưu tập cha/con kèm đường dẫn breadcrumb, 6 góc nhìn thông minh (Tất cả, Bộ sưu tập, Yêu thích, Gần đây, Đã lưu trữ, Thùng rác), nhận diện trùng URL đã chuẩn hóa, chế độ Lưới/Danh sách/Thu gọn, tìm kiếm phím `/`, kéo thả/nút di chuyển sắp xếp thứ tự, ghim tài liệu và bộ sưu tập lên màn hình Hôm nay, mở 1 chạm kèm ghi nhận lượt mở, mở nhanh thư mục Google Drive để tải tệp lên, chọn biểu tượng và màu sắc tùy chỉnh (`IconColorPicker`), liên kết hai chiều với Công việc, Lịch, Nhắc nhở Web Push, Đồng hồ tập trung, Ghi nhận nhanh (`N`), Bảng lệnh (`Ctrl+K`), xuất/nhập JSON tài liệu và hỗ trợ Android Web Share Target.
- Đồng bộ ngoại tuyến và bảo mật: Web App Manifest, Service Worker, Dexie IndexedDB v3 (lưu ngoại tuyến ứng dụng, tài liệu, bộ sưu tập, liên kết thực thể, công việc, dự án, lĩnh vực và hàng đợi mutation hỗ trợ đồng bộ gia tăng `?since=` + `sync_tombstones`), sao lưu/khôi phục JSON, đăng nhập bằng mã truy cập cá nhân 192-bit (lưu hash SHA-256 salted trong Worker Secret, tự động thu hồi phiên cũ khi đổi mã), mã ghép nối thiết bị 120 giây, CSRF token, rate limit, khóa brute-force và header bảo mật qua `public/_headers`. Google OAuth được giữ làm tùy chọn bổ sung.

## Kiến trúc và công nghệ

- Frontend: React 19, TypeScript strict mode, Vite 7, React Router 7, Tailwind CSS 4, Radix UI Dialog, Lucide Icons, Dexie.
- Backend và lưu trữ: Cloudflare Workers (Static Assets + API cùng origin), Cloudflare D1 (SQLite), Cloudflare Cron Triggers (`* * * * *`), Web Crypto API cho Web Push và `jose` cho Google OIDC.
- Kiểm thử và chất lượng: Vitest (unit và integration với `getPlatformProxy`), Playwright (E2E và kiểm tra responsive 8 kích thước màn hình), ESLint, Prettier.

Chi tiết kiến trúc xem tại [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Phát triển cục bộ

Yêu cầu: Node.js 24 trở lên, npm 11 trở lên.

```bash
npm ci
Copy-Item .dev.vars.example .dev.vars
node scripts/generate-vapid.mjs
```

Dán cặp `VAPID_PUBLIC_KEY` và `VAPID_PRIVATE_KEY` vừa tạo vào `.dev.vars`, sau đó khởi tạo D1 cục bộ và chạy ứng dụng:

```bash
npm run db:migrate:local
npm run build
npm run dev:worker
```

Mở `http://127.0.0.1:8787` và chọn nút đăng nhập phiên phát triển (chỉ hoạt động ở localhost khi `ENVIRONMENT=development` và `AUTH_DEV_BYPASS_ENABLED=true`).

## Kiểm thử

```bash
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:e2e
npm run test:e2e:upgrade
```

Báo cáo chi tiết xem tại [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Triển khai và chi phí

LifeHub đã được triển khai trên Cloudflare Workers Free và D1 Free tại địa chỉ `https://lifehub.hanpath.workers.dev` (chi phí vận hành 0 đồng/tháng).

Hướng dẫn thiết lập mã truy cập cá nhân và triển khai xem tại [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), hướng dẫn cài đặt trên iPhone xem tại [docs/IPHONE_SETUP_VI.md](docs/IPHONE_SETUP_VI.md).

## Giới hạn hiện tại

- Trên iOS, thông báo Web Push chỉ hoạt động khi người dùng thêm LifeHub vào Màn hình chính và mở từ biểu tượng đó.
- Cron Trigger miễn phí của Cloudflare chạy tối đa 1 lần mỗi phút (`* * * * *`) với độ trễ vài giây và không tự retry nếu invocation lỗi; Worker đã gắn `MAX_DELIVERIES_PER_TICK = 3` để nằm trong ngưỡng CPU 10 ms/lần chạy (telemetry production thực tế đo được `cpuTime = 3 ms`, `wallTime = 435 ms`, `outcome = ok`).
- Thông báo push thực tế trên iPhone vật lý đang ở trạng thái chờ nghiệm thu thủ công bởi chủ sở hữu.
