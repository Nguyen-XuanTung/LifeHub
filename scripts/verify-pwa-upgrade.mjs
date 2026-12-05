/* global document, navigator, caches, fetch, Response, setTimeout */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, webkit } from '@playwright/test';

const ROOT = process.cwd();
const PORT = 8791;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VERSION_A = 'v1.0.0-upgrade-a';
const VERSION_B = 'v2.0.0-upgrade-b';

function runCommandSync(cmd, args, extraEnv = {}) {
  const fullEnv = { ...process.env, ...extraEnv };
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', cmd, ...args], {
      cwd: ROOT,
      env: fullEnv,
      stdio: 'inherit',
    });
    return;
  }
  execFileSync(cmd, args, { cwd: ROOT, env: fullEnv, stdio: 'inherit' });
}

function buildVersion(versionId) {
  console.log(`\n[upgrade-e2e] Building real production bundle for ${versionId}...`);
  runCommandSync('npm', ['run', 'build'], {
    LIFEHUB_BUILD_ID: versionId,
    LIFEHUB_GIT_SHA: versionId.slice(0, 7),
    LIFEHUB_BUILT_AT: new Date().toISOString(),
  });
  const versionJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'dist/client/version.json'), 'utf8'),
  );
  if (versionJson.version !== versionId) {
    throw new Error(`Expected version.json=${versionId}, got ${versionJson.version}`);
  }
}

async function waitForHealth(timeoutMs = 45_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error('Timed out waiting for wrangler dev /api/health');
}

