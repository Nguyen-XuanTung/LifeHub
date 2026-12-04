# Hướng dẫn cài đặt và kiểm thử trên iPhone (iOS PWA)

Tài liệu này hướng dẫn cài LifeHub lên Màn hình chính của iPhone (yêu cầu iOS 16.4 trở lên) và kích hoạt thông báo Web Push.

## 1. Điều kiện tiên quyết

- LifeHub phải được truy cập qua HTTPS có chứng chỉ hợp lệ tại URL `https://lifehub.hanpath.workers.dev`.
- Đảm bảo bạn đã chạy `npm run auth:setup-key` trong terminal máy tính và lưu mã truy cập cá nhân vào trình quản lý mật khẩu (Apple Passwords / iCloud Keychain) để tự động điền trên iPhone.
- Phải mở trang bằng trình duyệt **Safari** trên iPhone (không dùng trình duyệt nhúng trong ứng dụng nhắn tin).

## 2. Cài LifeHub lên Màn hình chính

1. Mở URL LifeHub bằng Safari trên iPhone.
2. Nhấn nút **Chia sẻ** (biểu tượng hình vuông có mũi tên hướng lên ở thanh dưới cùng).
3. Cuộn xuống và chọn **Thêm vào Màn hình chính** (Add to Home Screen).
4. Kiểm tra tên **LifeHub**, nhấn **Thêm**.
5. Đóng tab Safari và mở ứng dụng từ biểu tượng **LifeHub** vừa xuất hiện trên Màn hình chính.

## 3. Đăng nhập trực tiếp trong container PWA trên iPhone

Bạn có hai cách đăng nhập trực tiếp trong ứng dụng LifeHub trên Màn hình chính:

- Cách 1 (khuyến nghị, trực tiếp và nhanh nhất):
  1. Mở LifeHub từ biểu tượng Màn hình chính trên iPhone.
  2. Dán hoặc dùng AutoFill (Apple Passwords / iCloud Keychain) để điền **Mã truy cập cá nhân**.
  3. Giữ chọn **Duy trì đăng nhập trên thiết bị này** và chạm **Đăng nhập**.
- Cách 2 (tùy chọn bằng mã liên kết 120 giây):
  1. Trên máy tính đã đăng nhập LifeHub, vào **Cài đặt**, nhấn **Tạo mã liên kết**.
  2. Trên iPhone PWA, bấm **Liên kết nhanh bằng mã từ thiết bị khác**, nhập mã và xác nhận.

## 4. Bật thông báo Web Push

1. Trong ứng dụng LifeHub mở từ Màn hình chính, vào mục **Cài đặt**.
2. Kiểm tra phần **Thông báo Web Push**: mục *Chế độ PWA* phải hiển thị **Đã cài Màn hình chính** và *Hỗ trợ Push API* hiển thị **Có hỗ trợ**.
3. Nhập tên thiết bị (ví dụ `iPhone cá nhân`) và nhấn nút **Bật thông báo**.
4. Khi hộp thoại hệ thống của iOS hiện lên, chọn **Cho phép**.
5. Nhấn **Gửi thông báo kiểm tra** để xác nhận thông báo xuất hiện trên iPhone.

## 5. Cập nhật phiên bản mới trên iPhone PWA (không cần xóa và cài lại)

iOS không cho phép JavaScript chạy nền liên tục trong PWA, nên bản cập nhật mới sẽ được LifeHub tự động phát hiện ngay khi bạn mở ứng dụng, quay lại từ nền (`visibilitychange` / `pageshow`), kết nối lại Internet hoặc nhấn **Kiểm tra cập nhật ngay** trong mục **Cài đặt > Cập nhật ứng dụng**.

