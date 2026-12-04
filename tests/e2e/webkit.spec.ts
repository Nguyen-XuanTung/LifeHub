import { expect, test } from '@playwright/test';

test.describe('LifeHub WebKit iOS Engine Smoke Check', () => {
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
