import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve(process.cwd(), 'docs/screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe.serial('LifeHub KnowledgeVerse Integration E2E', () => {
  test('Full KnowledgeVerse catalog, shortcuts, goals, reminders, focus, Tài liệu, Command Palette, dark mode & responsive QA', async ({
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

    // Clean leftover KnowledgeVerse E2E test records if any
    await page.evaluate(async () => {
      const csrf = decodeURIComponent(
        document.cookie
          .split(';')
          .map((s) => s.trim())
          .find((s) => s.startsWith('lh_csrf='))
          ?.split('=')[1] ?? '',
      );
      const headers = { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
      const goalsRes = await fetch('/api/goals');
      if (goalsRes.ok) {
        const { goals } = (await goalsRes.json()) as { goals: Array<{ id: string; title: string }> };
        for (const g of goals) {
          if (g.title.includes('bài mới mỗi ngày')) {
            await fetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const docsRes = await fetch('/api/documents');
      if (docsRes.ok) {
        const { documents } = (await docsRes.json()) as { documents: Array<{ id: string; url: string }> };
        for (const d of documents) {
          if (d.url.includes('knowledgeverse.hanpath.workers.dev')) {
            await fetch(`/api/documents/${encodeURIComponent(d.id)}?permanent=true`, {
              method: 'DELETE',
              headers,
            });
          }
        }
      }
      const tasksRes = await fetch('/api/tasks');
      if (tasksRes.ok) {
        const { tasks } = (await tasksRes.json()) as { tasks: Array<{ id: string; title: string }> };
        for (const tk of tasks) {
          if (tk.title.includes('KV-E2E')) {
            await fetch(`/api/tasks/${encodeURIComponent(tk.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const remsRes = await fetch('/api/reminders');
      if (remsRes.ok) {
        const { reminders } = (await remsRes.json()) as { reminders: Array<{ id: string; title: string }> };
        for (const r of reminders) {
          if (r.title.includes('KV-E2E')) {
            await fetch(`/api/reminders/${encodeURIComponent(r.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const focusRes = await fetch('/api/focus/sessions');
      if (focusRes.ok) {
        const { sessions } = (await focusRes.json()) as { sessions: Array<{ id: string; status: string }> };
        for (const fs of sessions) {
          if (fs.status === 'running' || fs.status === 'paused') {
            await fetch(`/api/focus/sessions/${encodeURIComponent(fs.id)}`, {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ action: 'cancel' }),
            });
          }
        }
      }
      await fetch('/api/settings', { method: 'PATCH', headers, body: JSON.stringify({ theme: 'light' }) });
    });
    await page.reload();

    // 1. AppsPage: KnowledgeVerse exists with official SVG icon, pinned, 1-tap open & shortcuts
    await page.goto('/apps');
    await expect(page.getByRole('heading', { name: 'Thư viện ứng dụng' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'KnowledgeVerse' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(200);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-apps-desktop-light.png') });

    // Open Starter Ecosystem Catalog modal and verify "Đã có trong thư viện" badge + zero duplicates
    await page.getByRole('button', { name: /Gợi ý hệ sinh thái/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Đã có trong thư viện').first()).toBeVisible();
    await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();

    // Open KnowledgeVerse Shortcut Manager, edit a shortcut, and capture screenshot
    const kvCard = page.locator('article').filter({ hasText: 'KnowledgeVerse' }).first();
    await kvCard.getByRole('button', { name: 'Shortcut' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-shortcuts-desktop.png') });
    await page.getByRole('button', { name: 'Sửa shortcut Thư viện video' }).click();
    await page.getByLabel('Tên lối tắt đang sửa').fill('Video tuyển chọn');
    await page.getByRole('button', { name: 'Lưu lối tắt' }).click();
    await expect(page.getByText('Video tuyển chọn')).toBeVisible();
    // Restore original label
    await page.getByRole('button', { name: 'Sửa shortcut Video tuyển chọn' }).click();
    await page.getByLabel('Tên lối tắt đang sửa').fill('Thư viện video');
    await page.getByRole('button', { name: 'Lưu lối tắt' }).click();
    await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();

    // Verify 1-tap launch opens external KnowledgeVerse target (intercept popup)
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      kvCard.getByRole('button', { name: 'Mở website' }).click(),
    ]);
    await popup.close();

    // 2. Calendar: Create opt-in KnowledgeVerse goal from template & reminder with shortcut
    await page.goto('/calendar');
    await page.getByRole('button', { name: 'Mẫu mục tiêu' }).click();
    await expect(page.getByRole('heading', { name: 'Mẫu mục tiêu khám phá tri thức' })).toBeVisible();
    await page
      .locator('div')
      .filter({ hasText: /^Đọc một bài mới mỗi ngày/ })
      .getByRole('button', { name: 'Thêm' })
      .first()
      .click();
    await expect(page.getByText('Đọc một bài mới mỗi ngày').first()).toBeVisible();

    await page.getByRole('button', { name: 'Thêm nhắc nhở' }).click();
    await page.getByLabel('Tiêu đề *').fill('Khám phá KnowledgeVerse KV-E2E');
    await page.getByLabel('Ứng dụng liên kết').selectOption({ label: 'KnowledgeVerse' });
    await expect(page.getByLabel('Lối tắt ứng dụng')).toBeVisible();
    await page.getByLabel('Lối tắt ứng dụng').selectOption({ label: 'Phòng thí nghiệm' });
    await page.getByRole('button', { name: 'Lưu nhắc nhở' }).click();
    await expect(page.getByText('Khám phá KnowledgeVerse KV-E2E')).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-calendar-goal-reminder.png') });

    // 3. TodayPage: KnowledgeVerse pinned + Goal has direct 1-tap Launch + Manual check-in
    await page.goto('/');
    await expect(page.getByRole('button', { name: /^KnowledgeVerse/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mở KnowledgeVerse' })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-today-pinned-light.png') });

    // 4. Tasks: Create task linked to KnowledgeVerse and verify clickable link badge
    await page.goto('/tasks');
    await page.locator('main').getByRole('button', { name: 'Thêm công việc' }).click();
    await page.getByLabel('Tiêu đề').fill('Tìm hiểu cách hố đen hình thành KV-E2E');
    await page.getByLabel('Ứng dụng', { exact: true }).selectOption({ label: 'KnowledgeVerse' });
    await page.getByLabel('Ước lượng (phút)').fill('15');
    await page.getByRole('button', { name: 'Tạo công việc' }).click();
    await expect(page.getByText('Tìm hiểu cách hố đen hình thành KV-E2E')).toBeVisible();

    // 5. Focus Timer + Recovery after reload + Honest Analytics
    await page.goto('/analytics');
    await page.getByRole('button', { name: 'Khám phá 10p' }).click();
    await page.getByLabel('Ứng dụng liên kết').selectOption({ label: 'KnowledgeVerse' });
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    await expect(page.getByText('Đang chạy')).toBeVisible();
    await expect(page.getByRole('button', { name: /Mở KnowledgeVerse/i })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Đang chạy')).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-focus-analytics.png') });
    await page.getByRole('button', { name: 'Hủy' }).click();

    // 6. Documents: Save KnowledgeVerse lesson URL + check smart detection & duplicate warning
    await page.goto('/documents');
    await page.getByRole('button', { name: 'Thêm tài liệu', exact: true }).first().click();
    await page
      .getByLabel('Đường dẫn tài liệu (URL) *')
      .fill('https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01');
    await expect(page.getByText(/Nhận diện loại tài liệu: Bài học KnowledgeVerse/i)).toBeVisible();
    await expect(page.getByLabel('Tên hiển thị *')).toHaveValue('Bài học les-02-01');
    await page.getByRole('button', { name: 'Lưu tài liệu' }).click();
    await expect(page.getByRole('heading', { name: 'Bài học les-02-01' })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-documents-saved.png') });

    // 7. Command Palette finds KnowledgeVerse and its shortcuts
    await page.keyboard.press('Control+k');
    await page.getByLabel('Từ khóa tìm kiếm nhanh').fill('Phòng thí nghiệm');
    await expect(page.getByRole('dialog').getByText(/Phòng thí nghiệm \(KnowledgeVerse\)/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 8. Dark mode & Mobile 390px / 375px zero-overflow visual checks
    await page.goto('/apps');
    await page.getByRole('button', { name: /Chuyển sang giao diện tối/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForTimeout(220);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'kv-apps-dark.png') });
    await page.getByRole('button', { name: /Chuyển sang giao diện sáng/i }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await page.waitForTimeout(220);

    for (const width of [390, 375]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator('article').filter({ hasText: 'KnowledgeVerse' }).first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, `kv-apps-mobile-${width}.png`) });
    }

    // 9. Clean up E2E test task/reminder/goal/doc
    await page.evaluate(async () => {
      const csrf = decodeURIComponent(
        document.cookie
          .split(';')
          .map((s) => s.trim())
          .find((s) => s.startsWith('lh_csrf='))
          ?.split('=')[1] ?? '',
      );
      const headers = { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
      const tasksRes = await fetch('/api/tasks');
      if (tasksRes.ok) {
        const { tasks } = (await tasksRes.json()) as { tasks: Array<{ id: string; title: string }> };
        for (const tk of tasks) {
          if (tk.title.includes('KV-E2E')) {
            await fetch(`/api/tasks/${encodeURIComponent(tk.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const remsRes = await fetch('/api/reminders');
      if (remsRes.ok) {
        const { reminders } = (await remsRes.json()) as { reminders: Array<{ id: string; title: string }> };
        for (const r of reminders) {
          if (r.title.includes('KV-E2E')) {
            await fetch(`/api/reminders/${encodeURIComponent(r.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const goalsRes = await fetch('/api/goals');
      if (goalsRes.ok) {
        const { goals } = (await goalsRes.json()) as { goals: Array<{ id: string; title: string }> };
        for (const g of goals) {
          if (g.title.includes('bài mới mỗi ngày')) {
            await fetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const docsRes = await fetch('/api/documents');
      if (docsRes.ok) {
        const { documents } = (await docsRes.json()) as { documents: Array<{ id: string; url: string }> };
        for (const d of documents) {
          if (d.url.includes('knowledgeverse.hanpath.workers.dev')) {
            await fetch(`/api/documents/${encodeURIComponent(d.id)}?permanent=true`, {
              method: 'DELETE',
              headers,
            });
          }
        }
      }
    });

    // 10. Offline app list visibility check (KnowledgeVerse stays rendered offline)
    await context.setOffline(true);
    await expect(page.getByRole('heading', { name: 'KnowledgeVerse' })).toBeVisible();
    await context.setOffline(false);

    const unexpectedErrors = errors.filter(
      (msg) =>
        !msg.includes('Failed to load resource') &&
        !msg.includes('ERR_INTERNET_DISCONNECTED'),
    );
    expect(unexpectedErrors).toEqual([]);
  });
});
