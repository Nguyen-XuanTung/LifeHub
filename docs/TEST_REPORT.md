# Báo cáo kiểm thử (Test Report)

## 1. Tổng hợp kết quả kiểm thử tự động

| Hạng mục | Lệnh thực hiện | Kết quả | Chi tiết |
| --- | --- | --- | --- |
| Lint | `npm run lint` | PASS | 0 lỗi, 0 cảnh báo (`--max-warnings 0`). |
| Typecheck | `npm run typecheck` | PASS | `tsconfig.app.json` và `tsconfig.worker.json` đều thoát mã 0 với `strict: true`. |
| Technical Spike Web Push | `npm run spike:webpush` | PASS | Khớp từng byte test vector RFC 8291 Appendix A; trung bình 1.52 ms/lần mã hóa + ký VAPID. |
| Unit tests | `npm run test:unit` | PASS | 2 tệp, 19/19 test đạt (`webPush.test.ts`: 3, `domain.test.ts`: 16 bao gồm Quick Capture, lặp công việc, partial schema, analytics công việc). |
| Integration tests | `npm run test:integration` | PASS | 1 tệp, 7/7 test đạt trên D1 SQLite thực qua `getPlatformProxy` (`worker.test.ts`, bao gồm nâng cấp 0003, bảo toàn task khi lưu trữ/xóa dự án và đồng bộ 1 nguồn chân lý). |
| Production build | `npm run build` | PASS | Client bundle + `sw.js` build sạch không lỗi. |
| Playwright E2E (Chromium Mobile, Desktop & WebKit 27.2) | `npm run test:e2e` | PASS | 3/3 project chạy tách riêng qua `testMatch` (`mobile.spec.ts`, `desktop.spec.ts`, `webkit.spec.ts`), **0 test bị skip** (25 luồng chính, 9 viewport x 6 route + WebKit 27.2 `390x844`). |
| Kiểm tra hệ sinh thái trực tuyến | `node scripts/verify-ecosystem-live.mjs` | PASS | 6/6 website production (`LingoWild`, `SystemLab`, `LearnAIWithTung`, `HanPath`, `IELTSPathway`, `LifeHub`) qua 20/20 kiểm tra route/viewport với mã `200`, 0 lỗi JS, 0 ảnh hỏng, 0 tràn ngang. |
| Cron Trigger Production | `npx wrangler tail lifehub --format json` | PASS | Sự kiện `* * * * *` (`scheduledTime: 1796383856000`) trả `outcome: "ok"`, `exceptions: []`, `cpuTime: 3 ms`, `wallTime: 435 ms`. |

## 2. Các lỗi thực tế đã phát hiện và sửa trong quá trình kiểm thử

1. **Zod v4 `.partial()` tự chèn giá trị mặc định đè trường không gửi**: Khi gọi `PATCH /api/apps/:id` chỉ với `{ isPinned: true }`, `CreateAppSchema.partial()` trong Zod v4 vẫn điền `url: null` và ghi đè URL đã cấu hình. Đã tách `UpdateAppSchema`, `UpdateReminderSchema` và `UpdateCalendarEventSchema` không gắn `.default()` và bổ sung unit test hồi quy.
2. **Tailwind v4 CSS layer override trên mobile**: Class `.lh-input` khai báo ngoài `@layer components` ghi đè utility `pl-9` ở ô tìm kiếm màn hình Ứng dụng, làm biểu tượng kính lúp đè lên chữ. Đã bọc toàn bộ class thành phần trong `@layer components` ở [tokens.css](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/styles/tokens.css) và chụp lại ảnh xác minh hết đè chữ.
3. **Race condition khi đổi Dark Mode ngay sau thao tác sync**: `refreshAll()` chạy nền trước khi người dùng bấm đổi theme có thể hoàn tất sau và ghi đè lớp `dark` trên thẻ `html`. Đã bổ sung biến đếm thế hệ `themeGenRef` và trạng thái `isDark` phản ứng trong [AppStateContext.tsx](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/context/AppStateContext.tsx) cùng `localStorage` cache khởi động nhanh.

## 3. Phạm vi chưa thể kiểm chứng tự động (Cần nghiệm thu thực tế)

- **Playwright WebKit 27.2**: Đã cài đặt thành công `webkit-2388` trên Windows và chạy pass qua smoke test mobile `390x844` trên 6 route chính. Theo nguyên tắc kỹ thuật, mô phỏng WebKit trên Windows không thay thế bài kiểm tra APNs Web Push trên iPhone thật.
- **Thiết bị iPhone thật (iOS Safari Standalone PWA)**: Các bước cài lên Màn hình chính, cấp quyền thông báo trên iOS, nhận scheduled Web Push khi đóng ứng dụng và tắt máy tính, hiển thị màn hình khóa và chạm thông báo mở website đích vẫn ở trạng thái **PENDING MANUAL VERIFICATION**. Xem danh sách chi tiết tại [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).
- **Google OAuth trên Production**: LifeHub đã triển khai live tại `https://lifehub.hanpath.workers.dev` (D1 + Cron + VAPID đã hoạt động), chỉ còn bước chủ sở hữu tạo Web OAuth Client trên Google Cloud Console và nạp `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` theo [docs/DEPLOYMENT.md](DEPLOYMENT.md) vì phiên trình duyệt tự động bị chính sách sandbox chặn tại `https://accounts.google.com`.
- **IELTSPathway Auth Secrets**: `https://ielts-pathway.hanpath.workers.dev` đang hoạt động và khóa fail-closed (`503` cho API học tập cần đăng nhập) cho tới khi chủ sở hữu nạp `AUTH_USERNAME` và `AUTH_PASSWORD_HASH` (PBKDF2) bằng `wrangler secret put`.
