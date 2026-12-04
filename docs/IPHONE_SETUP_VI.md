# Hướng dẫn cài đặt và kiểm thử trên iPhone (iOS PWA)

Tài liệu này hướng dẫn cài LifeHub lên Màn hình chính của iPhone (yêu cầu iOS 16.4 trở lên) và kích hoạt thông báo Web Push.

## 1. Điều kiện tiên quyết

- LifeHub phải được truy cập qua HTTPS có chứng chỉ hợp lệ tại URL `https://lifehub.hanpath.workers.dev`.
- Trước khi đăng nhập bằng Google trên iPhone, hãy đảm bảo chủ sở hữu đã hoàn tất bước cấu hình `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` theo [docs/DEPLOYMENT.md](DEPLOYMENT.md).
- Phải mở trang bằng trình duyệt **Safari** trên iPhone (không dùng trình duyệt nhúng trong ứng dụng nhắn tin).

## 2. Cài LifeHub lên Màn hình chính

1. Mở URL LifeHub bằng Safari trên iPhone.
2. Nhấn nút **Chia sẻ** (biểu tượng hình vuông có mũi tên hướng lên ở thanh dưới cùng).
3. Cuộn xuống và chọn **Thêm vào Màn hình chính** (Add to Home Screen).
4. Kiểm tra tên **LifeHub**, nhấn **Thêm**.
5. Đóng tab Safari và mở ứng dụng từ biểu tượng **LifeHub** vừa xuất hiện trên Màn hình chính.

## 3. Đăng nhập vào container PWA trên iPhone

Do iOS tách biệt cookie giữa Safari và ứng dụng Màn hình chính, bạn có hai cách đăng nhập:

- Cách 1 (khuyến nghị khi Google OAuth chặn hoặc mở trình duyệt ngoài):
  1. Đăng nhập LifeHub trên trình duyệt máy tính hoặc Safari bằng Google.
  2. Vào **Cài đặt**, nhấn **Tạo mã liên kết** (mã gồm 8 ký tự có hiệu lực 120 giây).
  3. Mở LifeHub từ biểu tượng Màn hình chính trên iPhone, chọn **Đăng nhập bằng mã liên kết thiết bị**, nhập mã và xác nhận.
- Cách 2: Nhấn **Đăng nhập bằng Google** trực tiếp nếu phiên bản iOS hiện tại hoàn tất chuyển hướng trong cùng container.

## 4. Bật thông báo Web Push

1. Trong ứng dụng LifeHub mở từ Màn hình chính, vào mục **Cài đặt**.
2. Kiểm tra phần **Thông báo Web Push**: mục *Chế độ PWA* phải hiển thị **Đã cài Màn hình chính** và *Hỗ trợ Push API* hiển thị **Có hỗ trợ**.
3. Nhập tên thiết bị (ví dụ `iPhone cá nhân`) và nhấn nút **Bật thông báo**.
4. Khi hộp thoại hệ thống của iOS hiện lên, chọn **Cho phép**.
5. Nhấn **Gửi thông báo kiểm tra** để xác nhận thông báo xuất hiện trên iPhone.

## 5. Khắc phục lỗi thường gặp

- Nút **Bật thông báo** bị vô hiệu hóa hoặc báo không hỗ trợ: kiểm tra xem bạn đã mở LifeHub từ biểu tượng Màn hình chính hay đang mở nhầm trong tab Safari.
- Quyền hiển thị là `denied`: vào **Cài đặt** của iOS, chọn **Thông báo**, tìm **LifeHub** và bật **Cho phép thông báo**, sau đó quay lại ứng dụng tải lại trang.
- Chạm thông báo không nhảy thẳng sang website ngoài: đây là giới hạn bảo mật của WebKit đối với `clients.openWindow` khác origin; LifeHub sẽ mở màn hình trung gian hiển thị nút **Mở [Tên ứng dụng]** để bạn chạm tiếp một lần.

## 6. Danh sách nghiệm thu trên iPhone thật

Các hạng mục sau cần được kiểm tra trực tiếp trên iPhone thực tế trước khi đánh dấu phát hành hoàn chỉnh:

- [ ] Cài LifeHub lên Màn hình chính thành công, không còn thanh địa chỉ Safari. (PENDING MANUAL VERIFICATION)
- [ ] Đăng nhập thành công trong container PWA bằng mã liên kết hoặc Google OAuth. (PENDING MANUAL VERIFICATION)
- [ ] Thêm một website và mở thành công với tối đa 2 thao tác. (PENDING MANUAL VERIFICATION)
- [ ] Bật thông báo thành công và thấy thiết bị trong danh sách Thiết bị đã đăng ký. (PENDING MANUAL VERIFICATION)
- [ ] Nhận được thông báo từ nút **Gửi thông báo kiểm tra**. (PENDING MANUAL VERIFICATION)
- [ ] Tạo một nhắc nhở trước 2 phút, vuốt đóng hoàn toàn LifeHub, khóa màn hình iPhone và tắt máy tính cá nhân; xác nhận thông báo xuất hiện trên màn hình khóa. (PENDING MANUAL VERIFICATION)
- [ ] Chạm vào thông báo trên màn hình khóa, xác nhận LifeHub mở màn hình handoff và mở đúng website đích. (PENDING MANUAL VERIFICATION)
- [ ] Tắt hoặc hoàn thành nhắc nhở, xác nhận dữ liệu đồng bộ sang trình duyệt máy tính. (PENDING MANUAL VERIFICATION)