function startWrangler() {
  const wranglerBin = path.join(
    ROOT,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler',
  );
  const proc =
    process.platform === 'win32'
      ? spawn('cmd.exe', ['/c', wranglerBin, 'dev', '--port', String(PORT), '--ip', '127.0.0.1'], {
          cwd: ROOT,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : spawn(wranglerBin, ['dev', '--port', String(PORT), '--ip', '127.0.0.1'], {
          cwd: ROOT,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
  return proc;
}

function stopProcess(proc) {
  if (!proc || proc.killed) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function runUpgradeForEngine(engineName, browserType) {
  console.log(`\n========== [${engineName}] Real Version A -> Version B Upgrade E2E ==========`);

  // 1. Build Version A and start local Worker
  buildVersion(VERSION_A);
  runCommandSync('npm', ['run', 'db:migrate:local']);

  let serverProc = startWrangler();
  const browser = await browserType.launch();

  try {
    await waitForHealth();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'allow',
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Step 1-2: Open Version A and sign in
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Đăng nhập phiên phát triển/i }).click();
    await page.waitForURL(`${BASE_URL}/`);

    // Wait for SW vA to register & control
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    // Reload once so SW vA actively controls the client
    await page.reload({ waitUntil: 'networkidle' });

    // Disable auto-apply temporarily so we can verify explicit banner & offline-during-update behavior
    await page.goto(`${BASE_URL}/settings`, { waitUntil: 'networkidle' });
    const verA = await page.getByTestId('app-current-version').innerText();
    if (verA.trim() !== VERSION_A) {
      throw new Error(`[${engineName}] Expected initial version ${VERSION_A}, got ${verA}`);
    }
    const autoCheckbox = page.getByLabel(/Tự động cập nhật khi an toàn/i);
    if (await autoCheckbox.isChecked()) {
      await autoCheckbox.uncheck();
    }

    // Seed handoff cache entry to verify SW activation preserves lifehub-handoff-v1
    await page.evaluate(async () => {
      const c = await caches.open('lifehub-handoff-v1');
      await c.put(
        '/handoff-pending',
        new Response(JSON.stringify({ handoffPath: '/open/reminder/occ-upgrade-test', clickedAt: Date.now() }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });

    // Step 3-4: Verify all 5 official apps exist automatically, create task, reminder, reorder apps
    const setupResult = await page.evaluate(async (engine) => {
      const csrf = decodeURIComponent(
        document.cookie
          .split(';')
          .map((s) => s.trim())
          .find((s) => s.startsWith('lh_csrf='))
          ?.split('=')[1] ?? '',
      );
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };

      // Clean any previous test artifacts from earlier runs
      const tasksRes = await fetch('/api/tasks');
      const { tasks: existingTasks } = await tasksRes.json();
      for (const t of existingTasks) {
        if (String(t.title).startsWith('UpgradeTask-') || String(t.title).startsWith('OfflineUpgradeTask-')) {
          await fetch(`/api/tasks/${encodeURIComponent(t.id)}`, { method: 'DELETE', headers });
        }
      }
      const remsRes = await fetch('/api/reminders');
      const { reminders: existingRems } = await remsRes.json();
      for (const r of existingRems) {
        if (String(r.title).startsWith('UpgradeReminder-')) {
          await fetch(`/api/reminders/${encodeURIComponent(r.id)}`, { method: 'DELETE', headers });
        }
      }
      const docsRes = await fetch('/api/documents');
      if (docsRes.ok) {
        const { documents: existingDocs, collections: existingCols } = await docsRes.json();
        for (const d of existingDocs) {
          if (String(d.title).startsWith('UpgradeDoc-') || String(d.title).startsWith('OfflineUpgradeDoc-')) {
            await fetch(`/api/documents/${encodeURIComponent(d.id)}?permanent=true`, { method: 'DELETE', headers });
          }
        }
        for (const c of existingCols) {
          if (String(c.name).startsWith('UpgradeCol-')) {
            await fetch(`/api/document-collections/${encodeURIComponent(c.id)}`, {
              method: 'DELETE',
              headers,
              body: JSON.stringify({ mode: 'move_to_root' }),
            });
          }
        }
      }

      const appsRes = await fetch('/api/apps');
      const { apps } = await appsRes.json();
      const reversedIds = [...apps].reverse().map((a) => a.id);
      await fetch('/api/apps/reorder', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ orderedIds: reversedIds }),
      });

      const taskTitle = `UpgradeTask-${engine}`;
      const remTitle = `UpgradeReminder-${engine}`;
      const taskCreate = await fetch('/api/tasks', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: taskTitle, priority: 'high', status: 'todo' }),
      });
      if (!taskCreate.ok) throw new Error(`Create task failed: ${taskCreate.status}`);

      const remCreate = await fetch('/api/reminders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: remTitle,
          body: 'Kiểm tra bảo toàn sau cập nhật',
          scheduleKind: 'daily',
          localTime: '08:15',
          startDate: '2026-12-04',
          weekdays: [0, 1, 2, 3, 4, 5, 6],
        }),
      });
      if (!remCreate.ok) throw new Error(`Create reminder failed: ${remCreate.status}`);

      const colTitle = `UpgradeCol-${engine}`;
      const colCreate = await fetch('/api/document-collections', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: colTitle, iconValue: 'Folder', color: '#315C49' }),
      });
      if (!colCreate.ok) throw new Error(`Create collection failed: ${colCreate.status}`);
      const { collection: createdCol } = await colCreate.json();

      const docTitle = `UpgradeDoc-${engine}`;
      const docCreate = await fetch('/api/documents', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: docTitle,
          url: `https://drive.google.com/drive/folders/upgrade_${engine}`,
          collectionId: createdCol.id,
        }),
      });
      if (!docCreate.ok) throw new Error(`Create doc failed: ${docCreate.status}`);

      return {
        appCount: apps.length,
        expectedFirstAppId: reversedIds[0],
        taskTitle,
        remTitle,
        colTitle,
        docTitle,
      };
    }, engineName);

    if (setupResult.appCount < 6) {
      throw new Error(`[${engineName}] Expected >= 6 starter apps (including KnowledgeVerse), got ${setupResult.appCount}`);
    }

    // Step 5: Record offline data (queue mutation while offline, then reconnect & flush)
    await page.goto(`${BASE_URL}/tasks`, { waitUntil: 'networkidle' });
    await context.setOffline(true);
    await page.locator('main').getByRole('button', { name: 'Thêm công việc' }).click();
    const offlineTitle = `OfflineUpgradeTask-${engineName}`;
    await page.getByLabel('Tiêu đề').fill(offlineTitle);
    await page.getByRole('button', { name: 'Tạo công việc' }).click();
    const syncAfterOffline = page
      .waitForResponse((res) => res.url().includes('/api/sync/pull') && res.status() === 200, { timeout: 10_000 })
      .catch(() => null);
    await context.setOffline(false);
    await syncAfterOffline;
    await page.waitForLoadState('networkidle');

    // Step 6: Atomically deploy Version B on the same origin while the Version A PWA tab stays open!
    stopProcess(serverProc);
    await new Promise((r) => setTimeout(r, 800));
    buildVersion(VERSION_B);
    serverProc = startWrangler();
    await waitForHealth();

    // Step 7-8: Navigate within the open Version A SPA to Settings (NOT full page reload!), trigger update check
    await page.getByRole('button', { name: 'Cài đặt' }).click();
    await page.getByRole('heading', { name: 'Cập nhật ứng dụng' }).waitFor({ timeout: 10_000 });
    const stillVerA = await page.getByTestId('app-current-version').innerText();
    if (stillVerA.trim() !== VERSION_A) {
      throw new Error(`[${engineName}] Expected SPA to still be running ${VERSION_A} before applying update, got ${stillVerA}`);
    }
    await page.getByRole('button', { name: 'Kiểm tra cập nhật ngay' }).click();
    await page.getByText('Đã có phiên bản mới').first().waitFor({ timeout: 15_000 });

    // Offline resilience during update: go offline -> update button disables safely & data stays intact
    await context.setOffline(true);
    await page.waitForTimeout(300);
    const updateBannerBtn = page.getByRole('button', { name: 'Cập nhật và mở lại' }).first();
    const disabledOffline = await updateBannerBtn.isDisabled();
    if (!disabledOffline) {
      throw new Error(`[${engineName}] Update button should disable when offline`);
    }
    const syncBeforeReload = page
      .waitForResponse((res) => res.url().includes('/api/sync/pull') && res.status() === 200, { timeout: 10_000 })
      .catch(() => null);
    await context.setOffline(false);
    await syncBeforeReload;
    await page.waitForLoadState('networkidle');

    // Step 9: Click "Cập nhật và mở lại" and wait for reload to Version B
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 20_000 }),
      updateBannerBtn.click(),
    ]);

    // Wait briefly for new SW activation & stale cache cleanup
    await page.waitForTimeout(600);

    // Step 10-15: Verify Version B active, old shell cache evicted, handoff cache preserved, session & data intact, 0 duplicates
    const verB = await page.getByTestId('app-current-version').innerText();
    if (verB.trim() !== VERSION_B) {
      throw new Error(`[${engineName}] Expected upgraded version ${VERSION_B}, got ${verB}`);
    }

    const postUpgrade = await page.evaluate(async (expected) => {
      const cacheKeys = await caches.keys();
      const handoffCache = await caches.open('lifehub-handoff-v1');
      const handoffEntry = await handoffCache.match('/handoff-pending');
      const hasHandoff = Boolean(handoffEntry);

      const meRes = await fetch('/api/auth/me');
      const appsRes = await fetch('/api/apps');
      const tasksRes = await fetch('/api/tasks');
      const remsRes = await fetch('/api/reminders');
      const docsRes = await fetch('/api/documents');

      const apps = ((await appsRes.json()).apps) ?? [];
      const tasks = ((await tasksRes.json()).tasks) ?? [];
      const reminders = ((await remsRes.json()).reminders) ?? [];
      const docsPayload = await docsRes.json();
      const docs = docsPayload.documents ?? [];
      const docCols = docsPayload.collections ?? [];

      const catalogKeys = apps.map((a) => a.catalogKey).filter(Boolean);
      const uniqueCatalogKeys = new Set(catalogKeys);

      return {
        authedStatus: meRes.status,
        cacheKeys,
        hasHandoff,
        appCount: apps.length,
        hasKnowledgeVerse: apps.some((a) => a.catalogKey === 'knowledgeverse'),
        duplicateCatalogKeys: catalogKeys.length - uniqueCatalogKeys.size,
        firstAppId: apps[0]?.id ?? null,
        hasTask: tasks.some((t) => t.title === expected.taskTitle),
        hasOfflineTask: tasks.some((t) => t.title === expected.offlineTitle),
        hasReminder: reminders.some((r) => r.title === expected.remTitle),
        hasCollection: docCols.some((c) => c.name === expected.colTitle),
        hasDocument: docs.some((d) => d.title === expected.docTitle),
        swSupported: 'serviceWorker' in navigator,
        hasSwController: Boolean(navigator.serviceWorker?.controller),
      };
    }, {
      taskTitle: setupResult.taskTitle,
      offlineTitle,
      remTitle: setupResult.remTitle,
      colTitle: setupResult.colTitle,
      docTitle: setupResult.docTitle,
    });

    console.log(`[${engineName}] Post-upgrade verification:`, JSON.stringify(postUpgrade, null, 2));

    if (postUpgrade.authedStatus !== 200) throw new Error(`[${engineName}] Session lost after upgrade!`);
    if (postUpgrade.duplicateCatalogKeys !== 0) throw new Error(`[${engineName}] Duplicate catalog apps found!`);
    if (postUpgrade.firstAppId !== setupResult.expectedFirstAppId) {
      throw new Error(`[${engineName}] Custom app order lost after upgrade!`);
    }
    if (!postUpgrade.hasTask) throw new Error(`[${engineName}] Task lost after upgrade!`);
    if (!postUpgrade.hasOfflineTask) throw new Error(`[${engineName}] Offline-created task lost after upgrade!`);
    if (!postUpgrade.hasReminder) throw new Error(`[${engineName}] Reminder lost after upgrade!`);
    if (!postUpgrade.hasCollection) throw new Error(`[${engineName}] Document collection lost after upgrade!`);
    if (!postUpgrade.hasDocument) throw new Error(`[${engineName}] Document lost after upgrade!`);
    if (!postUpgrade.hasKnowledgeVerse) throw new Error(`[${engineName}] KnowledgeVerse missing after upgrade!`);
    if (!postUpgrade.hasHandoff) throw new Error(`[${engineName}] Notification handoff cache lost after upgrade!`);
    if (postUpgrade.cacheKeys.includes(`lifehub-shell-${VERSION_A}`)) {
      throw new Error(`[${engineName}] Stale Version A cache was not evicted!`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`[${engineName}] Runtime page errors: ${pageErrors.join('; ')}`);
    }

    await context.close();
    console.log(`[${engineName}] PASS: Real upgrade ${VERSION_A} -> ${VERSION_B} verified!`);
  } finally {
    await browser.close();
    stopProcess(serverProc);
    await new Promise((r) => setTimeout(r, 800));
  }
}

async function main() {
  try {
    await runUpgradeForEngine('chromium', chromium);
    await runUpgradeForEngine('webkit', webkit);
    console.log('\nALL REAL VERSION A -> VERSION B PWA UPGRADE TESTS PASSED (Chromium + WebKit)!');
  } finally {
    // Restore clean real git-SHA production build
    console.log('\n[upgrade-e2e] Rebuilding clean real production bundle...');
    runCommandSync('npm', ['run', 'build']);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
