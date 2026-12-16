import type { Page, Locator, Route } from '@playwright/test';
import { it, expect, database, actionResponse } from './fixtures.ts';

async function contact(page: Page) {
  await page.goto('/');
  const dialog = page.getByRole('form', { name: 'Contact Elspeth' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function fillContact(dialog: Locator) {
  await dialog.locator('input[name="name"]').fill('E2E visitor');
  await dialog.locator('input[name="email"]').fill('visitor@example.invalid');
  await dialog
    .locator('textarea')
    .fill('An isolated integration test message.');
}

it('validates required contact fields without sending a request', async ({
  page,
}) => {
  const dialog = await contact(page);
  await dialog.getByRole('button', { name: 'Send message' }).click();
  await Promise.all(
    ['Name', 'Email', 'Message'].map((field) =>
      expect(
        dialog.getByText(`${field} is required`, { exact: true }),
      ).toBeVisible(),
    ),
  );
  expect(database().contacts).toEqual([]);
});

it('persists anonymous contact through Django and clears after success', async ({
  page,
}) => {
  const dialog = await contact(page);
  await fillContact(dialog);
  const sent = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === '/api/v2/contact/' &&
      request.method() === 'POST',
  );
  const result = await actionResponse(page, 'POST', '/api/v2/contact/', () =>
    dialog.getByRole('button', { name: 'Send message' }).click(),
  );
  expect((await sent).headers()).not.toHaveProperty('authorization');
  expect(result).toEqual({ message: 'Success' });
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: "Submitted form. I'll be in touch soon!" }),
  ).toBeVisible();
  await expect(dialog.locator('input[name="name"]')).toHaveValue('');
  await expect(dialog.locator('input[name="email"]')).toHaveValue('');
  await expect(dialog.locator('textarea')).toHaveValue('');
  expect(database().contacts).toEqual([
    {
      name: 'E2E visitor',
      email: 'visitor@example.invalid',
      message: 'An isolated integration test message.',
      sent: true,
    },
  ]);
});

it('keeps typing in each contact field after required-field validation', async ({
  page,
}) => {
  const form = await contact(page);
  const name = form.getByLabel(/^Name/);
  const email = form.getByLabel(/^Email/);
  const message = form.getByLabel(/^Message/);
  const submit = form.getByRole('button', { name: 'Send message' });
  await submit.click();
  await expect(name).toBeFocused();
  await name.pressSequentially('Alex Visitor');
  await expect(name).toHaveValue('Alex Visitor');
  await expect(name).toBeFocused();
  await expect(message).toHaveValue('');
  await submit.click();
  await expect(email).toBeFocused();
  await email.pressSequentially('alex@example.invalid');
  await expect(email).toHaveValue('alex@example.invalid');
  await expect(email).toBeFocused();
  await message.click();
  await message.pressSequentially('A complete message.');
  await expect(message).toHaveValue('A complete message.');
  await expect(message).toBeFocused();
  expect(database().contacts).toEqual([]);
});

it('disables contact submission while its real request is pending', async ({
  page,
}) => {
  const dialog = await contact(page);
  await fillContact(dialog);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v2/contact/', async (route) => {
    await pending;
    await route.continue();
  });
  const response = page.waitForResponse(
    (pendingResponse) =>
      new URL(pendingResponse.url()).pathname === '/api/v2/contact/',
  );
  const submit = dialog.getByRole('button', { name: 'Send message' });
  try {
    await submit.click();
    await expect(
      dialog.getByRole('button', { name: 'Sending…' }),
    ).toBeDisabled();
  } finally {
    release();
  }
  expect((await response).status()).toBe(200);
  await expect(submit).toBeEnabled();
  expect(database().contacts).toHaveLength(1);
});

it('retains the draft and returns Django validation for invalid email', async ({
  page,
}) => {
  const dialog = await contact(page);
  await fillContact(dialog);
  await dialog.locator('input[name="email"]').fill('invalid');
  await actionResponse(
    page,
    'POST',
    '/api/v2/contact/',
    () => dialog.getByRole('button', { name: 'Send message' }).click(),
    400,
  );
  await expect(dialog.getByText('Enter a valid email address.')).toBeVisible();
  await expect(dialog.locator('input[name="name"]')).toHaveValue('E2E visitor');
  expect(database().contacts).toEqual([]);
});

it.each(['server', 'network'] as const)((failure) =>
  it(`preserves the contact draft and allows retry after ${failure} failure`, async ({
    page,
  }) => {
    const dialog = await contact(page);
    await page.route(
      '**/api/v2/contact/',
      (route: Route) =>
        failure === 'server'
          ? route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: '{}',
            })
          : route.abort('failed'),
      { times: 1 },
    );
    await fillContact(dialog);
    await dialog.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('alert')).toContainText('Delivery unconfirmed');
    await expect(dialog.locator('textarea')).toHaveValue(
      'An isolated integration test message.',
    );
    expect(database().contacts).toEqual([]);
    await actionResponse(page, 'POST', '/api/v2/contact/', () =>
      dialog.getByRole('button', { name: 'Send message' }).click(),
    );
    expect(database().contacts).toHaveLength(1);
  }),
);

it('checks a lost confirmation without delivering or charging twice', async ({
  page,
}) => {
  const form = await contact(page);
  await fillContact(form);
  const send = form.getByRole('button', { name: 'Send message' });
  const keys: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v2/contact/')
      keys.push(request.headers()['idempotency-key']!);
  });
  await page.route(
    '**/api/v2/contact/',
    async (route) => {
      const delivered = await route.fetch();
      expect(delivered.status()).toBe(200);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await send.click();
  await expect(page.getByRole('alert')).toContainText('Delivery unconfirmed');
  expect(database().contacts).toHaveLength(1);
  await actionResponse(page, 'POST', '/api/v2/contact/', () => send.click());
  await expect(form.locator('textarea')).toHaveValue('');
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0], keys[0]]);
  expect(database().contacts).toHaveLength(1);
});

it('returns focus to the invalid field on a repeated server rejection', async ({
  page,
}) => {
  const form = await contact(page);
  await fillContact(form);
  const email = form.locator('input[name="email"]');
  await email.fill('invalid');
  const reject = () =>
    actionResponse(
      page,
      'POST',
      '/api/v2/contact/',
      () => form.getByRole('button', { name: 'Send message' }).click(),
      400,
    );
  await reject();
  await expect(email).toBeFocused();
  await reject();
  await expect(email).toBeFocused();
});
