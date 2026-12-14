import { test, expect } from '@playwright/test';
import pg from 'pg';
import dotenv from 'dotenv';
import { mkdir } from 'node:fs/promises';
dotenv.config({ path: 'apps/api/.env', quiet: true });
const email = 'browser-qa-' + Date.now() + '@example.com';
test.afterAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query('DELETE FROM "Workspace" WHERE id IN (SELECT "workspaceId" FROM "Membership" m JOIN "User" u ON u.id = m."userId" WHERE u.email = $1)', [email]);
    await pool.query('DELETE FROM "User" WHERE email = $1', [email]);
  } finally { await pool.end(); }
});
test('account to workspace to project to issue, comments, filters and mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await mkdir('artifacts/qa', { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  await page.screenshot({ path: 'artifacts/qa/sign-in.png', fullPage: true });
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await page.getByLabel('Your name').fill('Browser QA');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password-123');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'A fresh space for great work.' })).toBeVisible();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('QA Studio');
  await dialog.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Start with a project.' })).toBeVisible();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Customer platform');
  await dialog.getByLabel('Project key').fill('WEB');
  await dialog.getByLabel('Description').fill('Thoughtful details. A better experience for every customer.');
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (const [title, status, priority] of [
    ['Design the account onboarding', 'TODO', 'HIGH'],
    ['Build workspace permissions', 'IN_PROGRESS', 'URGENT'],
    ['Set up the project foundation', 'DONE', 'MEDIUM'],
  ]) {
    await page.getByRole('button', { name: 'New issue', exact: true }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Issue title').fill(title);
    await dialog.getByLabel('Description').fill('Give the team a clear next step and the context to move forward.');
    await dialog.getByLabel('Status').selectOption(status!);
    await dialog.getByLabel('Priority', { exact: true }).selectOption(priority!);
    await dialog.getByLabel('Assignee').selectOption({ label: 'Browser QA' });
    await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: title! })).toBeVisible();
  }
  await page.getByRole('button').filter({ has: page.getByRole('heading', { name: 'Design the account onboarding' }) }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Add a comment').fill('Ready for the first design review.');
  await dialog.getByRole('button', { name: 'Post comment' }).click();
  await expect(dialog.getByText('Ready for the first design review.', { exact: true })).toBeVisible();
  await dialog.getByLabel('Status').selectOption('IN_PROGRESS');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const inProgress = page.locator('.kanban-column').filter({ has: page.getByRole('heading', { name: 'In progress', exact: true }) });
  await expect(inProgress.getByRole('heading', { name: 'Design the account onboarding' })).toBeVisible();
  await page.getByLabel('Filter by priority').selectOption('HIGH');
  await expect(page.locator('.issue-card')).toHaveCount(1);
  await page.getByLabel('Filter by priority').selectOption('');
  await page.getByLabel('Search issues').fill('WEB-3');
  await expect(page.locator('.issue-card')).toHaveCount(1);
  await page.getByLabel('Search issues').fill('');
  await page.getByRole('button', { name: 'List view', exact: true }).click();
  await expect(page.locator('.issue-table tbody tr')).toHaveCount(3);
  await page.getByRole('button', { name: 'Board view', exact: true }).click();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page.locator('.progress-ring strong')).toHaveText('33%');
  await page.screenshot({ path: 'artifacts/qa/dashboard-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Your work, in focus.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/qa/dashboard-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Team members', exact: true }).click();
  await expect(page.getByRole('cell', { name: email, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  expect(errors).toEqual([]);
});
