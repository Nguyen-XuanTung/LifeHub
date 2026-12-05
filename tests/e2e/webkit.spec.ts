import { expect, test } from '@playwright/test';

test.describe('LifeHub WebKit iOS Engine Smoke Check', () => {
  test('Flow 25: WebKit 27.2 mobile viewport renders core pages without errors or overflow', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/login');
    await expect(page.getByLabel('Mã truy cập cá nhân')).toBeVisible();
    await expect(page.getByText(/GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Hiện mã truy cập' }).click();
    await expect(page.getByLabel('Mã truy cập cá nhân')).toHaveAttribute('type', 'text');
    const loginOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(loginOverflow, 'WebKit horizontal overflow on /login').toBe(false);

    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.waitForLoadState('networkidle');

    for (const route of ['/', '/apps', '/documents', '/tasks', '/calendar', '/analytics', '/settings']) {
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