- Khi không có hộp thoại mở hay thay đổi ngoại tuyến chờ đồng bộ, bật **Tự động cập nhật khi an toàn** sẽ tự áp dụng bản mới ở lần mở tiếp theo mà vẫn giữ nguyên phiên đăng nhập, dữ liệu và đăng ký thông báo Web Push.
- Nếu đang thao tác dở, LifeHub hiển thị thanh nhỏ **Đã có phiên bản mới** kèm nút **Cập nhật và mở lại** và **Để sau**.
- Giới hạn thực tế của iOS: phiên bản mới không tự tải về lúc ứng dụng đang đóng hoàn toàn; bạn chỉ cần mở LifeHub khi có mạng để ứng dụng tự nhận bản mới và không cần xóa biểu tượng trên Màn hình chính.

## 6. Khắc phục lỗi thường gặp

- Nút **Bật thông báo** bị vô hiệu hóa hoặc báo không hỗ trợ: kiểm tra xem bạn đã mở LifeHub từ biểu tượng Màn hình chính hay đang mở nhầm trong tab Safari.
- Quyền hiển thị là `denied`: vào **Cài đặt** của iOS, chọn **Thông báo**, tìm **LifeHub** và bật **Cho phép thông báo**, sau đó quay lại ứng dụng tải lại trang.
- Chạm thông báo không nhảy thẳng sang website ngoài: đây là giới hạn bảo mật của WebKit đối với `clients.openWindow` khác origin; LifeHub sẽ mở màn hình trung gian hiển thị nút **Mở [Tên ứng dụng]** hoặc **Mở [Tên tài liệu]** (nếu nhắc nhở gắn tài liệu) để bạn chạm tiếp một lần.
- Lưu nhanh liên kết trên điện thoại: trình duyệt Chrome/Edge trên Android hỗ trợ chia sẻ thẳng URL vào LifeHub qua Web Share Target khi đã cài PWA; iOS Safari hiện chưa hỗ trợ Web Share Target cho PWA nên trên iPhone bạn sao chép URL và dán vào nút **+** > **Tài liệu** hoặc màn hình **Tài liệu**.
- Quyền Google Drive: liên kết Google Drive mở trực tiếp trong ứng dụng Google Drive hoặc Safari trên thiết bị đang đăng nhập Google của bạn; khi đang ngoại tuyến, bạn vẫn xem và chỉnh sửa được metadata/ghi chú tài liệu nhưng cần Internet để mở tệp trên Drive.

## 7. Danh sách nghiệm thu trên iPhone thật

Các hạng mục sau cần được kiểm tra trực tiếp trên iPhone thực tế trước khi đánh dấu phát hành hoàn chỉnh:

- [ ] Cài LifeHub lên Màn hình chính thành công, không còn thanh địa chỉ Safari. (PENDING MANUAL VERIFICATION)
- [ ] Đăng nhập thành công trực tiếp trong container PWA bằng mã truy cập cá nhân (hoặc mã liên kết thiết bị). (PENDING MANUAL VERIFICATION)
- [ ] Thêm một website và mở thành công với tối đa 2 thao tác. (PENDING MANUAL VERIFICATION)
- [ ] Bật thông báo thành công và thấy thiết bị trong danh sách Thiết bị đã đăng ký. (PENDING MANUAL VERIFICATION)
- [ ] Nhận được thông báo từ nút **Gửi thông báo kiểm tra**. (PENDING MANUAL VERIFICATION)
- [ ] Tạo một nhắc nhở trước 2 phút, vuốt đóng hoàn toàn LifeHub, khóa màn hình iPhone và tắt máy tính cá nhân; xác nhận thông báo xuất hiện trên màn hình khóa. (PENDING MANUAL VERIFICATION)
- [ ] Chạm vào thông báo trên màn hình khóa, xác nhận LifeHub mở màn hình handoff và mở đúng website đích. (PENDING MANUAL VERIFICATION)
- [ ] Tắt hoặc hoàn thành nhắc nhở, xác nhận dữ liệu đồng bộ sang trình duyệt máy tính. (PENDING MANUAL VERIFICATION)
