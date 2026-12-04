# Kiến trúc hệ thống LifeHub

Tài liệu này mô tả ranh giới module, mô hình dữ liệu, cơ chế xác thực, lịch nhắc và luồng Web Push của LifeHub.

## Bối cảnh hệ thống

```mermaid
flowchart LR
  iPhone["iPhone PWA (Màn hình chính)"] -->|"HTTPS cùng origin"| Worker["Cloudflare Worker"]
  Desktop["Trình duyệt Windows"] -->|"HTTPS cùng origin"| Worker
  Worker -->|"Static Assets"| Assets["SPA Bundle + Service Worker"]
  Worker -->|"SQL tham số hóa"| D1["Cloudflare D1 (SQLite)"]
  Cron["Cron Trigger (* * * * *)"] -->|"scheduled()"| Worker
  Worker -->|"RFC 8291/8292 HTTPS POST"| Push["APNs / FCM / Autopush"]
  Push -->|"Web Push"| iPhone
  Worker -->|"OIDC PKCE + JWKS"| Google["Google OAuth"]
  ExtApp["Website học tập độc lập"] -->|"POST /api/integrations/events"| Worker
```

## Ranh giới module (Modular Monolith)

- `src/shared/domain`: toàn bộ kiểu dữ liệu, Zod schema, thuật toán lặp nhắc nhở và công việc (`recurrence.ts`), xử lý/chuẩn hóa đường dẫn và phân loại tài liệu (`documents.ts`), danh mục biểu tượng Lucide theo 12 nhóm và bảng màu (`icons.ts`), bộ phân tích nhập nhanh tiếng Việt (`quickCapture.ts`), tính giờ tập trung (`focus.ts`), tổng hợp thống kê trung thực (`analytics.ts`) và bộ phân tích/xuất ICS (`ics.ts`). Không phụ thuộc React, DOM hay Cloudflare API.
- `src/worker/infrastructure`: mã hóa Web Push (`webPush.ts`), xác thực Google OIDC JWKS (`googleOidc.ts`), tải metadata chống SSRF (`safeFetch.ts`) và bộ ánh xạ dữ liệu D1 (`db.ts`).
- `src/worker/middleware`: header bảo mật CSP/HSTS (`securityHeaders.ts`), xác thực session + CSRF (`auth.ts`) và rate limiting (`rateLimit.ts`). Tài nguyên tĩnh trên Cloudflare Assets áp dụng cùng tập header bảo mật qua `public/_headers`.
- `src/worker/application`: điều phối tác vụ gửi thông báo theo lịch (`schedulerService.ts`), đồng bộ một nguồn chân lý giữa công việc, nhắc nhở và lịch (`taskIntegrationService.ts`) và nghiệp vụ Thư viện tài liệu (`documentsService.ts`).
- `src/worker/routes`: tiếp nhận và kiểm tra dữ liệu cho các nhóm API (`/api/auth/*`, `/api/apps/*`, `/api/documents*`, `/api/document-collections*`, `/api/document-associations*`, `/api/tasks/*`, `/api/projects/*`, `/api/areas/*`, `/api/subtasks/*`, `/api/reminders/*`, `/api/push/*`, `/api/events/*`, `/api/goals/*`, `/api/focus/*`, `/api/analytics/*`, `/api/integrations/*`, `/api/backup/*`, `/api/sync/*`).
- `src/client`: giao diện React mobile-first và desktop (`TodayPage`, `AppsPage`, `DocumentsPage`, `TasksPage`, `CalendarPage`, `AnalyticsPage`, `SettingsPage`, `QuickCaptureDialog`, `CommandPalette`, `IconColorPicker`), bộ đệm ngoại tuyến Dexie v3 (`offlineDb.ts`) và Service Worker (`sw.ts`).

## Mô hình dữ liệu chính

Các tệp migration từ `0001_initial_schema.sql` đến [0006_document_library.sql](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/migrations/0006_document_library.sql) định nghĩa 28 bảng với khóa ngoại và chỉ mục:

- Xác thực: `users`, `sessions`, `device_pair_codes`, `rate_limits`.
- Ứng dụng: `categories`, `applications`, `application_shortcuts`, `catalog_sync_state`.
- Tài liệu cá nhân (`0006`): `document_collections` (lồng nhau `parent_id`, ghim/lưu trữ/xóa mềm), `documents` (URL đã kiểm tra hợp lệ, `normalized_url`, `doc_type`, `icon_value`, ghim/yêu thích/lưu trữ/thùng rác/`deleted_at`, `open_count`, `last_opened_at`), `document_tags`, `document_associations` (liên kết công việc, dự án, sự kiện lịch, nhắc nhở, mục tiêu, phiên tập trung) và `sync_tombstones` cho đồng bộ xóa đa thiết bị.
- Công việc và dự án: `areas`, `projects` (bổ sung `icon_value`), `tasks`, `task_subtasks` (kèm cột liên kết `task_id` trên `reminders`, `calendar_events`, `focus_sessions`).
- Lịch và nhắc nhở: `reminders` (index `idx_reminders_due`, bổ sung `document_id`), `reminder_occurrences` (khóa duy nhất `idempotency_key`), `push_subscriptions`, `notification_deliveries` (index `idx_deliveries_dispatch`), `calendar_events` (index `idx_events_range`).
- Mục tiêu, tập trung và thống kê: `goals`, `goal_checkins`, `focus_sessions` (bổ sung `document_id`, `collection_id`), `activity_events` (index `idx_activity_time`), `user_settings`.
- Tích hợp và đồng bộ: `integrations`, `integration_events`, `sync_idempotency`.

