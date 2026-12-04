# Hướng dẫn tích hợp hệ sinh thái LifeHub

LifeHub tách biệt hoàn toàn với các website hiện có như IELTSPathway, HanPath, LingoWild hay SystemLab. Việc tích hợp được thiết kế theo ba cấp độ tăng dần để không sửa mã nguồn của các dự án khác khi chưa cần thiết.

## Cấp độ 1: Tích hợp qua URL (Mặc định)

Hoạt động với mọi website HTTP hoặc HTTPS hợp lệ mà không cần sửa bất kỳ dòng code nào ở website đích:

- Launcher mở thẳng URL chính hoặc shortcut con (ví dụ `/writing/task-1`, `/study-plan?mode=daily`).
- Ghi nhận lượt mở ứng dụng (`sourceType: 'app_launch'`) và thời điểm mở gần nhất (`lastOpenedAt`) để phục vụ nhắc nhở không hoạt động (`inactivity`).
- Danh sách ứng dụng ban đầu trong [starterCatalog.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/shared/domain/starterCatalog.ts) chỉ chứa các route đã xác minh từ repository nguồn; những dự án chưa xác nhận URL production được để trống (`url: null`).

## Cấp độ 2: Integration Manifest có phiên bản (`lifehub-manifest/v1`)

Một website bên ngoài có thể tự nguyện công bố tệp JSON tĩnh (ví dụ tại `/.well-known/lifehub.json`) tuân theo `IntegrationManifestV1Schema` trong [validation.ts](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/shared/domain/validation.ts):

```json
{
  "schemaVersion": "lifehub-manifest/v1",
  "appName": "HanPath",
  "appVersion": "1.0.0",
  "routes": [
    { "label": "Daily Chinese", "path": "/study-plan?mode=daily" },
    { "label": "Ôn tập", "path": "/review" },
    { "label": "Từ vựng", "path": "/vocabulary" }
  ],
  "capabilities": ["quick_links", "learning_events"]
}
```

Người dùng khai báo URL manifest (HTTPS công khai) trong **Cài đặt > Tích hợp ứng dụng**. LifeHub dùng `safeFetchText` (chống SSRF, tối đa 64 KB, timeout 4 giây) để kiểm tra và lưu manifest.

## Cấp độ 3: Gửi sự kiện học tập (`lifehub-learning/v1`)

Khi một website học tập muốn đồng bộ thời gian học hoặc tiến độ thật về LifeHub:

1. Trong **Cài đặt > Tích hợp ứng dụng**, chọn ứng dụng và nhấn **Tạo API key tích hợp**. LifeHub hiển thị API key một lần duy nhất và chỉ lưu giá trị băm `SHA-256` trong bảng `integrations`.
2. Website nguồn gửi request `POST /api/integrations/events` với header `Authorization: Bearer <API_KEY>`:

```json
{
  "schemaVersion": "lifehub-learning/v1",
  "eventId": "hanpath-lesson-2026-12-04-01",
  "eventType": "lesson_completed",
  "durationSeconds": 1200,
  "occurredAt": "2026-12-04T07:30:00.000Z",
  "summary": {
    "unit": "HSK 3 Bài 4",
    "completedItems": 18
  }
}
```

3. Backend LifeHub chống trùng lặp dựa trên khóa duy nhất `(integration_id, external_event_id)` trong bảng `integration_events`, áp dụng rate limit 60 req/phút và ghi vào `activity_events` với `source_type = 'external_integration'`.

## Lưu ý cho các repository hiện có

- Repository `Nguyen-XuanTung/IELTSPathway`, `Nguyen-XuanTung/HanPath`, `Nguyen-XuanTung/Pokemon` (nhánh `develop/lingowild`) và `Nguyen-XuanTung/SystemLab` chưa được chỉnh sửa và không cần cấu hình Single Sign-On phức tạp trong phiên bản này.
- Khi cần tích hợp sâu cho IELTSPathway hoặc HanPath về sau, chỉ cần thêm một adapter nhỏ phía backend hoặc service sync gọi `POST /api/integrations/events` với `eventId` ổn định sau mỗi bài hoàn thành.
