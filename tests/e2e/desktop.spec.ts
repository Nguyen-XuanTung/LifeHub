import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve(process.cwd(), 'docs/screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });


test.describe('LifeHub Responsive 8-Viewport Sweep & Desktop Visual QA', () => {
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
    await expect(page.getByRole('button', { name: /^LingoWild/i })).toBeVisible();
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
    await expect(page.getByRole('button', { name: /^LingoWild/i })).toBeVisible();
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
      for (const route of ['/', '/apps', '/documents', '/tasks', '/calendar', '/analytics', '/settings']) {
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
