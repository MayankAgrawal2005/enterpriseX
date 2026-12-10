import { test, expect } from '@playwright/test';

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || '12345678';

const ROLE_ACCOUNTS = [
  { email: 'admin@enterprisex.com', roleLabel: 'ERP Administrator', expectedNav: 'Staff Management' },
  { email: 'procurement@enterprisex.com', roleLabel: 'Procurement Officer', expectedNav: 'Purchase Requisitions' },
  { email: 'warehouse@enterprisex.com', roleLabel: 'Warehouse Operator', expectedNav: 'Stock Overview' },
  { email: 'sales@enterprisex.com', roleLabel: 'Sales User', expectedNav: 'Product Catalog' },
  { email: 'finance@enterprisex.com', roleLabel: 'Finance Officer', expectedNav: 'Chart of Accounts' },
  { email: 'manager@enterprisex.com', roleLabel: 'Department Manager', expectedNav: 'Pending Approvals' },
];

test('public landing page renders EnterpriseX branding and Sign In', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Connect Your Business. Simplify Every Operation.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Sign In/i }).first()).toBeVisible();
});

for (const acc of ROLE_ACCOUNTS) {
  test(`role login and dashboard verification: ${acc.roleLabel}`, async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(acc.email);
    await page.locator('#password').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/dashboard');
    await expect(page.getByText(acc.roleLabel).first()).toBeVisible();
    await expect(page.getByRole('link', { name: acc.expectedNav }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page.waitForURL('**/login');
  });
}

test('admin navigates core ERP modules and finance reports render balanced', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email Address').fill('admin@enterprisex.com');
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.waitForURL('**/dashboard');

  const routes = [
    ['/admin/staff', 'Staff Management'],
    ['/inventory/products', 'Office Chair'],
    ['/inventory/stock', 'Main Warehouse'],
    ['/finance/accounts', 'Opening Equity'],
    ['/reports/finance', 'Trial Balance'],
    ['/assistant', 'Procurement Replenishment Agent'],
  ] as const;

  for (const [route, expectedText] of routes) {
    await page.goto(route);
    await expect(page.getByText(expectedText).first()).toBeVisible({ timeout: 15000 });
  }
});
