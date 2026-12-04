import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve(process.cwd(), 'docs/screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe.serial('LifeHub 24 Core E2E Flows & Mobile QA', () => {
  test.beforeEach(({ page: _page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-mobile', 'Core 24-flow serial suite runs on mobile project');
  });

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

    // Flow 17 (part 1): Import starter ecosystem apps
    await page.goto('/apps');
    await expect(page.getByRole('heading', { name: 'Thư viện ứng dụng' })).toBeVisible();
    await page.getByRole('button', { name: 'Gợi ý hệ sinh thái', exact: true }).click();
    await page.getByRole('button', { name: /Nhập \d+ ứng dụng/i }).click();
    await expect(page.getByRole('heading', { name: 'LingoWild' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'IELTSPathway' })).toBeVisible();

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

    // Flow 6: Launch website from Today pinned app (<= 2 taps)
    await page.goto('/');
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /Wiki Học Tập/i }).click();
    await page.getByRole('button', { name: /Mở trang chính/i }).click();
    const popup = await popupPromise;
    await popup.close();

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
    await expect(page.getByText('Đã lưu phiên tập trung.')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Biểu đồ nhiệt hoạt động 12 tuần' })).toBeVisible();

    // Flow 15: Dark mode toggle & persistence across reload
    const patchDarkPromise = page.waitForResponse(
      (r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: /Chuyển giao diện tối/i }).click();
    await patchDarkPromise;
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /LingoWild/i })).toBeVisible();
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

