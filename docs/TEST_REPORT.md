# Báo cáo kiểm thử (Test Report)

## 1. Tổng hợp kết quả kiểm thử tự động

| Hạng mục | Lệnh thực hiện | Kết quả | Chi tiết |
| --- | --- | --- | --- |
| Lint | `npm run lint` | PASS | 0 lỗi, 0 cảnh báo (`--max-warnings 0`). |
| Typecheck | `npm run typecheck` | PASS | `tsconfig.app.json` và `tsconfig.worker.json` đều thoát mã 0 với `strict: true`. |
| Technical Spike Web Push | `npm run spike:webpush` | PASS | Khớp từng byte test vector RFC 8291 Appendix A; trung bình 1.52 ms/lần mã hóa + ký VAPID. |
| Unit tests | `npm run test:unit` | PASS | 2 tệp, 15/15 test đạt (`webPush.test.ts`: 3, `domain.test.ts`: 12). |
| Integration tests | `npm run test:integration` | PASS | 1 tệp, 6/6 test đạt trên D1 SQLite thực qua `getPlatformProxy` (`worker.test.ts`). |
| Production build | `npm run build` | PASS | Client bundle + `sw.js` build sạch không lỗi. |
| Playwright E2E (Chromium Mobile & Desktop) | `npm run test:e2e` | PASS | 2/2 suite chạy (24 luồng người dùng + quét tràn ngang trên 8 kích thước CSS + landscape). |

## 2. Các lỗi thực tế đã phát hiện và sửa trong quá trình kiểm thử

1. **Zod v4 `.partial()` tự chèn giá trị mặc định đè trường không gửi**: Khi gọi `PATCH /api/apps/:id` chỉ với `{ isPinned: true }`, `CreateAppSchema.partial()` trong Zod v4 vẫn điền `url: null` và ghi đè URL đã cấu hình. Đã tách `UpdateAppSchema`, `UpdateReminderSchema` và `UpdateCalendarEventSchema` không gắn `.default()` và bổ sung unit test hồi quy.
2. **Tailwind v4 CSS layer override trên mobile**: Class `.lh-input` khai báo ngoài `@layer components` ghi đè utility `pl-9` ở ô tìm kiếm màn hình Ứng dụng, làm biểu tượng kính lúp đè lên chữ. Đã bọc toàn bộ class thành phần trong `@layer components` ở [tokens.css](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/styles/tokens.css) và chụp lại ảnh xác minh hết đè chữ.
3. **Race condition khi đổi Dark Mode ngay sau thao tác sync**: `refreshAll()` chạy nền trước khi người dùng bấm đổi theme có thể hoàn tất sau và ghi đè lớp `dark` trên thẻ `html`. Đã bổ sung biến đếm thế hệ `themeGenRef` và trạng thái `isDark` phản ứng trong [AppStateContext.tsx](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/context/AppStateContext.tsx) cùng `localStorage` cache khởi động nhanh.

## 3. Phạm vi chưa thể kiểm chứng tự động (Cần nghiệm thu thực tế)

- **Playwright WebKit**: Môi trường Windows hiện chỉ cài đặt `chromium-1255`, chưa cài binary `webkit`. Theo nguyên tắc dự án, Playwright WebKit cũng không được xem là bằng chứng thông báo Web Push hoạt động trên iPhone thật.
- **Thiết bị iPhone thật (iOS Safari Standalone PWA)**: Tất cả các bước cài lên Màn hình chính, cấp quyền thông báo trên iOS, nhận scheduled Web Push khi đóng ứng dụng và tắt máy tính, hiển thị màn hình khóa và chạm thông báo mở website đích đều ở trạng thái **PENDING MANUAL VERIFICATION**. Xem danh sách chi tiết tại [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).
- **Google OAuth & Cloudflare Production URL**: Chưa đăng nhập tài khoản Cloudflare (`wrangler whoami` báo chưa xác thực) nên chưa có URL production trên Internet để kiểm tra trực tiếp.
