/* global document, navigator */
import { chromium } from '@playwright/test';

const TARGETS = [
  {
    name: 'LingoWild',
    url: 'https://nguyen-xuantung.github.io/Pokemon/',
    deepRoutes: ['/'],
    checkSelector: 'canvas',
    expectSw: false,
  },
  {
    name: 'SystemLab',
    url: 'https://nguyen-xuantung.github.io/SystemLab/',
    deepRoutes: ['/'],
    checkSelector: 'body',
    expectSw: false,
  },
  {
    name: 'LearnAIWithTung',
    url: 'https://nguyen-xuantung.github.io/LearnAIWithTung/',
    deepRoutes: ['/', '/#/algorithms'],
    checkSelector: 'h1, h2',
    expectSw: false,
  },
  {
    name: 'HanPath',
    url: 'https://hanpath.hanpath.workers.dev/',
    deepRoutes: ['/', '/vocabulary'],
    checkSelector: 'h1, h2',
    expectSw: true,
  },
  {
    name: 'IELTSPathway',
    url: 'https://ielts-pathway.hanpath.workers.dev/',
    deepRoutes: ['/', '/reading'],
    checkSelector: 'h1, h2',
    expectSw: false,
  },
  {
    name: 'LifeHub',
    url: 'https://lifehub.hanpath.workers.dev/',
    deepRoutes: ['/', '/login'],
    checkSelector: 'h1, h2',
    expectSw: true,
  },
];

function isExpectedFailClosedApiUrl(url, status) {
  return (url.includes('/api/') && (status === 401 || status === 503));
}

async function verifyOne(browser, target, routePath, viewport) {
  const base = target.url.endsWith('/') ? target.url.slice(0, -1) : target.url;
  const fullUrl = routePath === '/' ? target.url : `${base}${routePath}`;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];

  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!txt.includes('401') && !txt.includes('503') && !txt.includes('status of 401') && !txt.includes('status of 503')) {
        consoleErrors.push(txt);
      }
    }
  });
  page.on('response', (res) => {
    const st = res.status();
    if (st >= 400 && !isExpectedFailClosedApiUrl(res.url(), st)) {
      badResponses.push(`${st} ${res.url()}`);
    }
  });

  const res = await page.goto(fullUrl, { waitUntil: 'networkidle', timeout: 30_000 });
  await page.waitForTimeout(800);
  const status = res ? res.status() : 0;
  const title = await page.title();
  const metrics = await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img'));
    const brokenImages = imgs.filter((img) => img.complete && img.naturalWidth === 0).map((img) => img.src);
    const swSupported = 'serviceWorker' in navigator;
    let swControlled = false;
    let swRegistrations = 0;
    if (swSupported) {
      swControlled = Boolean(navigator.serviceWorker.controller);
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      swRegistrations = regs.length;
    }
    return {
      bodyLen: document.body.innerText.trim().length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      brokenImages,
      swSupported,
      swControlled,
      swRegistrations,
    };
  });
  const hasEl = await page.locator(target.checkSelector).first().isVisible().catch(() => false);
  await context.close();
  return {
    name: target.name,
    route: routePath,
    viewport: `${viewport.width}x${viewport.height}`,
    status,
    title,
    bodyLen: metrics.bodyLen,
    hasEl,
    overflow: metrics.overflow,
    brokenImagesCount: metrics.brokenImages.length,
    swRegistrations: metrics.swRegistrations,
    badResponses,
    consoleErrors,
    pageErrors,
  };
}

async function main() {
  const browser = await chromium.launch();
  try {
    const results = [];
    for (const target of TARGETS) {
      for (const routePath of target.deepRoutes) {
        results.push(await verifyOne(browser, target, routePath, { width: 1280, height: 800 }));
        results.push(await verifyOne(browser, target, routePath, { width: 390, height: 844 }));
      }
    }
    console.info(JSON.stringify(results, null, 2));
    const failed = results.filter(
      (r) =>
        r.status !== 200 ||
        (!r.hasEl && r.bodyLen < 20) ||
        r.overflow ||
        r.brokenImagesCount > 0 ||
        r.badResponses.length > 0 ||
        r.consoleErrors.length > 0 ||
        r.pageErrors.length > 0,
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
