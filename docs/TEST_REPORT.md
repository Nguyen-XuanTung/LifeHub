# Báo cáo kiểm thử (Test Report)

## 1. Tổng hợp kết quả kiểm thử tự động

| Hạng mục | Lệnh thực hiện | Kết quả | Chi tiết |
| --- | --- | --- | --- |
| Lint | `npm run lint` | PASS | 0 lỗi, 0 cảnh báo (`--max-warnings 0`). |
| Typecheck | `npm run typecheck` | PASS | `tsconfig.app.json` và `tsconfig.worker.json` đều thoát mã 0 với `strict: true`. |
| Technical Spike Web Push | `npm run spike:webpush` | PASS | Khớp từng byte test vector RFC 8291 Appendix A; trung bình 1.52 ms/lần mã hóa + ký VAPID. |
| Unit tests | `npm run test:unit` | PASS | 5 tệp, 31/31 test đạt (`pwaUpdate.test.ts`: 2, `accessKey.test.ts`: 4, `webPush.test.ts`: 3, `documents.test.ts`: 6, `domain.test.ts`: 16). |
| Integration tests | `npm run test:integration` | PASS | 1 tệp, 11/11 test đạt trên D1 SQLite thực qua `getPlatformProxy` (`worker.test.ts`, bao gồm catalog reconciliation, mã truy cập 192-bit, Web Push, nâng cấp `0003`/`0004`/`0005`/`0006` và toàn bộ vòng đời Thư viện tài liệu, phân cấp bộ sưu tập, chống trùng URL, đồng bộ, nhập/xuất và bảo mật). |
| Production build | `npm run build` | PASS | Client bundle + `version.json` + `sw.js` đồng bộ cùng build ID thực từ git SHA. |
| Playwright E2E (Chromium Mobile, Desktop & WebKit 27.2) | `npm run test:e2e` | PASS | 4/4 project chạy tách riêng qua `testMatch` (`mobile.spec.ts`, `desktop.spec.ts`, `documents.spec.ts`, `webkit.spec.ts`), **0 test bị skip** (bao gồm 5 website mặc định, toàn bộ luồng Thư viện tài liệu, Drive folder upload link, liên kết Task/Today/`Ctrl+K`/Web Share Target, ngoại tuyến, quét 9 viewport x 6 route + WebKit 27.2 `390x844`). |
| Kiểm thử nâng cấp phiên bản A sang B | `npm run test:e2e:upgrade` | PASS | Nâng cấp thực tế qua 2 bản build riêng (`v1.0.0-upgrade-a` sang `v2.0.0-upgrade-b`) trên cả Chromium và WebKit: giữ nguyên đăng nhập, task, reminder, `document_collections`, `documents`, thứ tự app, hàng đợi offline, `lifehub-handoff-v1`, 0 app trùng, dọn cache vỏ cũ và xử lý an toàn khi mất mạng lúc cập nhật. |
| Kiểm tra lỗ hổng phụ thuộc | `npm audit --audit-level=high` | PASS | `found 0 vulnerabilities` trên toàn cây phụ thuộc. |
| Kiểm tra hệ sinh thái trực tuyến | `node scripts/verify-ecosystem-live.mjs` | PASS | 6/6 website production (`LingoWild`, `SystemLab`, `LearnAIWithTung`, `HanPath`, `IELTSPathway`, `LifeHub`) qua 20/20 kiểm tra route/viewport với mã `200`, 0 lỗi JS, 0 ảnh hỏng, 0 tràn ngang. |
| Cron Trigger Production | `npx wrangler tail lifehub --format json` | PASS | Sự kiện `* * * * *` (`scheduledTime: 1796383856000`) trả `outcome: "ok"`, `exceptions: []`, `cpuTime: 3 ms`, `wallTime: 435 ms`. |

## 2. Các lỗi thực tế đã phát hiện và sửa trong quá trình kiểm thử

1. **Zod v4 `.partial()` tự chèn giá trị mặc định đè trường không gửi**: Khi gọi `PATCH /api/apps/:id` chỉ với `{ isPinned: true }`, `CreateAppSchema.partial()` trong Zod v4 vẫn điền `url: null` và ghi đè URL đã cấu hình. Đã tách `UpdateAppSchema`, `UpdateReminderSchema` và `UpdateCalendarEventSchema` không gắn `.default()` và bổ sung unit test hồi quy.
2. **Tailwind v4 CSS layer override trên mobile**: Class `.lh-input` khai báo ngoài `@layer components` ghi đè utility `pl-9` ở ô tìm kiếm màn hình Ứng dụng, làm biểu tượng kính lúp đè lên chữ. Đã bọc toàn bộ class thành phần trong `@layer components` ở [tokens.css](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/styles/tokens.css) và chụp lại ảnh xác minh hết đè chữ.
3. **Race condition khi đổi Dark Mode ngay sau thao tác sync**: `refreshAll()` chạy nền trước khi người dùng bấm đổi theme có thể hoàn tất sau và ghi đè lớp `dark` trên thẻ `html`. Đã bổ sung biến đếm thế hệ `themeGenRef` và trạng thái `isDark` phản ứng trong [AppStateContext.tsx](file:///c:/Users/LaptopK1/Downloads/GitHub_BengBeng/LifeHub/src/client/context/AppStateContext.tsx) cùng `localStorage` cache khởi động nhanh.

## 3. Phạm vi chưa thể kiểm chứng tự động (Cần nghiệm thu thực tế)

- **Playwright WebKit 27.2**: Đã cài đặt thành công `webkit-2388` trên Windows và chạy pass qua smoke test mobile `390x844` trên 6 route chính. Theo nguyên tắc kỹ thuật, mô phỏng WebKit trên Windows không thay thế bài kiểm tra APNs Web Push trên iPhone thật.
- **Thiết bị iPhone thật (iOS Safari Standalone PWA) & Android Share Target thực tế**: Các bước cài lên Màn hình chính, đăng nhập bằng mã truy cập cá nhân, cấp quyền thông báo trên iOS, nhận scheduled Web Push khi đóng ứng dụng và tắt máy tính, chạm thông báo mở website/tài liệu đích và kiểm tra chia sẻ trực tiếp từ menu Chia sẻ Android vẫn ở trạng thái **PENDING MANUAL VERIFICATION**. Xem danh sách chi tiết tại [docs/IPHONE_SETUP_VI.md](IPHONE_SETUP_VI.md).
- **Khởi tạo mã truy cập cá nhân trên Production**: Chủ sở hữu chạy `npm run auth:setup-key` trong terminal cục bộ để sinh mã truy cập 192-bit và nạp hash vào Cloudflare Worker Secret `ACCESS_KEY_HASH` (không để lộ mã trong chat hoặc Git).
- **IELTSPathway Auth Secrets**: `https://ielts-pathway.hanpath.workers.dev` đang hoạt động và khóa fail-closed (`503` cho API học tập cần đăng nhập) cho tới khi chủ sở hữu nạp `AUTH_USERNAME` và `AUTH_PASSWORD_HASH` (PBKDF2) bằng `wrangler secret put`.
