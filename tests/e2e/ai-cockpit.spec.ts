import { expect, test } from '@playwright/test';

test.describe('LifeHub AI Cockpit Module Integration E2E', () => {
  test('navigates to /ai-cockpit gracefully offline and renders live proxy accounts cleanly', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/login');
    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await expect(page).toHaveURL(/\/$/);
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // 1. Default local worker has no AI_COCKPIT_API_URL configured -> shows graceful fallback without crashing
    await page.getByRole('link', { name: 'AI Cockpit' }).click();
    await expect(page).toHaveURL(/\/ai-cockpit$/);
    await expect(page.getByText('AI Cockpit API hiện chưa sẵn sàng')).toBeVisible();

    // 2. Intercept /api/ai-cockpit/overview with realistic fixture payload to verify full UI
    await page.route('**/api/ai-cockpit/overview', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          available: true,
          configured: true,
          dashboardUrl: 'https://ai-cockpit.hanpath.workers.dev/',
          overview: {
            totalAccounts: 2,
            planCounts: { ultra: 1, pro: 0, paid: 1, free: 0, unknown: 0 },
            needsReauthCount: 0,
            lowQuotaCount: 1,
            exhaustedCount: 0,
            staleAccountsCount: 0,
            lastSyncedAt: '2026-12-05T10:30:00Z',
            companionOnline: true,
          },
          accounts: [
            {
              id: 'acc-1',
              displayName: 'Ultra Fixture',
              email: 'ultra@example.invalid',
              planTier: 'ultra',
              connectionStatus: 'connected',
              accountGroup: 'Cá nhân',
              notes: '',
              lastSyncedAt: '2026-12-05T10:30:00Z',
              quotaGroups: [
                {
                  id: 'g-1',
                  quotaCategory: 'antigravity_quota',
                  groupKey: 'gemini-models',
                  groupName: 'Gemini Models',
                  bucketId: 'gemini-5h',
                  bucketName: 'Five Hour Limit Remaining',
                  windowType: '5h',
                  modelNames: ['Gemini 4 Neon'],
                  remainingPercent: 86,
                  remainingAmount: null,
                  unit: 'percent',
                  resetAtUtc: '2026-12-05T14:30:00Z',
                  availabilityStatus: 'available',
                  dataSource: 'live_cli',
                  fetchedAt: '2026-12-05T10:30:00Z',
                },
              ],
            },
            {
              id: 'acc-2',
              displayName: 'Paid Fixture',
              email: null,
              planTier: 'paid',
              planSource: 'inferred',
              connectionStatus: 'connected',
              accountGroup: 'Dự phòng',
              notes: '',
              lastSyncedAt: '2026-12-05T10:30:00Z',
              quotaGroups: [
                {
                  id: 'g-2',
                  quotaCategory: 'antigravity_quota',
                  groupKey: 'gemini-models',
                  groupName: 'Gemini Models',
                  bucketId: 'gemini-5h',
                  bucketName: 'Five Hour Limit Remaining',
                  windowType: '5h',
                  modelNames: ['Gemini 4 Neon'],
                  remainingPercent: 14,
                  remainingAmount: null,
                  unit: 'percent',
                  resetAtUtc: '2026-12-01T00:00:00Z',
                  availabilityStatus: 'low',
                  dataSource: 'live_cli',
                  fetchedAt: '2026-12-05T10:30:00Z',
                },
              ],
            },
          ],
        }),
      });
    });

    await page.getByRole('button', { name: 'Làm mới' }).click();
    await expect(page.getByText('Ultra Fixture')).toBeVisible();
    await expect(page.getByText('Paid Fixture')).toBeVisible();
    await expect(page.getByText('86%')).toBeVisible();
    await expect(page.getByText('14%')).toBeVisible();
    await expect(page.getByText(/Đã qua mốc reset/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Kết nối và Thông báo' }).click();
    await expect(page.getByText(/WIN-XXXXX-XXXXX/)).toBeVisible();

    for (const vp of [
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1366, height: 768 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
    }
    expect(consoleErrors).toEqual([]);
  });
});
