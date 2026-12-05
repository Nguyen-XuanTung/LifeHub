import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve(process.cwd(), 'docs/screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe.serial('LifeHub Document Library E2E Flows', () => {
  test('Full Document Library lifecycle, collections, Drive workflow, integrations & offline sync', async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');
    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await expect(page).toHaveURL(/\/$/);

    // Clean leftover test collections/documents/tasks from previous runs
    await page.evaluate(async () => {
      const csrf = decodeURIComponent(
        document.cookie
          .split(';')
          .map((s) => s.trim())
          .find((s) => s.startsWith('lh_csrf='))
          ?.split('=')[1] ?? '',
      );
      const headers = { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
      const docsRes = await fetch('/api/documents');
      if (docsRes.ok) {
        const { documents, collections } = (await docsRes.json()) as {
          documents: Array<{ id: string }>;
          collections: Array<{ id: string }>;
        };
        for (const d of documents) {
          await fetch(`/api/documents/${encodeURIComponent(d.id)}?permanent=true`, {
            method: 'DELETE',
            headers,
          });
        }
        for (const c of collections) {
          await fetch(`/api/document-collections/${encodeURIComponent(c.id)}`, {
            method: 'DELETE',
            headers,
            body: JSON.stringify({ mode: 'move_to_root' }),
          });
        }
      }
      const tasksRes = await fetch('/api/tasks');
      if (tasksRes.ok) {
        const { tasks } = (await tasksRes.json()) as { tasks: Array<{ id: string; title: string }> };
        for (const tk of tasks) {
          if (tk.title.includes('E2E')) {
            await fetch(`/api/tasks/${encodeURIComponent(tk.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      await fetch('/api/settings', { method: 'PATCH', headers, body: JSON.stringify({ theme: 'light' }) });
    });
    await page.reload();

    // 1. Navigate to Tài liệu
    await page.goto('/documents');
    await expect(page.getByRole('heading', { name: 'Tài liệu cá nhân' })).toBeVisible({ timeout: 12_000 });

    // 2. Create parent collection + nested collection with Icon & Color Picker + pin
    await page.getByRole('button', { name: 'Tạo bộ sưu tập', exact: true }).first().click();
    await page.getByLabel('Tên bộ sưu tập *').fill('Đại học');
    await page.getByRole('button', { name: 'Chọn màu Xanh dương' }).click();
    await page.getByRole('option', { name: /Tốt nghiệp/i }).click();
    await page.getByLabel('Ghim bộ sưu tập lên trang Hôm nay').check();
    await page.getByRole('dialog').getByRole('button', { name: 'Tạo bộ sưu tập' }).click();
    await expect(page.getByText('Đã tạo bộ sưu tập')).toBeVisible();

    // Create child collection under Đại học
    await page.getByRole('tab', { name: /Bộ sưu tập/i }).click();
    await page.getByRole('button', { name: 'Thư mục con' }).first().click();
    await page.getByLabel('Tên bộ sưu tập *').fill('Kiến trúc phần mềm');
    await page.getByRole('dialog').getByRole('button', { name: 'Tạo bộ sưu tập' }).click();
    await expect(page.getByRole('heading', { name: 'Kiến trúc phần mềm' })).toBeVisible();

    // 3. Add Google Drive Folder link -> verify auto-detection & upload button
    await page.getByRole('tab', { name: /Tất cả/i }).click();
    await page.getByRole('button', { name: 'Thêm tài liệu', exact: true }).first().click();
    await page
      .getByLabel('Đường dẫn tài liệu (URL) *')
      .fill('https://drive.google.com/drive/folders/1ArchExamFolderE2E');
    await expect(page.getByText(/Nhận diện loại tài liệu: Thư mục Google Drive/i)).toBeVisible();
    await page.getByLabel('Tên hiển thị *').fill('Kho Đề thi Kiến trúc');
    await page.getByLabel('Bộ sưu tập', { exact: true }).selectOption({ label: '-- Kiến trúc phần mềm' });
    await page.getByLabel('Thẻ (cách nhau bởi dấu phẩy)').fill('kientruc, onthi');
    await page.getByRole('checkbox', { name: 'Ghim lên Hôm nay' }).check();
    await page.getByRole('checkbox', { name: 'Yêu thích' }).check();
    await page.getByRole('button', { name: 'Lưu tài liệu' }).click();

    await expect(page.getByRole('heading', { name: 'Kho Đề thi Kiến trúc' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tải lên Drive' })).toBeVisible();

    // 4. Duplicate URL detection warns cleanly when re-entering normalized Drive URL
    await page.getByRole('button', { name: 'Thêm tài liệu', exact: true }).first().click();
    await page
      .getByLabel('Đường dẫn tài liệu (URL) *')
      .fill('https://drive.google.com/drive/u/0/folders/1ArchExamFolderE2E?usp=sharing');
    await expect(page.getByText(/Đường dẫn này đã tồn tại trong thư viện/i)).toBeVisible();
    await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();

    // 5. Add a PDF document and test Grid / List / Compact + Search & Tag Filter
    await page.getByRole('button', { name: 'Thêm tài liệu', exact: true }).first().click();
    await page
      .getByLabel('Đường dẫn tài liệu (URL) *')
      .fill('https://example.com/software-architecture-syllabus.pdf');
    await expect(page.getByText(/Nhận diện loại tài liệu: Tài liệu PDF/i)).toBeVisible();
    await page.getByRole('button', { name: 'Lưu tài liệu' }).click();
    await expect(page.getByRole('heading', { name: 'software architecture syllabus' })).toBeVisible();

    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-documents-light.png') });

    await page.getByRole('button', { name: 'Chế độ danh sách' }).click();
    await page.getByRole('button', { name: 'Chế độ thu gọn' }).click();
    await expect(page.getByText('Kho Đề thi Kiến trúc')).toBeVisible();
    await page.getByRole('button', { name: 'Chế độ lưới' }).click();

    // 6. Test 1-tap open & Recent view + Soft delete -> Restore -> Trash
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: /software architecture syllabus/i }).first().click(),
    ]);
    await popup.close();
    await page.getByRole('tab', { name: /Gần đây/i }).click();
    await expect(page.getByRole('heading', { name: 'software architecture syllabus' })).toBeVisible();

    await page.getByRole('tab', { name: /Tất cả/i }).click();
    await page.getByRole('button', { name: 'Tùy chọn software architecture syllabus' }).click();
    await page.getByRole('button', { name: 'Chuyển vào Thùng rác' }).click();
    await page.getByRole('tab', { name: /Thùng rác/i }).click();
    await expect(page.getByRole('heading', { name: 'software architecture syllabus' })).toBeVisible();
    await page.getByRole('button', { name: 'Khôi phục' }).click();
    await page.getByRole('tab', { name: /Tất cả/i }).click();
    await expect(page.getByRole('heading', { name: 'software architecture syllabus' })).toBeVisible();

    // 7. Export JSON
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Xuất JSON' }).click(),
    ]);
    expect(dl.suggestedFilename()).toContain('lifehub-documents-');

    // 8. Check pinned collection & document on Today page
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tài liệu và bộ sưu tập đã ghim' })).toBeVisible();
    await expect(page.getByText('Đại học').first()).toBeVisible();
    await expect(page.getByText('Kho Đề thi Kiến trúc').first()).toBeVisible();

    // 9. Attach document to a Task & verify direct open button on Task list
    await page.goto('/tasks');
    await page.locator('main').getByRole('button', { name: 'Thêm công việc' }).click();
    await page.getByLabel('Tiêu đề').fill('Ôn thi giữa kỳ E2E');
    await page.getByLabel('Gắn tài liệu vào công việc').selectOption({ label: 'Kho Đề thi Kiến trúc' });
    await page.getByRole('button', { name: 'Tạo công việc' }).click();
    await expect(page.getByRole('button', { name: /Kho Đề thi Kiến trúc/i }).first()).toBeVisible();

    // 10. Command Palette searches documents
    await page.keyboard.press('Control+k');
    await page.getByLabel('Từ khóa tìm kiếm nhanh').fill('Kho Đề thi');
    await expect(page.getByRole('dialog').getByText('Kho Đề thi Kiến trúc').first()).toBeVisible();
    await page.keyboard.press('Escape');

    // 11. Android Web Share Target URL parameter pre-fill (does NOT auto-save)
    await page.goto('/documents?share_url=https%3A%2F%2Fdocs.google.com%2Fdocument%2Fd%2Fshare123%2Fedit&share_title=DeCuongChiaSe');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByLabel('Tên hiển thị *')).toHaveValue('DeCuongChiaSe');
    await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();

    // 12. Offline document creation + reconnect sync
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Thêm tài liệu', exact: true }).first().click();
    await page.getByLabel('Đường dẫn tài liệu (URL) *').fill('https://notion.so/offline-notes-e2e');
    await page.getByLabel('Tên hiển thị *').fill('Ghi chú Notion Ngoại tuyến');
    await page.getByRole('button', { name: 'Lưu tài liệu' }).click();
    await expect(page.getByRole('heading', { name: 'Ghi chú Notion Ngoại tuyến' })).toBeVisible();
    await context.setOffline(false);
    await page.goto('/settings');
    await page.goto('/documents');
    await expect(page.getByRole('heading', { name: 'Ghi chú Notion Ngoại tuyến' })).toBeVisible();

    // 13. Mobile & Dark mode visual check
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: /Chuyển sang giao diện tối/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForTimeout(200);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-documents-dark.png') });
    await page.getByRole('button', { name: /Chuyển sang giao diện sáng/i }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await page.waitForTimeout(220);

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(mobileOverflow).toBe(false);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-documents-light.png') });

    const unexpectedErrors = errors.filter(
      (msg) =>
        !msg.includes('Failed to load resource') &&
        !msg.includes('ERR_INTERNET_DISCONNECTED'),
    );
    expect(unexpectedErrors).toEqual([]);
  });
});
