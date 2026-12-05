# Đánh giá bảo mật tích hợp AI Cockpit trong LifeHub

## 1. Phân quyền chủ sở hữu (Owner-Only Isolation)

- Toàn bộ `/api/ai-cockpit/*` kiểm tra `isLifeHubOwner(auth, env)` so sánh email của phiên đăng nhập với `OWNER_EMAIL`.
- Nếu có người dùng LifeHub khác đăng nhập hợp lệ, mọi yêu cầu đọc và ghi tới `/api/ai-cockpit/*` đều bị từ chối với mã `403 FORBIDDEN_OWNER`.

## 2. Bảo vệ Secret và Credential

- Không lưu `AI_COCKPIT_SERVICE_TOKEN` hoặc `AI_COCKPIT_WEBHOOK_SECRET` trong frontend JavaScript hay `localStorage`.
- Không lưu Google OAuth access token hoặc refresh token trong D1 của LifeHub.
- Không sửa đổi các bảng dữ liệu người dùng, công việc, tài liệu hay nhắc nhở hiện có (`0007_ai_cockpit_alerts.sql` chỉ thêm 1 bảng mới).

## 3. Bảo vệ Webhook Cảnh báo

- `POST /api/ai-cockpit/webhook/alert` xác thực chữ ký HMAC-SHA256 (`X-AI-Cockpit-Signature`), kiểm tra cửa sổ thời gian 300 giây (`X-AI-Cockpit-Timestamp`) và chặn phát lại theo khóa duy nhất `event_id` (trả `409 DUPLICATE_EVENT` nếu gửi lại).
- Tuân thủ `quiet_hours` và `lockscreen_privacy` trong `user_settings` của LifeHub trước khi phát Web Push tới iPhone/Android.
