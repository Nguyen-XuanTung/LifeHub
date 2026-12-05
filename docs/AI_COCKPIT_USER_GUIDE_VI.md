# Hướng dẫn sử dụng AI Cockpit trong LifeHub

## 1. Cách mở AI Cockpit
Mở LifeHub, chọn **AI Cockpit** ở thanh điều hướng bên trái (trên máy tính) hoặc nhấn biểu tượng đồng hồ đo trên thanh trên cùng (trên điện thoại). Ngoài ra có thể nhấn `Ctrl+K` và chọn **Đi tới AI Cockpit**.

## 2. Cách thêm tài khoản Gmail
Nhấn **Thêm** trong trang AI Cockpit của LifeHub hoặc mở **AI Cockpit Companion** trên Windows rồi nhấn **Thêm tài khoản Google...**. Luồng đăng nhập trình duyệt chính thức của `agy.exe` sẽ mở để bạn chọn tài khoản Google.

## 3. Cách thêm nhiều tài khoản
Thực hiện **Thêm tài khoản Google...** cho từng tài khoản (hỗ trợ 5 đến 10+ tài khoản). Mỗi tài khoản chạy trên một hồ sơ tách biệt và được mã hóa DPAPI riêng trên Windows.

## 4. Có cần đăng nhập lại không?
Không. Phiên LifeHub duy trì 30 ngày và mỗi hồ sơ trên Companion tự làm mới token khi còn hiệu lực. Chỉ khi Google thu hồi hoặc hết hạn phiên của một tài khoản cụ thể, LifeHub mới hiển thị trạng thái cần xác thực lại cho tài khoản đó.

## 5. Cách xem quota
Trong mục **AI Cockpit**, mỗi tài khoản hiển thị phần trăm còn lại theo từng nhóm mô hình (`5 giờ` và `Tuần`), số dư `Google AI Credits` riêng biệt và mốc thời gian reset theo giờ Việt Nam (`Asia/Ho_Chi_Minh`) kèm đếm ngược.

## 6. Cách nhận thông báo
LifeHub tái sử dụng hệ thống Web Push và Giờ yên tĩnh hiện có. Khi hạn mức xuống dưới 20%, dưới 10%, hết 0%, reset được quan sát hoặc cần xác thực lại, cảnh báo được đẩy tới iPhone/Android đã bật Web Push trong **Cài đặt** LifeHub.

## 7. Cách sử dụng trên iPhone và Android
Mở LifeHub PWA đã cài trên Màn hình chính iPhone hoặc Android rồi mở **AI Cockpit**. Giao diện tự động co gọn theo một tay, không cần terminal hay đăng nhập lại từng Gmail.

## 8. Cách cài Windows Companion
Tải `AI-Cockpit-Companion-Windows-x64.zip` từ GitHub Releases của AI Cockpit, giải nén và chạy `install.ps1`. Lấy mã ghép nối ở tab **Kết nối và Thông báo** trong AI Cockpit rồi dán vào Companion.

## 9. Điều gì xảy ra khi máy tính tắt?
Khi máy tính Windows tắt, LifeHub vẫn mở bình thường và hiển thị dữ liệu đệm gần nhất kèm nhãn rõ ràng và thời điểm cập nhật cuối. Các chức năng khác của LifeHub hoàn toàn không bị ảnh hưởng nếu AI Cockpit API tạm dừng.

## 10. Cách xóa tài khoản và thu hồi quyền
Nhấn biểu tượng xóa tại tài khoản trên LifeHub (hoặc AI Cockpit) và xóa hồ sơ cục bộ trong Windows Companion. Để thu hồi toàn bộ kết nối Windows, chạy `uninstall.ps1` trên máy Windows hoặc thu hồi thiết bị trong dashboard.