## Đồng bộ một nguồn chân lý (Task, Reminder, Calendar)

- Mỗi công việc khi bật đồng bộ nhắc nhở hoặc đưa lên lịch sẽ liên kết đúng một bản ghi `reminders` (`task_id`) và một bản ghi `calendar_events` (`task_id`). Cập nhật tiêu đề, ngày giờ hay mức ưu tiên trên công việc sẽ cập nhật tại chỗ bản ghi liên kết thay vì tạo bản sao.
- Hoàn thành công việc không lặp sẽ đánh dấu xong sự kiện lịch và tắt (`is_enabled = 0`, `next_run_utc = NULL`) nhắc nhở liên kết để tránh thông báo thừa.
- Hoàn thành công việc lặp (hằng ngày, ngày làm việc, hằng tuần, cách ngày, hằng tháng) tự động tính ngày hạn kế tiếp, đặt lại trạng thái bước nhỏ và cập nhật lịch nhắc kế tiếp.
- Lưu trữ hoặc xóa dự án không làm mất công việc con (`project_id` được giữ nguyên hoặc chuyển về `NULL`).

## Cơ chế xác thực và liên kết iPhone PWA

Trên iOS, ứng dụng cài từ Màn hình chính chạy trong container tách biệt cookie với Safari. Để đăng nhập an toàn mà không cần bỏ qua bảo mật cookie:

```mermaid
sequenceDiagram
  participant Safari as Trình duyệt đã đăng nhập
  participant API as LifeHub Worker
  participant PWA as iPhone PWA (Màn hình chính)

  Safari->>API: POST /api/auth/pair/create
  API-->>Safari: Mã 8 ký tự (hiệu lực 120s, lưu SHA-256)
  PWA->>API: POST /api/auth/pair/redeem (code)
  API->>API: Kiểm tra TTL và đánh dấu consumed_at
  API-->>PWA: Set-Cookie lh_session (HttpOnly) + lh_csrf
```

## Bộ máy nhắc nhở và đường đi Web Push

```mermaid
sequenceDiagram
  participant Cron as Cron mỗi phút
  participant Sched as schedulerService
  participant D1 as Cloudflare D1
  participant Push as Push Service (APNs/FCM)
  participant SW as Service Worker

  Cron->>Sched: scheduled()
  Sched->>D1: Lấy tối đa 5 reminder đến hạn qua idx_reminders_due
  Sched->>D1: INSERT OR IGNORE reminder_occurrences (idempotency_key)
  Sched->>D1: Tạo notification_deliveries cho các subscription active
  Sched->>D1: Claim lease 90s cho tối đa 3 delivery
  Sched->>Push: POST payload mã hóa aes128gcm + VAPID ES256
  alt 201 Accepted
    Sched->>D1: Đánh dấu accepted
  else 404 / 410 Gone
    Sched->>D1: Đánh dấu subscription expired
  else 429 / 5xx
    Sched->>D1: Lập lịch retry có giới hạn (tối đa 3 lần)
  end
  Push-->>SW: push event
  SW-->>SW: showNotification() với handoffPath cùng origin
```

Khi người dùng chạm vào thông báo, `notificationclick` lưu thông tin vào cache `lifehub-handoff-v1` (phòng trường hợp PWA bị đóng hoàn toàn và iOS mở về `start_url`) rồi điều hướng tới `/open/reminder/:occurrenceId`. Trang đích xác thực lại URL đã đăng ký trước khi hiển thị nút mở website ngoài.

## Chiến lược ngoại tuyến và đồng bộ

- Service Worker (`sw.ts`) cache app shell và tài nguyên tĩnh (`/assets/*`, `/icons/*`). Các đường dẫn `/api/*` không bao giờ lưu vào Cache API để tránh lộ dữ liệu cá nhân.
- Trạng thái ứng dụng được đồng bộ về IndexedDB (Dexie). Khi ngoại tuyến, thao tác chỉnh sửa ứng dụng được đưa vào hàng đợi `outbox` kèm `mutationId` và `baseVersion`. Khi có mạng trở lại, `POST /api/sync/push` kiểm tra `baseVersion`; nếu phát hiện phiên bản trên máy chủ mới hơn, hệ thống trả về danh sách xung đột để người dùng quyết định thay vì ghi đè âm thầm.
- Khi đăng xuất hoặc nhận mã `401`, toàn bộ bảng IndexedDB và cache riêng tư bị xóa sạch.
