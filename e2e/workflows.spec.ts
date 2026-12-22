import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';
import { fieldFixture } from './field-fixtures';
import { resolveMutationGuard } from '../lib/e2e-guard';

async function checkPaviaControls(page: Page) {
  await page.goto('/field');
  await page.getByRole('button', { name: '+ Log Activity' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Activity Type/).selectOption('pump_monitoring');
  await dialog.getByRole('combobox', { name: /Well \/ Pump \/ Site/ }).fill('Pavia Plant');
  await dialog.getByRole('option', { name: /Pavia Plant\b/ }).click();
  const row = dialog.locator('.field-row').filter({ has: page.getByLabel(/Raw Pump Set Freq/) });
  const inputs = row.locator('input');
  await expect(inputs).toHaveCount(3);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await row.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await row.screenshot({ path: test.info().outputPath('pavia-vfd-' + width + '.png') });
    const boxes = await inputs.evaluateAll(nodes => nodes.map(node => {
      const { left, right, top, bottom, height } = node.getBoundingClientRect();
      return { left, right, top, bottom, height };
    }));
    for (const [i, box] of boxes.entries()) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      if (width === 1280) {
        expect(Math.abs(box.top - boxes[0].top)).toBeLessThan(1);
        if (i) expect(box.left).toBeGreaterThan(boxes[i - 1].right);
      } else if (i) {
        expect(box.top).toBeGreaterThan(boxes[i - 1].bottom);
      }
    }
  }
}

interface ManifestIcon {
  src: string;
  sizes?: string;
  type?: string;
  purpose?: string;
}

interface WebAppManifest {
  icons?: ManifestIcon[];
}

// 1x1 transparent PNG bytes for synthetic evidence upload during offline workflow tests.
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

// Mutations also require E2E_STAGING_PROJECT_REF to match NEXT_PUBLIC_SUPABASE_URL (see lib/e2e-guard.ts).
const mutationGuard = resolveMutationGuard(process.env);
const allowMutations = mutationGuard.allowed;
const operatorEmail = process.env.E2E_OPERATOR_EMAIL ?? '';
const operatorPassword = process.env.E2E_OPERATOR_PASSWORD ?? '';
const managerEmail = process.env.E2E_MANAGER_EMAIL ?? '';
const managerPassword = process.env.E2E_MANAGER_PASSWORD ?? '';
const adminEmail = process.env.E2E_ADMIN_EMAIL ?? '';
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? '';

const hasOfflineWorkflowEnv = Boolean(
  allowMutations && operatorEmail && operatorPassword && adminEmail && adminPassword,
);
const hasProposalWorkflowEnv = Boolean(
  allowMutations && managerEmail && managerPassword && adminEmail && adminPassword,
);

function attachBrowserErrorListeners(page: Page): {
  pageErrors: string[];
  cspErrors: string[];
} {
  const pageErrors: string[] = [];
  const cspErrors: string[] = [];

  page.on('pageerror', (err: Error) => {
    pageErrors.push(err.message);
  });

  page.on('console', (msg: ConsoleMessage) => {
    const type = msg.type();
    if (type !== 'error' && type !== 'warning') return;
    const text = msg.text();
    if (/content[- ]security[- ]policy|violates the following|refused to (?:execute|apply|load)/i.test(text)) {
      cspErrors.push(text);
    }
  });

  return { pageErrors, cspErrors };
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/^Email$/i).fill(email);
  await page.getByLabel(/^Password$/i).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
}

