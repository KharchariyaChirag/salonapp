import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const SHOP_BASE = 'http://localhost:3002';

test.describe('Shop Subdomain Storefront E2E (Nearby Discovery, Live Traffic & Pay-at-Shop Pickup)', () => {
  test('discovers nearby salon product, reserves Cash-at-Shop pickup, tracks order, and pushes live status', async ({
    browser,
    page,
  }) => {
    const runId = randomUUID().slice(0, 8);
    const slug = `shop-e2e-${runId}`;
    const businessName = `ShopStudio-${runId}`;
    const adminEmail = `shop-e2e-${runId}@test.local`;
    const passwordPlain = 'ShopE2ePass!2026';

    execFileSync(
      process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      [
        '--filter',
        '@salonlive/api',
        'provision',
        '--business',
        businessName,
        '--location',
        'CG Road',
        '--slug',
        slug,
        '--owner-email',
        adminEmail,
        '--owner-name',
        'Shop Owner',
        '--password',
        passwordPlain,
      ],
      { stdio: 'pipe', shell: process.platform === 'win32' },
    );

    const adminContext = await browser.newContext({
      viewport: page.viewportSize() ?? { width: 1280, height: 800 },
    });
    const adminPage = await adminContext.newPage();

    try {
      // 1. Admin logs in, sets area/pincode, opens live traffic, and creates a product
      await adminPage.goto('/login');
      const signInBtn = adminPage.getByRole('button', { name: 'Sign In' });
      await expect(signInBtn).toBeEnabled({ timeout: 20_000 });
      await adminPage.getByLabel('Email or Login ID').fill(adminEmail);
      await adminPage.getByLabel('Password').fill(passwordPlain);
      await signInBtn.click();
      await adminPage.waitForURL('**/admin', { timeout: 20_000 });

      await adminPage.goto('/admin/settings');
      await expect(adminPage.getByLabel('City')).toBeVisible({ timeout: 15_000 });
      await adminPage.getByLabel('City').fill('Ahmedabad');
      await adminPage.getByLabel('Area / Locality').fill(`Navrang-${runId}`);
      await adminPage.getByLabel('Pincode').fill('380009');
      await adminPage.getByLabel('Shop Address & Landmark').fill('Shop 12, Emerald Hub');
      await adminPage.getByRole('button', { name: 'Save Settings' }).click();
      await expect(adminPage.getByText(/Salon settings and shop area saved/i)).toBeVisible({
        timeout: 10_000,
      });

      await adminPage.goto('/admin/traffic');
      await expect(adminPage.getByText('Store Status')).toBeVisible({ timeout: 15_000 });
      await adminPage.getByRole('button', { name: /CLOSED — Tap to Open/i }).click();
      await expect(adminPage.getByText('Open for Walk-Ins')).toBeVisible({ timeout: 10_000 });

      await adminPage.goto('/admin/products');
      await expect(adminPage.getByText('No salon products yet')).toBeVisible({ timeout: 15_000 });
      await adminPage.getByRole('button', { name: 'Add Product' }).click();
      await adminPage.getByLabel('Product Name').fill(`Shine Serum ${runId}`);
      await adminPage.getByLabel('Price (₹)').fill('520');
      await adminPage.getByLabel('Available Stock on Shelf').fill('3');
      await adminPage.locator('form button[type="submit"]').click();
      await expect(adminPage.getByRole('heading', { name: `Shine Serum ${runId}` })).toBeVisible({
        timeout: 10_000,
      });

      // 2. Customer opens shop storefront home on :3002 (no login)
      await page.goto(`${SHOP_BASE}/`);
      await expect(page.getByText(/Find Salon Hair & Grooming Products Nearby/i)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByRole('button', { name: 'Reserve (Pay at Shop)' }).first()).toBeEnabled({
        timeout: 15_000,
      });

      await page.getByPlaceholder(/Search serum/i).fill(runId);
      await page.getByRole('button', { name: 'Search' }).click();
      await expect(page.getByRole('heading', { name: `Shine Serum ${runId}` })).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByText('Open • Quiet').first()).toBeVisible();

      const homeOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(homeOverflow).toBe(false);

      // Verify switching to Live Track Salons tab on home page
      await page.getByRole('tab', { name: /Live Track Salons/i }).click();
      await expect(page.getByText('Live Salon Wait & Shelves')).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText(new RegExp(businessName)).first()).toBeVisible();

      // 3. Navigate to dedicated salon shop page (/s/:slug) & inspect Live Track tab + Products reservation
      await page.goto(`${SHOP_BASE}/s/${slug}`);
      await expect(page.getByRole('heading', { name: new RegExp(businessName) })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText(`Navrang-${runId} • Ahmedabad • 380009`).first()).toBeVisible();
      await expect(page.getByText('Live updates active')).toBeVisible({ timeout: 15_000 });

      // Check Live Track tab gauge on /s/:slug
      const liveTab = page.getByRole('tab', { name: /Live Track/i });
      await expect(liveTab).toBeEnabled({ timeout: 10_000 });
      await liveTab.click();
      await expect(page.getByRole('img', { name: /Crowd gauge/ })).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText(/Quiet right now/i)).toBeVisible();

      // Switch back to Products tab and reserve 1 unit (Pay Cash at Shop)
      await page.getByRole('tab', { name: /Products/i }).click();

      const salonShopOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(salonShopOverflow).toBe(false);

      const reserveBtn = page.getByRole('button', { name: 'Reserve (Pay at Shop)' }).first();
      await expect(reserveBtn).toBeEnabled({ timeout: 15_000 });
      await reserveBtn.click();
      await page.getByLabel('Your Name').fill('Kavya Shah');
      await page.getByLabel('Mobile Number').fill('9876543210');
      await page.getByRole('button', { name: 'Today Evening' }).click();
      await page.getByRole('button', { name: /Confirm Pickup Hold/i }).click();

      await expect(page.getByText('Held for Shop Pickup!')).toBeVisible({ timeout: 10_000 });
      const pickupCode = (await page.locator('p.tracking-widest').innerText()).trim();
      expect(pickupCode).toMatch(/^RM-[23456789A-Z]{5}$/);

      // 4. Customer opens Track Order page directly from confirmation ticket
      await page.getByRole('link', { name: 'Track Order' }).last().click();
      await page.waitForURL('**/orders**', { timeout: 10_000 });
      await expect(page.getByText('Reserved & Kept Aside at Salon')).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByText(pickupCode)).toBeVisible();

      const ordersPageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(ordersPageOverflow).toBe(false);
    } finally {
      await adminContext.close();
    }
  });
});
