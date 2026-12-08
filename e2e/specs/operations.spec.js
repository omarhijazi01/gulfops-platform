import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const password = process.env.E2E_SEED_PASSWORD;
const nav = (page, name) => page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('button', { name, exact: true });
async function signIn(page, role) {
  await page.goto('/');
  await page.getByLabel('Work email').fill(role + '@gulfops.example');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
}
async function openTicket(page, title) {
  await nav(page, 'Tickets').click();
  await page.getByLabel('Search', { exact: true }).fill(title);
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
}

test('invalid credentials, session restoration and sign-out', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Work email').fill('employee@gulfops.example');
  await page.getByLabel('Password', { exact: true }).fill('not-the-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My support requests' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My support requests' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('employee and agent complete a real incident workflow in separate sessions', async ({ browser }) => {
  const employeeContext = await browser.newContext({ baseURL: 'http://127.0.0.1:8091' });
  const agentContext = await browser.newContext({ baseURL: 'http://127.0.0.1:8091' });
  try {
    const employee = await employeeContext.newPage();
    const agent = await agentContext.newPage();
    const title = 'E2E incident ' + randomUUID();
    await signIn(employee, 'employee');
    await employee.getByRole('button', { name: 'New incident' }).click();
    const modal = employee.getByRole('dialog');
    await modal.getByLabel('Short summary').fill(title);
    await modal.getByLabel('What happened?').fill('Synthetic browser test for a support incident.');
    await modal.getByLabel('Category').selectOption('Software');
    await modal.getByLabel('Priority').selectOption('P3');
    await modal.getByRole('button', { name: 'Submit incident' }).click();
    await expect(employee.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(employee.getByRole('button', { name: 'Assign owner' })).toHaveCount(0);
    await signIn(agent, 'agent');
    await openTicket(agent, title);
    await agent.getByLabel('Support owner').selectOption({ label: 'Rami' });
    await agent.getByRole('button', { name: 'Assign owner' }).click();
    await expect(agent.getByRole('button', { name: 'Start investigation' })).toBeVisible();
    await agent.getByRole('button', { name: 'Start investigation' }).click();
    await expect(agent.getByRole('button', { name: 'Resolve incident' })).toBeVisible();
    await agent.getByLabel('Message', { exact: true }).fill('Internal E2E note ' + title);
    await agent.getByLabel('Internal support note').check();
    await agent.getByRole('button', { name: 'Post comment' }).click();
    await expect(agent.getByText('Internal E2E note ' + title, { exact: true })).toBeVisible();
    await openTicket(employee, title);
    await expect(employee.getByText('Internal E2E note ' + title, { exact: true })).toHaveCount(0);
    await agent.getByLabel('Root cause', { exact: true }).fill('Synthetic configuration issue');
    await agent.getByLabel('Resolution', { exact: true }).fill('Configuration corrected in the isolated test environment.');
    await agent.getByRole('button', { name: 'Resolve incident' }).click();
    await expect(agent.getByRole('button', { name: 'Close incident' })).toBeVisible();
    await agent.getByRole('button', { name: 'Close incident' }).click();
    await expect(agent.getByRole('button', { name: 'Close incident' })).toHaveCount(0);
    await openTicket(employee, title);
    await expect(employee.getByText('Closed', { exact: true })).toBeVisible();
  } finally {
    await employeeContext.close();
    await agentContext.close();
  }
});

test('employee workspace hides privileged areas and rejects privileged API requests', async ({ page }) => {
  await signIn(page, 'employee');
  for (const label of ['People', 'Reports', 'SLA settings', 'Audit & backup', 'Monitoring']) {
    await expect(nav(page, label)).toHaveCount(0);
  }
  for (const endpoint of ['/api/reports', '/api/audit']) {
    const response = await page.request.get(endpoint);
    expect(response.status()).toBe(403);
  }
  await nav(page, 'Assets').click();
  await expect(page.getByRole('heading', { name: 'My equipment' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register device' })).toHaveCount(0);
  await nav(page, 'Knowledge').click();
  await expect(page.getByRole('heading', { name: 'Knowledge base' })).toBeVisible();
});

test('admin navigation, report export and service settings', async ({ page }) => {
  await signIn(page, 'admin');
  await nav(page, 'People').click();
  await expect(page.getByRole('heading', { name: 'People and access' })).toBeVisible();
  await nav(page, 'SLA settings').click();
  await expect(page.getByRole('heading', { name: 'Support hours and SLA' })).toBeVisible();
  await nav(page, 'Audit & backup').click();
  await expect(page.getByRole('heading', { name: 'Audit and backup' })).toBeVisible();
  await nav(page, 'Monitoring').click();
  await expect(page.getByRole('heading', { name: 'System monitoring' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Background tasks' })).toBeVisible();
  await nav(page, 'Reports').click();
  await expect(page.getByRole('heading', { name: 'Performance reports' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Work by status' })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export CSV' }).click();
  expect((await downloaded).suggestedFilename()).toBe('gulfops-incidents.csv');
});

test('employee can navigate the workspace on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'employee');
  await expect(page.getByRole('heading', { name: 'My support requests' })).toBeVisible();
  await nav(page, 'Knowledge').click();
  await expect(page.getByRole('heading', { name: 'Knowledge base' })).toBeVisible();
});
