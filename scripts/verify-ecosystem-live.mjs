/* global document */
import { chromium } from '@playwright/test';

const TARGETS = [
  {
    name: 'LingoWild',
    url: 'https://nguyen-xuantung.github.io/Pokemon/',
    checkSelector: 'canvas',
  },
  {
    name: 'SystemLab',
    url: 'https://nguyen-xuantung.github.io/SystemLab/',
    checkSelector: 'body',
  },
  {
    name: 'LearnAIWithTung',
    url: 'https://nguyen-xuantung.github.io/LearnAIWithTung/',
    checkSelector: 'h1, h2',
  },
  {
    name: 'HanPath',
    url: 'https://hanpath.hanpath.workers.dev/',
    checkSelector: 'h1, h2',
  },
  {
    name: 'LifeHub',
    url: 'https://lifehub.hanpath.workers.dev/',
    checkSelector: 'h1, h2',
  },
];

async function verifyOne(browser, target, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  const res = await page.goto(target.url, { waitUntil: 'networkidle', timeout: 30_000 });
  await page.waitForTimeout(800);
  const status = res ? res.status() : 0;
  const title = await page.title();
  const bodyLen = await page.evaluate(() => document.body.innerText.trim().length);
  const hasEl = await page.locator(target.checkSelector).first().isVisible().catch(() => false);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  await context.close();
  return {
    name: target.name,
    viewport: `${viewport.width}x${viewport.height}`,
    status,
    title,
    bodyLen,
    hasEl,
    overflow,
    pageErrors,
  };
}

async function main() {
  const browser = await chromium.launch();
  try {
    const results = [];
    for (const target of TARGETS) {
      results.push(await verifyOne(browser, target, { width: 1280, height: 800 }));
      results.push(await verifyOne(browser, target, { width: 390, height: 844 }));
    }
    console.info(JSON.stringify(results, null, 2));
    const failed = results.filter(
      (r) => r.status !== 200 || (!r.hasEl && r.bodyLen < 20) || r.pageErrors.length > 0,
    );
    if (failed.length > 0) {
      console.error('FAILED:', JSON.stringify(failed));
      process.exit(1);
    }
  } finally {
    await browser.close();
  }
}

main();
