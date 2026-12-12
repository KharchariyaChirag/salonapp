import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.describe('SalonLive End-to-End (Admin, Staff Quick-Log, Public Live WebSocket & Responsive)', () => {
  test('renders public status without login, pushes live updates via WebSocket, logs staff service, and avoids overflow', async ({
    browser,
    page,
  }) => {
    const runId = randomUUID().slice(0, 8);
    const slug = `e2e-${runId}`;
    const businessName = `E2E-Studio-${runId}`;
    const adminEmail = `e2e-admin-${runId}@test.local`;
    const staffEmail = `e2e-staff-${runId}@test.local`;
    const passwordPlain = 'E2ePass!2026';

    // 1. Provision isolated E2E tenant via operator CLI
    execFileSync(
      process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      [
        '--filter',
        '@salonlive/api',
        'provision',
        '--business',
        businessName,
        '--location',
        'Main',
        '--slug',
        slug,
        '--owner-email',
        adminEmail,
        '--owner-name',
        'E2E-Owner',
        '--password',
        passwordPlain,
      ],
      { stdio: 'pipe', shell: process.platform === 'win32' },
    );

    // 2. Admin signs in, creates a service, staff member, rate, traffic resource & opens salon
    const adminContext = await browser.newContext({
      viewport: page.viewportSize() ?? { width: 1280, height: 800 },
    });
    const adminPage = await adminContext.newPage();

    try {
      await adminPage.goto('/login');
      const adminSignIn = adminPage.getByRole('button', { name: 'Sign In' });
      await expect(adminSignIn).toBeEnabled({ timeout: 20_000 });
      await adminPage.getByLabel('Email or Login ID').fill(adminEmail);
      await adminPage.getByLabel('Password').fill(passwordPlain);
      await adminSignIn.click();
      await adminPage.waitForURL('**/admin', { timeout: 20_000 });

      await expect(adminPage.getByText('Salon Setup Checklist')).toBeVisible({ timeout: 15_000 });

      // Create service via UI (wait for initial data load/hydration first)
      await adminPage.goto('/admin/services');
      await expect(adminPage.getByText('No services added yet')).toBeVisible({ timeout: 15_000 });
      await adminPage.getByRole('button', { name: 'Add Service' }).click();
      await adminPage.getByLabel('Service Name').fill('Classic Haircut');
      await adminPage.getByLabel('Customer Price (₹)').fill('200');
      await adminPage.getByRole('button', { name: 'Create Service' }).click();
      await expect(adminPage.getByText('Classic Haircut')).toBeVisible({ timeout: 10_000 });

      // Create staff member via UI & capture invite link
      await adminPage.goto('/admin/employees');
      await expect(adminPage.getByText('No staff members yet')).toBeVisible({ timeout: 15_000 });
      await adminPage.getByRole('button', { name: 'Add Staff' }).click();
      await adminPage.getByLabel('Display Name').fill('E2E Stylist');
      await adminPage.getByLabel('Login ID (Email or Phone Handle)').fill(staffEmail);
      await adminPage.getByRole('button', { name: /Create & Generate Invite Link/i }).click();
      await expect(adminPage.getByText(/Invite link for E2E Stylist/i)).toBeVisible({
        timeout: 10_000,
      });
      const inviteUrlText = await adminPage.locator('p.break-all').innerText();
      const inviteToken = new URL(inviteUrlText.trim()).searchParams.get('token')!;

      // Accept staff invite via API so staff can log in cleanly
      const acceptRes = await adminPage.request.post('/api/v1/auth/invitations/accept', {
        data: { token: inviteToken, newPassword: passwordPlain },
      });
      expect(acceptRes.ok()).toBe(true);

      // Assign fixed ₹80 rate via Rates UI
      await adminPage.goto('/admin/rates');
      await expect(adminPage.getByText('Classic Haircut')).toBeVisible({ timeout: 15_000 });
      await adminPage.getByPlaceholder('e.g. 80').first().fill('80');
      await adminPage.getByRole('button', { name: 'Save Pay Rates' }).click();
      await expect(adminPage.getByText(/Staff pay rates saved/i)).toBeVisible({ timeout: 10_000 });

      // Configure traffic & open salon via Traffic UI
      await adminPage.goto('/admin/traffic');
      await expect(adminPage.getByText('Store Status')).toBeVisible({ timeout: 15_000 });
      await expect(adminPage.getByAltText(/QR code for/)).toBeVisible({ timeout: 10_000 });

      const adminOverflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(adminOverflow).toBe(false);

      await adminPage.getByRole('button', { name: /CLOSED — Tap to Open/i }).click();
      await expect(adminPage.getByText('Open for Walk-Ins')).toBeVisible({ timeout: 10_000 });

      // 3. Customer opens /b/:slug with zero login
      await page.goto(`/b/${slug}`);
      await expect(page.getByRole('heading', { name: new RegExp(businessName) })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText('Quiet right now')).toBeVisible();
      await expect(page.getByRole('img', { name: /Crowd gauge/ })).toBeVisible();

      const pubOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(pubOverflow).toBe(false);

      // 4. Admin updates crowd to BUSY -> customer page updates live via WebSocket without reload
      await adminPage.getByRole('button', { name: /Busy/i }).first().click();
      await adminPage.getByRole('button', { name: /Save & Publish Live Status/i }).click();

      await expect(page.getByText(/Busy — most chairs are occupied/i)).toBeVisible({
        timeout: 12_000,
      });

      // 5. Staff logs in, logs Classic Haircut in 2 taps, and sees ₹80 earned
      const staffContext = await browser.newContext({
        viewport: page.viewportSize() ?? { width: 360, height: 800 },
      });
      const staffPage = await staffContext.newPage();

      try {
        await staffPage.goto('/login');
        const staffSignIn = staffPage.getByRole('button', { name: 'Sign In' });
        await expect(staffSignIn).toBeEnabled({ timeout: 20_000 });
        await staffPage.getByLabel('Email or Login ID').fill(staffEmail);
        await staffPage.getByLabel('Password').fill(passwordPlain);
        await staffSignIn.click();
        await staffPage.waitForURL('**/staff', { timeout: 20_000 });

        await expect(staffPage.getByText('Classic Haircut')).toBeVisible({ timeout: 15_000 });
        await staffPage.getByRole('button', { name: /Classic Haircut/i }).click();
        await staffPage.getByRole('button', { name: 'Save Service' }).click();

        await expect(staffPage.getByText(/Saved 1× Classic Haircut/i)).toBeVisible({
          timeout: 10_000,
        });
        await expect(staffPage.getByText('₹80').first()).toBeVisible();

        const staffOverflow = await staffPage.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(staffOverflow).toBe(false);
      } finally {
        await staffContext.close();
      }

      // 6. Admin refreshes dashboard and verifies ₹200 value / ₹80 staff earnings due
      await adminPage.goto('/admin');
      await expect(adminPage.getByText('₹200').first()).toBeVisible({ timeout: 15_000 });
      await expect(adminPage.getByText('₹80').first()).toBeVisible();
    } finally {
      await adminContext.close();
    }
  });
});
