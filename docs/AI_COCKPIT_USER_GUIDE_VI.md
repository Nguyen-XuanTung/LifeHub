# Hướng dẫn sử dụng AI Cockpit trong LifeHub

## 1. Cách mở AI Cockpit
Mở LifeHub, chọn **AI Cockpit** ở thanh điều hướng bên trái (trên máy tính) hoặc nhấn biểu tượng đồng hồ đo trên thanh trên cùng (trên điện thoại). Ngoài ra có thể nhấn `Ctrl+K` và chọn **Đi tới AI Cockpit**.

## 2. Cách thêm tài khoản Gmail (v1.1.0)
Mở mục **AI Cockpit** trong LifeHub và nhấn **Thêm tài khoản Google**. Nếu máy Windows chưa ghép nối Companion v1.1.0, hộp thoại hướng dẫn tải gói Windows Companion và tạo mã `WIN-XXXXX-XXXXX` ngay tại chỗ. Khi Companion trực tuyến, nhấn **Mở đăng nhập Google trên trình duyệt** để đăng nhập Gmail chính thức qua `agy.exe acp`; hệ thống tự nhận diện email, gói (`Free`, `Pro`, `Ultra` từ ACP), hạn mức Antigravity và số dư Google AI Credits.

## 3. Cách quản lý nhiều tài khoản và giới hạn OS Keyring
Bạn có thể lặp lại thao tác **Thêm tài khoản Google** cho 5 đến 10 tài khoản Gmail cá nhân. Vì `agy.exe` lưu một phiên đăng nhập trực tiếp duy nhất trong OS Keyring theo tài khoản Windows tại mỗi thời điểm, tài khoản mới nhất sẽ giữ trạng thái **Đang kết nối**, còn các tài khoản đã thêm trước đó chuyển sang **Đã chuyển tài khoản CLI (`switched_away`)** nhưng vẫn giữ nguyên hạn mức, gói và mốc reset gần nhất. Nhấn **Kết nối lại** trên bất kỳ thẻ tài khoản nào khi muốn chuyển phiên CLI sang tài khoản đó để đồng bộ số liệu mới nhất.

## 4. Có cần đăng nhập lại không?
Phiên LifeHub duy trì theo cấu hình đăng nhập cá nhân, và việc mở AI Cockpit từ LifeHub dùng SSO một bước an toàn nên không cần nhập mã truy cập riêng. Tài khoản Google đang hoạt động trong OS Keyring tự duy trì khi còn hiệu lực. Chỉ khi phiên của một Gmail hết hạn, bị thu hồi hoặc chuyển sang Gmail khác thì thẻ tài khoản đó mới hiển thị trạng thái **Cần kết nối lại** hoặc **Đã chuyển tài khoản CLI**.

## 5. Cách xem quota
Trong mục **AI Cockpit**, mỗi tài khoản hiển thị phần trăm còn lại theo từng nhóm mô hình (`5 giờ` và `Tuần`), số dư `Google AI Credits` riêng biệt và mốc thời gian reset theo giờ Việt Nam (`Asia/Ho_Chi_Minh`) kèm đếm ngược.

## 6. Cách nhận thông báo
LifeHub tái sử dụng hệ thống Web Push và Giờ yên tĩnh hiện có. Khi hạn mức xuống dưới 20%, dưới 10%, hết 0%, reset được quan sát hoặc cần xác thực lại, cảnh báo được đẩy tới iPhone/Android đã bật Web Push trong **Cài đặt** LifeHub.

## 7. Cách sử dụng trên iPhone và Android
Mở LifeHub PWA đã cài trên Màn hình chính iPhone hoặc Android rồi mở **AI Cockpit**. Giao diện tự động co gọn theo một tay, không cần terminal hay đăng nhập lại từng Gmail.

## 8. Cách cài Windows Companion
Tải `AI-Cockpit-Companion-Windows-x64.zip` (`v1.1.0`) từ GitHub Releases của AI Cockpit, giải nén và chạy `install.ps1` (hoặc mở thẳng `AICockpitCompanion.exe`). Lấy mã ghép nối ở tab **Kết nối và Thông báo** hoặc trong hộp thoại **Thêm tài khoản Google** rồi dán vào Companion.

## 9. Điều gì xảy ra khi máy tính tắt?
Khi máy tính Windows tắt, LifeHub vẫn mở bình thường và hiển thị dữ liệu đệm gần nhất kèm nhãn rõ ràng và thời điểm cập nhật cuối. Các chức năng khác của LifeHub hoàn toàn không bị ảnh hưởng nếu AI Cockpit API tạm dừng.

## 10. Cách xóa tài khoản và thu hồi quyền
Nhấn biểu tượng xóa tại tài khoản trên LifeHub (hoặc AI Cockpit) và xóa hồ sơ cục bộ trong Windows Companion. Để thu hồi toàn bộ kết nối Windows, chạy `uninstall.ps1` trên máy Windows hoặc thu hồi thiết bị trong dashboard.
