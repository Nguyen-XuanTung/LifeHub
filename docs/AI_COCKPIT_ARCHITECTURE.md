# Kiến trúc tích hợp AI Cockpit trong LifeHub

## 1. Phân tách trách nhiệm

- **AI Cockpit (`Nguyen-XuanTung/AI_Cockpit`)**: Giữ toàn bộ database D1 riêng (`ai-cockpit-db`), logic chuẩn hóa quota (`src/shared/providers`), lưu snapshot lịch sử, quản lý thiết bị Companion và dashboard độc lập.
- **LifeHub (`Nguyen-XuanTung/LifeHub`)**: Thêm module giao diện `/ai-cockpit`, route proxy kiểm soát quyền chủ sở hữu (`/api/ai-cockpit/*`), endpoint nhận webhook có chữ ký HMAC (`/api/ai-cockpit/webhook/alert`) và bảng `ai_cockpit_alert_deliveries` (`migrations/0007_ai_cockpit_alerts.sql`) để hoãn thông báo trong giờ yên tĩnh.

## 2. Giao tiếp và khả năng chịu lỗi

- Toàn bộ gọi sang AI Cockpit dùng `AI_COCKPIT_API_URL` và Bearer token phía server `AI_COCKPIT_SERVICE_TOKEN` với timeout 5 giây.
- Khi AI Cockpit chưa cấu hình hoặc ngừng phản hồi, `GET /api/ai-cockpit/overview` trả về `{ available: false }` để giao diện hiển thị thông báo ngoại tuyến nhẹ nhàng và bảo toàn 100% các module còn lại của LifeHub (`Today`, `Tasks`, `Documents`, `Calendar`, `Reminders`, `Apps`).
- Từ LifeHub, bấm **Mở dashboard đầy đủ** sẽ xin một token handoff dùng một lần (hiệu lực 60 giây) qua `POST /api/v1/auth/handoff/create` để mở thẳng dashboard AI Cockpit mà không cần nhập lại mã truy cập.
