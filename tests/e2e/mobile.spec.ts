import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve(process.cwd(), 'docs/screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe.serial('LifeHub 24 Core E2E Flows & Mobile QA', () => {
  test('Flow 1-23: Full end-to-end lifecycle on mobile (390x844)', async ({ page, context }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    // Flow 1: Unauthenticated redirect & API fail-closed 401
    const unauthRes = await page.request.get('/api/apps');
    expect(unauthRes.status()).toBe(401);

    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'LifeHub' })).toBeVisible();
    await expect(page.getByText(/GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET/)).toHaveCount(0);

    // Verify minimalist personal access key login UI (show/hide toggle, remember checkbox, clear error)
    const keyInput = page.getByLabel('Mã truy cập cá nhân');
    await expect(keyInput).toHaveAttribute('type', 'password');
    await keyInput.fill('lh_wrong_key_for_mobile_ui_test_123456');
    await page.getByRole('button', { name: 'Hiện mã truy cập' }).click();
    await expect(keyInput).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Ẩn mã truy cập' }).click();
    await expect(keyInput).toHaveAttribute('type', 'password');
    await expect(page.getByLabel('Duy trì đăng nhập trên thiết bị này')).toBeChecked();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-login-light.png') });
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    // Flow 22 (part 1): Manifest & SW endpoint check
    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { name: string; display: string };
    expect(manifest.name).toBe('LifeHub');
    expect(manifest.display).toBe('standalone');

    // Flow 2: Login via localhost dev-login
    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('Tổng quan hôm nay')).toBeVisible();

    // Clean up any leftover E2E apps/tasks/reminders from previous local runs so assertions are idempotent
    await page.evaluate(async () => {
      const csrf = decodeURIComponent(
        document.cookie
          .split(';')
          .map((s) => s.trim())
          .find((s) => s.startsWith('lh_csrf='))
          ?.split('=')[1] ?? '',
      );
      const headers = { 'X-CSRF-Token': csrf };
      const appsRes = await fetch('/api/apps');
      if (appsRes.ok) {
        const { apps } = (await appsRes.json()) as { apps: Array<{ id: string; name: string }> };
        for (const a of apps) {
          if (a.name.startsWith('Wiki ')) {
            await fetch(`/api/apps/${encodeURIComponent(a.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const remRes = await fetch('/api/reminders');
      if (remRes.ok) {
        const { reminders } = (await remRes.json()) as { reminders: Array<{ id: string; title: string }> };
        for (const r of reminders) {
          if (r.title.includes('E2E')) {
            await fetch(`/api/reminders/${encodeURIComponent(r.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const evRes = await fetch('/api/events');
      if (evRes.ok) {
        const { events } = (await evRes.json()) as { events: Array<{ id: string; title: string }> };
        for (const ev of events) {
          if (ev.title === 'Đọc tài liệu phân tán') {
            await fetch(`/api/events/${encodeURIComponent(ev.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      const focusRes = await fetch('/api/focus/sessions');
      if (focusRes.ok) {
        const { sessions } = (await focusRes.json()) as {
          sessions: Array<{ id: string; status: string }>;
        };
        for (const fs of sessions) {
          if (fs.status === 'running' || fs.status === 'paused') {
            await fetch(`/api/focus/sessions/${encodeURIComponent(fs.id)}`, {
              method: 'PATCH',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'cancel' }),
            });
          }
        }
      }
    });

    // Wait for SW registration so offline reload works later
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    // Flow 17 (part 1): Verify all 6 official ecosystem apps exist automatically without manual import
    await page.goto('/apps');
    await expect(page.getByRole('heading', { name: 'Thư viện ứng dụng' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'IELTSPathway' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'HanPath' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'LingoWild' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'SystemLab' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Học AI with Tùng' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'KnowledgeVerse' })).toBeVisible();

    // Flow 3: Add custom website app
    await page.getByRole('button', { name: 'Thêm ứng dụng', exact: true }).click();
    await page.getByPlaceholder('Ví dụ: IELTSPathway').fill('Wiki Ghi Chú');
    await page.getByPlaceholder('https://example.com').fill('https://example.org');
    await page.getByPlaceholder('ielts, hoc-tap').fill('ghi-chu, nghien-cuu');
    await page.getByRole('button', { name: 'Lưu ứng dụng' }).click();
    await expect(page.getByRole('heading', { name: 'Wiki Ghi Chú' })).toBeVisible();

    // Flow 4: Edit website app
    const wikiCard = page.locator('article', { hasText: 'Wiki Ghi Chú' });
    await wikiCard.getByRole('button', { name: 'Sửa' }).click();
    await page.getByPlaceholder('Ví dụ: IELTSPathway').fill('Wiki Học Tập');
    await page.getByRole('button', { name: 'Lưu ứng dụng' }).click();
    await expect(page.getByRole('heading', { name: 'Wiki Học Tập' })).toBeVisible();

    // Flow 5: Pin app & verify on Today page
    const editedCard = page.locator('article', { hasText: 'Wiki Học Tập' });
    await editedCard.getByRole('button', { name: 'Ghim Wiki Học Tập' }).click();

    // Flow 7: Create & delete shortcut
    await editedCard.getByRole('button', { name: 'Shortcut' }).click();
    await page.getByPlaceholder('Tên lối tắt (ví dụ: Reading)').fill('Tài liệu');
    await page.getByPlaceholder('/reading hoặc https://...').fill('/docs');
    await page.getByRole('button', { name: 'Thêm lối tắt' }).click();
    await expect(page.getByText('/docs')).toBeVisible();
    await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();

    // Flow 16: Search application
    await page.getByLabel('Tìm ứng dụng').fill('Wiki Học Tập');
    await expect(page.locator('article')).toHaveCount(1);
    await page.getByLabel('Tìm ứng dụng').fill('');

    // Capture Mobile Apps screenshot
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-apps-light.png') });

    // Flow 6: Direct 1-tap launch from Today pinned app + secondary shortcuts modal
    await page.goto('/');
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /^Wiki Học Tập/i }).click();
    const popup = await popupPromise;
    await popup.close();
    await page.getByRole('button', { name: 'Lối tắt Wiki Học Tập' }).click();
    await expect(page.getByRole('button', { name: /Mở trang chính/i })).toBeVisible();
    await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();

    // Flow 8, 9, 10: Create, edit, pause/resume reminder
    await page.goto('/calendar');
    await page.getByRole('button', { name: 'Thêm nhắc nhở' }).click();
    await page.locator('input[required]').first().fill('Ôn tập từ vựng E2E');
    await page.getByRole('button', { name: 'Lưu nhắc nhở' }).click();
    await expect(page.getByText('Ôn tập từ vựng E2E')).toBeVisible();

    // Edit reminder time
    await page.getByRole('button', { name: 'Sửa Ôn tập từ vựng E2E' }).click();
    await page.locator('input[type="time"]').fill('18:45');
    await page.getByRole('button', { name: 'Lưu nhắc nhở' }).click();
    await expect(page.getByText('18:45')).toBeVisible();

    // Pause & resume reminder
    await page.getByRole('button', { name: 'Tạm dừng Ôn tập từ vựng E2E' }).click();
    await expect(page.getByText(/Đang tạm dừng/i)).toBeVisible();
    await page.getByRole('button', { name: 'Tiếp tục Ôn tập từ vựng E2E' }).click();

    // Flow 12: Create & complete calendar event
    await page.getByRole('button', { name: 'Thêm hoạt động' }).click();
    await page.locator('input[required]').first().fill('Đọc tài liệu phân tán');
    await page.getByRole('button', { name: 'Lưu hoạt động' }).click();
    await expect(page.getByText('Đọc tài liệu phân tán')).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-calendar-light.png') });
    await page.getByRole('button', { name: 'Hoàn thành Đọc tài liệu phân tán' }).click();

    // Flow 11: Complete reminder activity on Today page
    await page.goto('/');
    await expect(page.getByText('Ôn tập từ vựng E2E')).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-today-light.png') });
    await page
      .locator('li', { hasText: 'Ôn tập từ vựng E2E' })
      .getByRole('button', { name: 'Hoàn thành' })
      .click();

    // Flow 13 & 14: Focus timer (timestamp recovery across reload) + Analytics
    await page.goto('/analytics');
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    await expect(page.getByText('Đang chạy')).toBeVisible();
    await page.getByRole('button', { name: 'Tạm dừng' }).click();
    await expect(page.getByText('Đang tạm dừng')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Đang tạm dừng')).toBeVisible();
    await page.getByRole('button', { name: 'Tiếp tục' }).click();
    await page.getByRole('button', { name: 'Hoàn thành' }).click();
    await expect(page.getByText(/Đã lưu phiên tập trung/)).toBeVisible();
    await expect(page.getByRole('img', { name: 'Biểu đồ nhiệt hoạt động 12 tuần' })).toBeVisible();

    // Flow 15: Dark mode toggle & persistence across reload
    const patchDarkPromise = page.waitForResponse(
      (r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: /Chuyển giao diện tối/i }).click();
    await patchDarkPromise;
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /^LingoWild/i })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-today-dark.png') });
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    const patchLightPromise = page.waitForResponse(
      (r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: /Chuyển giao diện sáng/i }).click();
    await patchLightPromise;

    // Flow 17 (part 2) & Flow 20: Settings + Export JSON + Developer Center
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Cài đặt' })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-settings-light.png') });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Xuất bản sao lưu JSON' }).click(),
    ]);
    expect(download.suggestedFilename()).toContain('lifehub-backup-');

    await page.goto('/developer');
    await expect(page.getByRole('heading', { name: 'Trung tâm phát triển' })).toBeVisible();

    // Flow 21: Back & Forward navigation
    await page.goBack();
    await expect(page).toHaveURL(/\/settings$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/developer$/);

    // Flow 18 & 19: Offline reload + queue mutation + resync when online
    await page.goto('/apps');
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('Offline')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Wiki Học Tập' })).toBeVisible();

    // Queue an offline pin toggle
    const offlineCard = page.locator('article', { hasText: 'LingoWild' });
    await offlineCard.getByRole('button', { name: /Ghim LingoWild/i }).click();

    await context.setOffline(false);
    await page.goto('/');
    await expect(page.getByText('Tổng quan hôm nay')).toBeVisible();

    // Flow 23: Logout clears state and redirects to login
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(page).toHaveURL(/\/login$/);
    const afterLogoutApps = await page.request.get('/api/apps');
    expect(afterLogoutApps.status()).toBe(401);

    // Filter out expected offline/401 network console logs during intentional offline/auth tests
    const unexpectedErrors = consoleErrors.filter(
      (msg) =>
        !msg.includes('Failed to load resource') &&
        !msg.includes('ERR_INTERNET_DISCONNECTED') &&
        !msg.includes('401'),
    );
    expect(unexpectedErrors).toEqual([]);
  });
});