test.describe('BPWI Workflow & PWA Integrity E2E', () => {
  test('PWA manifest icons resolve as valid images and service worker script exposes /field allowlist without CSP errors', async ({ page, request }) => {
    const { pageErrors, cspErrors } = attachBrowserErrorListeners(page);

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as WebAppManifest;
    const icons = manifest.icons ?? [];
    expect(icons.length).toBeGreaterThan(0);

    for (const icon of icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.status(), `Manifest icon ${icon.src} should return 200`).toBe(200);
      expect(iconRes.headers()['content-type'] ?? '').toMatch(/^image\//i);
    }

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    const swBody = await swRes.text();
    expect(swBody).toMatch(/bpwi-ops-v\d+/);
    expect(swBody).toMatch(/OFFLINE_PAGE_ALLOWLIST\s*=\s*new Set\(\['\/field'\]\)/);

    const workerRes = await request.get('/maplibre-gl-worker.mjs');
    expect(workerRes.status()).toBe(200);
    expect(workerRes.headers()['content-type'] ?? '').toMatch(/javascript/i);
    expect((await workerRes.text()).length).toBeGreaterThan(100_000);

    await page.goto('/login');
    const hasServiceWorkerApi = await page.evaluate(() => typeof navigator.serviceWorker !== 'undefined');
    expect(hasServiceWorkerApi).toBe(true);
    expect(pageErrors).toEqual([]);
    expect(cspErrors).toEqual([]);
  });

  test('@field-offline operator reopens /field offline with queued photo, syncs, and admin verifies and holds evidence', async ({ browser }) => {
    test.setTimeout(120_000);
    test.skip(
      !hasOfflineWorkflowEnv,
      `Mutation E2E skipped (${mutationGuard.reason || 'credentials missing'}). Set E2E_ALLOW_MUTATIONS=true, E2E_STAGING_PROJECT_REF, E2E_OPERATOR_EMAIL/PASSWORD, and E2E_ADMIN_EMAIL/PASSWORD to run authenticated offline workflow tests`,
    );

    const fixture = await fieldFixture();
    const { tag, note: noteText } = fixture;

    const opContext = await browser.newContext({
      permissions: ['geolocation'],
      geolocation: { latitude: 14.5995, longitude: 120.9842, accuracy: 2 },
    });
    const opPage = await opContext.newPage();
    const opErrors = attachBrowserErrorListeners(opPage);

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const adminErrors = attachBrowserErrorListeners(adminPage);

    try {
      await signIn(opPage, operatorEmail, operatorPassword);
      await opPage.goto('/field');

      const logBtn = opPage.getByRole('button', { name: '+ Log Activity' });
      await expect(logBtn).toBeVisible({ timeout: 20_000 });

      await opPage.waitForFunction(async () =>
        Boolean(navigator.serviceWorker.controller && await caches.match('/field')),
      );
      await opContext.setOffline(true);
      await expect(opPage.getByText(/Offline Mode:/i)).toBeVisible({ timeout: 10_000 });

      await logBtn.click();
      const dialog = opPage.getByRole('dialog');
      await expect(dialog).toBeVisible();

      await dialog.getByLabel(/Activity Type/).selectOption('pump_monitoring');
      await dialog.getByRole('combobox', { name: /Well \/ Pump \/ Site/ }).fill('BAR Well 1');
      await dialog.getByRole('option', { name: /BAR Well 1\b/ }).click();
      await dialog.getByRole('button', { name: /Attach GPS/i }).click();
      // A fix seeded before sign-in may be older than the five-second freshness window.
      await opContext.setGeolocation({ latitude: 14.5995, longitude: 120.9842, accuracy: 2 });
      await expect(dialog.getByText(/GPS ±/i)).toBeVisible({ timeout: 10_000 });

      await dialog.locator('input[type="file"]').setInputFiles({
        name: `${tag}.png`,
        mimeType: 'image/png',
        buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
      });
      await expect(dialog.getByRole('img', { name: /Field attachment 1/i })).toBeVisible({ timeout: 10_000 });

      await dialog.getByLabel(/Field Notes \/ Observations/i).fill(noteText);
      await dialog.getByRole('button', { name: 'Submit Activity Log' }).click();

      await expect(dialog).toBeHidden({ timeout: 10_000 });
      await expect(opPage.getByText(/1 waiting/i)).toBeVisible({ timeout: 10_000 });

      // Discard the app's entire in-memory state, retaining only this device's browser storage.
      await opPage.close();
      const reopened = await opContext.newPage();
      const reopenedErrors = attachBrowserErrorListeners(reopened);
      await reopened.goto('/field', { waitUntil: 'domcontentloaded' });
      await expect(reopened.getByText(/Offline Mode:/i)).toBeVisible();
      await expect(reopened.getByText(/1 waiting\b/i)).toBeVisible();

      await opContext.setOffline(false);
      await expect(reopened.getByText(/Synced 1 queued item/i)).toBeVisible({ timeout: 25_000 });

      await fixture.checkLog('submitted', null);
      await signIn(adminPage, adminEmail, adminPassword);
      await adminPage.goto('/activities');

      const cards = adminPage.getByRole('button', { name: 'Cards', exact: true });
      await cards.click();
      const card = adminPage.locator('.card').filter({ hasText: noteText });
      await expect(card).toBeVisible({ timeout: 20_000 });

      await card.getByRole('button', { name: /Verify/i }).click();
      await expect(card.getByText('Verified', { exact: true })).toBeVisible({ timeout: 15_000 });

      await card.getByRole('button', { name: 'Hold Photos' }).click();
      await expect(card.getByRole('button', { name: 'Release Hold' })).toBeVisible({ timeout: 15_000 });

      await adminPage.reload();
      await cards.click();
      await expect(card.getByRole('button', { name: 'Release Hold' })).toBeVisible();
      await expect(card.getByText('Verified', { exact: true })).toBeVisible();
      await fixture.checkLog('verified', null);
      const [saved] = await fixture.readLogs();
      expect(saved.photo_hold).toBe(true);
      expect(saved.photo_urls).toHaveLength(1);
      expect(await fixture.capturePhotos()).toBe(1);
      expect(reopenedErrors.pageErrors).toEqual([]);
      expect(reopenedErrors.cspErrors).toEqual([]);
      expect(opErrors.pageErrors).toEqual([]);
      expect(opErrors.cspErrors).toEqual([]);
      expect(adminErrors.pageErrors).toEqual([]);
      expect(adminErrors.cspErrors).toEqual([]);
      await card.getByRole('button', { name: 'Release Hold' }).click();
      await expect(card.getByRole('button', { name: 'Hold Photos' })).toBeVisible();
      await card.getByRole('button', { name: 'More log actions' }).click();
      await adminPage.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      await adminPage.getByRole('button', { name: 'Delete log' }).click();
      await expect(card).toHaveCount(0);
    } finally {
      await opContext.close();
      await adminContext.close();
      await fixture.cleanup();
    }
  });

  test('@field-pm operator completes the selected PM and admin verifies the linked log', async ({ browser }) => {
    test.setTimeout(100_000);
    test.skip(!hasOfflineWorkflowEnv, mutationGuard.reason || 'Operator and admin accounts required');
    const fixture = await fieldFixture();
    const operator = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true,
      permissions: ['geolocation'], geolocation: { latitude: 10.77, longitude: 122.54, accuracy: 2 },
    });
    const admin = await browser.newContext();
    try {
      await fixture.createTasks();
      const page = await operator.newPage();
      const errors = attachBrowserErrorListeners(page);
      await signIn(page, operatorEmail, operatorPassword);
      await page.goto('/field');
      const task = page.locator('.mobile-task-card:visible').filter({ hasText: fixture.tag });
      const next = page.locator('.field-next-task-card:visible').filter({ hasText: fixture.tag });
      await next.getByRole('button', { name: 'Log Activity for Next Task' })
        .or(task.getByRole('button', { name: 'Log & Complete' })).first().click({ timeout: 15_000 });
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(fixture.tag);
      await expect(dialog.getByRole('combobox', { name: /Well \/ Pump \/ Site/ })).toHaveValue(fixture.site.name);
      await dialog.getByRole('button', { name: /Attach GPS/i }).click();
      await expect(dialog.getByText(/GPS ±/i)).toBeVisible();
      await dialog.getByLabel(/Field Notes \/ Observations/i).fill(fixture.note);
      await dialog.getByRole('button', { name: 'Log Activity & Complete PM' }).click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      await fixture.checkLog('submitted', fixture.selected);
      await fixture.checkTasks();

      const reviewer = await admin.newPage();
      const reviewErrors = attachBrowserErrorListeners(reviewer);
      await signIn(reviewer, adminEmail, adminPassword);
      await reviewer.goto('/activities');
      await reviewer.getByRole('button', { name: 'Cards', exact: true }).click();
      const card = reviewer.locator('.card').filter({ hasText: fixture.note });
      await card.getByRole('button', { name: 'Verify', exact: true }).click({ timeout: 15_000 });
      await expect(card.getByText('Verified', { exact: true })).toBeVisible();
      await fixture.checkLog('verified', fixture.selected);
      await fixture.checkTasks();
      await page.reload();
      // The offline shell first paints a cached snapshot, then remounts the task tabs.
      await expect(page.getByRole('button', { name: 'Refresh field data' })).toBeEnabled({ timeout: 15_000 });
      await page.getByRole('tab', { name: 'Completed', exact: true }).click();
      await expect(task).toContainText('Done');
      for (const captured of [errors, reviewErrors]) {
        expect(captured.pageErrors).toEqual([]);
        expect(captured.cspErrors).toEqual([]);
      }
    } finally {
      await operator.close();
      await admin.close();
      await fixture.cleanup();
    }
  });

  test('@roster department head proposes a roster change on / and admin reviews and rejects cleanup proposal on /requests', async ({ browser }) => {
    test.skip(
      !hasProposalWorkflowEnv,
      `Mutation E2E skipped (${mutationGuard.reason || 'credentials missing'}). Set E2E_ALLOW_MUTATIONS=true, E2E_STAGING_PROJECT_REF, E2E_MANAGER_EMAIL/PASSWORD, and E2E_ADMIN_EMAIL/PASSWORD to run proposal/approval workflow tests`,
    );

    const tag = `E2E-REQ-${Date.now()}`;
    const mgrContext = await browser.newContext();
    const mgrPage = await mgrContext.newPage();
    const mgrErrors = attachBrowserErrorListeners(mgrPage);

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const adminErrors = attachBrowserErrorListeners(adminPage);

    test.setTimeout(90_000);
    try {
      await signIn(mgrPage, managerEmail, managerPassword);
      await mgrPage.goto('/?view=roster');
      const grid = mgrPage.getByRole('grid');
      await expect(grid).toBeVisible({ timeout: 20_000 });
      await mgrPage.getByRole('button', { name: 'Propose Changes', exact: true }).click();

      const submit = mgrPage.getByRole('button', { name: 'Submit for Approval' });
      await expect(submit, 'Use a dedicated staging manager with no existing drafts').toHaveCount(0);
      const target = grid.locator('td[data-rc="0-0"]');
      await expect(target).toBeVisible();
      await expect(target).not.toHaveAccessibleName(/Pending proposal/);
      const current = await target.getAttribute('aria-label');
      const shifts = mgrPage.locator('.roster-palette > button.chip-btn:not(.roster-area, .roster-no-area)');
      const index = (await shifts.allTextContents()).findIndex(code => !current?.includes(', ' + code.trim() + ', '));
      expect(index, 'Seed an alternative shift for the first roster cell').toBeGreaterThanOrEqual(0);
      await shifts.nth(index).click();
      await target.click();
      await submit.click();
      const proposal = mgrPage.getByRole('dialog', { name: 'Submit Schedule Proposal' });
      await proposal.locator('#submit-note-input').fill(tag);
      await proposal.getByRole('button', { name: 'Submit 1 Change', exact: true }).click();
      await expect(proposal).toBeHidden({ timeout: 15_000 });
      await expect(submit).toHaveCount(0);

      await mgrPage.goto('/requests');
      const ownRequest = mgrPage.locator('.request-card').filter({ hasText: tag });
      await expect(ownRequest).toBeVisible();

      await signIn(adminPage, adminEmail, adminPassword);
      await adminPage.goto('/requests');
      const request = adminPage.locator('.request-card').filter({ hasText: tag });
      await request.getByRole('button', { name: /Reject all/ }).click();
      const rejection = adminPage.getByRole('dialog', { name: 'Reject 1 open item' });
      await rejection.getByLabel('Reason for rejection').fill('E2E cleanup');
      await rejection.getByRole('button', { name: 'Confirm rejection' }).click();
      await expect(rejection).toBeHidden();
      await expect(request).toHaveCount(0);

      await mgrPage.reload();
      await mgrPage.getByRole('tab', { name: /Rejected/i }).click();
      await expect(ownRequest).toContainText('1 rejected');
      await expect(ownRequest).toContainText('E2E cleanup');

      await mgrPage.goto('/?view=roster');
      await expect(target).toHaveAttribute('aria-label', current!);
      expect(mgrErrors.pageErrors).toEqual([]);
      expect(mgrErrors.cspErrors).toEqual([]);
      expect(adminErrors.pageErrors).toEqual([]);
      expect(adminErrors.cspErrors).toEqual([]);
    } finally {
      await mgrContext.close();
      await adminContext.close();
    }
  });

  test('@pavia Pavia Plant daily reading flows into Employee Accomplishment Report and PM planner filters sites by activity', async ({ browser }) => {
    test.skip(
      !hasOfflineWorkflowEnv,
      `Mutation E2E skipped (${mutationGuard.reason || 'credentials missing'}). Set E2E_ALLOW_MUTATIONS=true, E2E_STAGING_PROJECT_REF, E2E_OPERATOR_EMAIL/PASSWORD, and E2E_ADMIN_EMAIL/PASSWORD to run Pavia Plant & PM E2E workflow`,
    );

    test.setTimeout(90_000);
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const adminErrors = attachBrowserErrorListeners(adminPage);

    try {
      await signIn(adminPage, adminEmail, adminPassword);

      // 1. Verify interactive activity-aligned site filtering in Schedule PM Task
      await adminPage.goto('/pm');
      await expect(adminPage.getByRole('button', { name: /^\+ Schedule PM$/i })).toBeVisible({ timeout: 20_000 });
      await adminPage.getByRole('button', { name: /^\+ Schedule PM$/i }).click();
      const pmDialog = adminPage.getByRole('dialog');
      const activity = pmDialog.getByLabel(/Activity/i);
      const location = pmDialog.getByRole('combobox', { name: /Locations \/ areas/i });
      await activity.selectOption('TANK');
      await location.fill('LEG Tank 1');
      await expect(pmDialog.getByRole('option', { name: /LEG Tank 1\b/ })).toBeVisible();
      await activity.selectOption('PULL');
      await expect(pmDialog.getByText(/\(Wells only\)/i)).toBeVisible();
      await location.fill('LEG Tank 1');
      await expect(pmDialog.getByText(/No saved area\/site matches "LEG Tank 1"/)).toBeVisible();
      await location.fill('BAR Well 1');
      const locations = pmDialog.getByRole('listbox');
      await expect(locations.getByRole('option', { name: /BAR Well 1\b/ })).toBeVisible();
      await pmDialog.getByRole('button', { name: 'Cancel' }).click();

      // Use the dedicated, unsaved report fixture documented in docs/STAGING_E2E.md.
      await adminPage.goto('/pavia-plant');
      await expect(adminPage.getByRole('heading', { name: 'Pavia Plant — Ops' })).toBeVisible({ timeout: 20_000 });

      await adminPage.goto('/reports?tab=generate');
      const employee = adminPage.getByLabel('Employee', { exact: true });
      const fixture = employee.getByRole('option', { name: /^E2E Pavia Operator(?: ·|$)/ });
      await expect(fixture).toHaveCount(1);
      await employee.selectOption({ label: await fixture.innerText() });
      // Wait for the controlled form to load the employee before changing its date.
      const reload = adminPage.getByRole('button', { name: 'Reload Logged Activities' });
      await expect(reload).toBeEnabled();
      const date = adminPage.getByLabel('Employee report date');
      await date.fill('2025-01-15');
      await expect(date).toHaveValue('2025-01-15');
      await adminPage.getByLabel('Employee Shift').selectOption('');
      const reading = adminPage.locator('.bpems-sheet tr').filter({ hasText: 'E2E-PAVIA-20250115' });
      await expect(reading).toHaveCount(1, { timeout: 15_000 });
      await expect(reading).toContainText('PLANT METERS');
      await expect(reading).toContainText('Pavia Plant Daily Meter Reading');
      await expect(reading).toContainText('Power: 12,345 kWh');
      await reload.click();
      await expect(reload).toBeEnabled();
      await expect(reading).toHaveCount(1);
      await expect(adminPage.getByRole('button', { name: 'Load Saved Report' })).toHaveCount(0);

      const operator = await browser.newPage();
      try {
        await signIn(operator, operatorEmail, operatorPassword);
        await checkPaviaControls(operator);
      } finally {
        await operator.close();
      }

      expect(adminErrors.pageErrors).toEqual([]);
      expect(adminErrors.cspErrors).toEqual([]);
    } finally {
      await adminContext.close();
    }
  });
});
