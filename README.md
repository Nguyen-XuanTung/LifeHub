# LifeHub

LifeHub là trung tâm quản lý hệ sinh thái ứng dụng web cá nhân dành cho iPhone (PWA) và máy tính Windows. Sản phẩm đóng vai trò bộ mở nhanh website, lịch học tập, đồng hồ tập trung và hệ thống gửi nhắc nhở Web Push thực sự, trong khi mỗi website chuyên biệt vẫn giữ nguyên repository, dữ liệu và deployment độc lập.

## Ảnh chụp màn hình thực tế

| Di động (390x844, Sáng) | Di động (390x844, Tối) |
| --- | --- |
| ![Màn hình Hôm nay trên di động chế độ sáng](docs/screenshots/mobile-today-light.png) | ![Màn hình Hôm nay trên di động chế độ tối](docs/screenshots/mobile-today-dark.png) |

| Desktop (1440x900, Sáng) | Thống kê và tập trung |
| --- | --- |
| ![Màn hình Hôm nay trên desktop](docs/screenshots/desktop-today-light.png) | ![Màn hình Thống kê và tập trung](docs/screenshots/desktop-analytics-light.png) |

## Tính năng đã triển khai

- Màn hình Hôm nay: hiển thị ứng dụng đã ghim (mở tối đa 2 thao tác), nhắc nhở sắp tới với nút hoàn thành/nhắc lại sau/bỏ qua, mục tiêu học tập, hoạt động trong ngày, ứng dụng mở gần đây và tùy chỉnh bố cục hiển thị.
- Thư viện ứng dụng: thêm mới bằng URL (có trích xuất metadata chống SSRF hoặc nhập tay), gán danh mục, thẻ, biểu tượng Lucide, màu nhận diện, ghim, yêu thích, ẩn, lưu trữ, sắp xếp thứ tự, tìm kiếm, chuyển chế độ lưới/danh sách, quản lý shortcut con và nhập gợi ý hệ sinh thái ban đầu (IELTSPathway, HanPath, LingoWild, SystemLab).
- Bộ máy nhắc nhở và Web Push: hỗ trợ 10 kiểu lặp (một lần, hằng ngày, theo thứ, hằng tuần, chu kỳ N ngày, ngày trong tháng xử lý cuối tháng và năm nhuận, trước hạn chót, sau thời gian chưa mở app, mục tiêu chưa xong, nhắc nhở cá nhân), giờ yên tĩnh (quiet hours), múi giờ `Asia/Ho_Chi_Minh`, mã hóa RFC 8291 (`aes128gcm`) và ký VAPID RFC 8292 thuần Web Crypto.
- Lịch và mục tiêu: xem theo lịch trình (agenda), tuần, tháng, hạn chót; tạo/sửa/xóa sự kiện và mục tiêu; nhập và xuất tệp `.ics`.
- Đồng hồ tập trung và thống kê: Pomodoro, tập trung sâu, nghỉ ngắn/dài và tùy chỉnh tính theo mốc thời gian thực (tự khôi phục khi mở lại); biểu đồ nhiệt 12 tuần, tổng kết 4 tuần và phân tách rõ nguồn số liệu (lượt mở website, timer, tự khai báo, tích hợp).
- PWA và đồng bộ ngoại tuyến: Web App Manifest, Service Worker lưu cache app shell và điều hướng chạm thông báo về route cùng origin (`/open/reminder/:occurrenceId`), hàng đợi ngoại tuyến Dexie IndexedDB có phát hiện xung đột phiên bản và sao lưu/khôi phục JSON.
- Xác thực và bảo mật: Google OAuth 2.0 / OIDC (PKCE S256, JWKS RS256, kiểm tra `OWNER_EMAIL` và khóa `google_sub`), mã liên kết thiết bị dùng một lần (120 giây) cho container PWA trên iPhone, CSRF token, rate limit và header bảo mật CSP.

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
```

Báo cáo chi tiết xem tại [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## Triển khai và chi phí

LifeHub được thiết kế để chạy hoàn toàn trong gói miễn phí Cloudflare Workers Free, Cloudflare D1 Free, Cron Triggers, Google OAuth và Web Push chuẩn WebKit (0 đồng/tháng với nhu cầu cá nhân).

Hướng dẫn triển khai production xem tại [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), hướng dẫn cài đặt trên iPhone xem tại [docs/IPHONE_SETUP_VI.md](docs/IPHONE_SETUP_VI.md).

## Giới hạn hiện tại

- Trên iOS, thông báo Web Push chỉ hoạt động khi người dùng thêm LifeHub vào Màn hình chính và mở từ biểu tượng đó.
- Cron Trigger miễn phí của Cloudflare chạy tối đa 1 lần mỗi phút với độ trễ vài giây và không tự retry nếu invocation lỗi; Worker đã gắn `MAX_DELIVERIES_PER_TICK = 3` để nằm trong ngưỡng CPU 10 ms/lần chạy.
- Thông báo push thực tế trên iPhone vật lý đang ở trạng thái chờ nghiệm thu thủ công bởi chủ sở hữu.