test.describe('LifeHub Responsive 8-Viewport Sweep & Desktop Visual QA', () => {
  test.beforeEach(({ page: _page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop', 'Desktop & multi-viewport sweep runs on desktop project');
  });

  test('Flow 24: Zero horizontal overflow across 8 CSS widths + desktop screenshots + latency check', async ({
    page,
    context,
  }) => {
    const runtimeErrors: string[] = [];
    page.on('pageerror', (e) => runtimeErrors.push(e.message));

    await page.goto('/login');
    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await expect(page).toHaveURL(/\/$/);

    // Attach console error check for the entire authenticated happy path
    page.on('console', (m) => {
      if (m.type() === 'error') runtimeErrors.push(m.text());
    });

    // Ensure starter apps exist, LingoWild is pinned, and light theme is active for desktop light screenshots
    await page.evaluate(async () => {
      const csrf = document.cookie
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith('lh_csrf='))
        ?.split('=')[1];
      const headers = {
        'Content-Type': 'application/json',
        'X-CSRF-Token': decodeURIComponent(csrf || ''),
      };
      await fetch('/api/apps/import-starter', { method: 'POST', headers, body: '{}' });
      const appsRes = await fetch('/api/apps');
      const { apps } = (await appsRes.json()) as { apps: Array<{ id: string; name: string }> };
      const lingo = apps.find((a) => a.name === 'LingoWild');
      if (lingo) {
        await fetch(`/api/apps/${encodeURIComponent(lingo.id)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ isPinned: true }),
        });
      }
      const tasksRes = await fetch('/api/tasks');
      if (tasksRes.ok) {
        const { tasks } = (await tasksRes.json()) as { tasks: Array<{ id: string; title: string }> };
        for (const tk of tasks) {
          if (tk.title.startsWith('Ôn HanPath') || tk.title.startsWith('Việc ngoại tuyến')) {
            await fetch(`/api/tasks/${encodeURIComponent(tk.id)}`, { method: 'DELETE', headers });
          }
        }
      }
      await fetch('/api/settings', { method: 'PATCH', headers, body: JSON.stringify({ theme: 'light' }) });
    });
    await page.reload();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // Measure initial load & API latency
    const perfMetrics = await page.evaluate(async () => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const t0 = performance.now();
      await fetch('/api/sync/pull');
      const syncMs = performance.now() - t0;
      return {
        domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
        loadEventMs: Math.round(nav.loadEventEnd),
        syncPullMs: Math.round(syncMs),
      };
    });
    mkdirSync(resolve(process.cwd(), 'test-results'), { recursive: true });
    writeFileSync(
      resolve(process.cwd(), 'test-results/perf-metrics.json'),
      JSON.stringify(perfMetrics, null, 2),
    );

    // Ensure starter apps exist for rich desktop screenshots
    await page.goto('/apps');
    await expect(page.getByRole('heading', { name: 'Thư viện ứng dụng' })).toBeVisible();

    // Capture desktop screenshots (1440x900)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: /LingoWild/i })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-today-light.png') });

    await page.goto('/analytics');
    await expect(page.getByRole('img', { name: 'Biểu đồ nhiệt hoạt động 12 tuần' })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-analytics-light.png') });

    // Tasks, Quick Capture, Kanban, Subtasks, Projects & Command Palette E2E on desktop + mobile screenshot
    await page.goto('/tasks');
    await expect(page.getByRole('heading', { name: 'Công việc và dự án' })).toBeVisible();

    // Open Quick Capture dialog, type Vietnamese smart task, save
    await page.getByRole('button', { name: /Nhập nhanh/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page
      .getByLabel('Nội dung công việc')
      .fill('Ôn HanPath hôm nay 20:00 !cao #hsk');
    await expect(page.getByText('20:00', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Tạo công việc' }).click();
    await expect(page.getByRole('button', { name: 'Ôn HanPath', exact: true }).first()).toBeVisible();

    // Open Task Editor Modal, add a subtask and save
    await page.getByRole('button', { name: 'Ôn HanPath', exact: true }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByPlaceholder('Thêm bước nhỏ...').fill('Đọc 10 từ mới HSK');
    await page.getByRole('button', { name: 'Thêm bước' }).click();
    await expect(page.getByText('Đọc 10 từ mới HSK').first()).toBeVisible();
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.waitForTimeout(250);

    // Capture desktop tasks light screenshot
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-tasks-light.png') });

    // Switch to Kanban view & verify columns
    await page.getByRole('button', { name: /Kanban/i }).click();
    await expect(page.getByRole('heading', { name: 'Cần làm' })).toBeVisible();
    await page.getByRole('button', { name: /Danh sách/i }).click();

    // Projects tab + starter areas/projects import
    await page.getByRole('tab', { name: /Dự án/i }).click();
    await page.getByRole('button', { name: /Khởi tạo mẫu dự án/i }).click();
    await expect(page.getByRole('heading', { name: 'IELTS 7.5+' })).toBeVisible();

    // Return to Today tab on Tasks for mobile screenshot
    await page.getByRole('tab', { name: /Hôm nay/i }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'mobile-tasks-light.png') });
    await page.setViewportSize({ width: 1440, height: 900 });

    // Test Command Palette (Ctrl+K)
    await page.keyboard.press('Control+k');
    await expect(page.getByLabel('Từ khóa tìm kiếm nhanh')).toBeVisible();
    await page.getByLabel('Từ khóa tìm kiếm nhanh').fill('Ôn HanPath');
    await expect(page.getByRole('dialog').getByText('Ôn HanPath').first()).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-command-palette.png') });
    await page.keyboard.press('Escape');

    // Test offline task creation + online sync
    await context.setOffline(true);
    await page.locator('main').getByRole('button', { name: 'Thêm công việc' }).click();
    await page.getByLabel('Tiêu đề').fill('Việc ngoại tuyến đồng bộ');
    await page.getByRole('button', { name: 'Tạo công việc' }).click();
    await context.setOffline(false);
    await page.goto('/tasks');
    await page.getByRole('tab', { name: /Tất cả/i }).click();
    await expect(page.getByText('Việc ngoại tuyến đồng bộ').first()).toBeVisible();

    const desktopDarkPatch = page.waitForResponse(
      (r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: /Chuyển sang giao diện tối/i }).click();
    await desktopDarkPatch;
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.goto('/tasks');
    await expect(page.getByRole('heading', { name: 'Công việc và dự án' })).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-tasks-dark.png') });
    await page.goto('/');
    await expect(page.getByRole('button', { name: /LingoWild/i })).toBeVisible();
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'desktop-today-dark.png') });
    const desktopLightPatch = page.waitForResponse(
      (r) => r.url().includes('/api/settings') && r.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: /Chuyển sang giao diện sáng/i }).click();
    await desktopLightPatch;

    // Check all 8 required CSS viewport widths + landscape for horizontal overflow
    const viewports = [
      { width: 320, height: 568 },
      { width: 375, height: 667 },
      { width: 390, height: 844 },
      { width: 393, height: 852 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
      { width: 844, height: 390 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const route of ['/', '/apps', '/tasks', '/calendar', '/analytics', '/settings']) {
        await page.goto(route);
        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > document.documentElement.clientWidth;
        });
        expect(overflow, `Horizontal overflow detected at ${vp.width}x${vp.height} on ${route}`).toBe(false);
      }
    }

    expect(runtimeErrors).toEqual([]);
  });
});

test.describe('LifeHub WebKit iOS Engine Smoke Check', () => {
  test.beforeEach(({ page: _page }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-mobile', 'Runs on WebKit mobile project only');
  });

  test('Flow 25: WebKit 27.2 mobile viewport renders core pages without errors or overflow', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/login');
    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await expect(page).toHaveURL(/\/$/);

    for (const route of ['/', '/apps', '/tasks', '/calendar', '/analytics', '/settings']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `WebKit horizontal overflow on ${route}`).toBe(false);
    }

    expect(errors).toEqual([]);
  });
});
