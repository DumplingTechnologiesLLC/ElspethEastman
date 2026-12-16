import { it, expect, login, aggregate, actionResponse } from './fixtures.ts';

it('keeps the current draft through a failed session check and requires an explicit publish after recovery', async ({
  page,
}) => {
  await login(page, false, '/cms/music');
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route(
    '**/api/v2/session/',
    async (route) => {
      await gate;
      await route.fulfill({
        status: 503,
        json: { detail: 'Temporarily unavailable' },
      });
    },
    { times: 1 },
  );
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Voiceover' })
    .click();
  await expect(page).toHaveURL('/cms/voiceover');
  await page
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  const title = dialog.getByLabel(/^Navigation title/);
  const publish = dialog.getByRole('button', { name: 'Publish changes' });
  await title.fill('Unsaved draft');
  release();
  const retry = dialog.getByRole('button', { name: 'Retry session check' });
  await expect(retry).toBeVisible();
  await expect(publish).toBeDisabled();
  await expect(title).toHaveValue('Unsaved draft');
  await title.fill('Edited offline');
  await retry.click();
  await expect(publish).toBeEnabled();
  await expect(title).toHaveValue('Edited offline');
  const original = await aggregate(page, 'voiceover');
  expect(original.page.title).toBe('Voiceover');
  await actionResponse(
    page,
    'PATCH',
    '/api/v2/pages/' + original.page.id + '/',
    () => publish.click(),
  );
  await expect(dialog).toHaveCount(0);
  expect((await aggregate(page, 'voiceover')).page.title).toBe(
    'Edited offline',
  );
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem('portfolio.editor.text.v1'),
    ),
  ).toBeNull();
});

it('offers unpublished text after a refresh without replacing the current server value', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  const settings = page.getByRole('button', {
    name: 'Page settings',
    exact: true,
  });
  await settings.click();
  const title = page.getByRole('dialog').getByLabel(/^Navigation title/);
  await title.fill('Text I may need');
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page.getByText('Recover draft text from this tab').click();
  const copy = page.getByRole('textbox', { name: 'Recovered draft text' });
  await expect(copy).toHaveValue(/Text I may need/);
  await settings.click();
  await expect(title).toHaveValue('Voiceover');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await expect(copy).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem('portfolio.editor.text.v1'),
    ),
  ).toBeNull();
});

it('reads a new baseline if editing begins during an outstanding public read', async ({
  page,
  context,
}) => {
  await login(page, false, '/cms/music');
  const other = await context.newPage();
  await login(other, false, '/cms/voiceover');
  let release!: () => void;
  let ready!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const fetched = new Promise<void>((r) => {
    ready = r;
  });
  await page.route(
    '**/api/v2/pages/*/',
    async (route) => {
      const response = await route.fetch();
      ready();
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.goto('/voiceover');
  await fetched;
  await other
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  await other
    .getByRole('dialog')
    .getByLabel(/^Navigation title/)
    .fill('Fresh roles');
  await other.getByRole('button', { name: 'Publish changes' }).click();
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link', { name: 'Edit page', exact: true }).click();
  await expect(page).toHaveURL('/cms/voiceover');
  await page
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  release();
  await expect(
    page.getByRole('dialog').getByLabel(/^Navigation title/),
  ).toHaveValue('Fresh roles');
  await other.close();
});

it('retains keyboard focus on the moved role including at the end of the list', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  const down = page
    .getByRole('button', { name: 'Move Cadence down', exact: true })
    .last();
  const move = () =>
    actionResponse(page, 'PATCH', '/api/v2/collections/reorder/', () =>
      down.press('Enter'),
    );
  await move();
  await expect(down).toBeFocused();
  await move();
  await expect(down).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Move Cadence up', exact: true }).last(),
  ).toBeFocused();
});

it.each([
  ['streaming', 'Collab with @TheNormiesTV'],
  ['voiceover', 'Tristana'],
  ['press', 'The Patrick Scott Patterson Project'],
] as const)(([kind, title]) =>
  it(`keeps keyboard focus on the correct ${kind} row when a feature changes`, async ({
    page,
  }) => {
    await login(page, false, '/cms/' + kind);
    const copies = page.getByRole('group', {
      name: title + ' editor controls',
      exact: true,
    });
    const promote = copies
      .last()
      .getByRole('button', { name: 'Feature', exact: true });
    const demote = copies
      .last()
      .getByRole('button', { name: 'Remove feature', exact: true });
    const toggle = (button: typeof promote) =>
      actionResponse(page, 'PATCH', '/api/v2/content/features/', () =>
        button.press('Enter'),
      );
    if (kind === 'voiceover') {
      await toggle(promote);
      await expect(demote).toBeFocused();
    }
    await expect(copies).toHaveCount(2);
    await toggle(
      copies
        .first()
        .getByRole('button', { name: 'Remove feature', exact: true }),
    );
    await expect(copies).toHaveCount(1);
    await expect(promote).toBeFocused();
    await toggle(promote);
    await expect(copies).toHaveCount(2);
    await expect(demote).toBeFocused();

    if (kind !== 'streaming') {
      const open = page.getByRole('button', {
        name: 'Open ' + title,
        exact: true,
      });
      const close = page.getByRole('button', { name: 'Close detail' });
      await open.first().press('Enter');
      await close.press('Enter');
      await expect(open.first()).toBeFocused();
      await open.first().press('Enter');
      await expect(close).toBeVisible();
      await toggle(demote);
      await expect(promote).toBeFocused();
      await close.press('Enter');
      await expect(open).toHaveCount(1);
      await expect(open).toBeFocused();
    }
  }),
);

it('drops a role after the final card and before the first card', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1950 });
  await login(page, false, '/cms/voiceover');
  const row = (name: string) =>
    page
      .getByRole('group', { name: name + ' editor controls', exact: true })
      .last()
      .locator('..');
  const source = row('Cadence').getByTitle('Drag to reorder');
  const drop = async (name: string, fraction: number) => {
    const target = row(name);
    const box = (await target.boundingBox())!;
    await actionResponse(page, 'PATCH', '/api/v2/collections/reorder/', () =>
      source.dragTo(target, {
        steps: 15,
        targetPosition: { x: box.width * 0.5, y: box.height * fraction },
      }),
    );
  };
  const savedOrder = async () => {
    const content = await aggregate(page, 'voiceover');
    if (!('roles' in content)) throw new Error('Expected voiceover roles');
    return content.roles.map((role) => role.title);
  };
  await drop('Major Enatsu', 0.88);
  expect((await savedOrder()).at(-1)).toBe('Cadence');
  await drop('Tristana', 0.25);
  expect((await savedOrder())[0]).toBe('Cadence');
});

it('keeps each toolbar outside the content and prevents badge or label taps from publishing', async ({
  page,
}) => {
  it.setTimeout(75_000);
  await login(page, false, '/cms/voiceover');
  const toolbar = (name: string) =>
    page
      .getByRole('group', { name: name + ' editor controls', exact: true })
      .last();
  await actionResponse(page, 'PATCH', '/api/v2/content/features/', () =>
    toolbar('Tristana')
      .getByRole('button', { name: 'Feature', exact: true })
      .click(),
  );
  await expect(page.getByRole('button', { name: 'Open Tristana' })).toHaveCount(
    2,
  );
  const writes: string[] = [];
  page.on('request', (request) => {
    if (['PATCH', 'DELETE', 'PUT'].includes(request.method()))
      writes.push(new URL(request.url()).pathname);
  });
  /* oxlint-disable no-await-in-loop -- Each measurement needs the preceding navigation and resize to finish. */
  for (const [kind, title, label] of [
    ['voiceover', 'Tristana', 'Featured'],
    ['press', 'The Patrick Scott Patterson Project', 'Featured'],
    ['streaming', 'Collab with @TheNormiesTV', 'Creator collaboration'],
    ['bio', 'Games & animation', 'Voice acting'],
    ['music', 'current practice', null],
    ['home', null, null],
  ] as const) {
    await page.goto(kind === 'home' ? '/cms' : '/cms/' + kind);
    const groups = page.getByRole('group', { name: / editor controls$/ });
    await expect(groups.first()).toBeVisible();
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 960 });
      const collisions = await groups.evaluateAll((items) =>
        items.flatMap((group) => {
          const rect = group.getBoundingClientRect();
          if (!rect.width) return [];
          const siblings = Array.from(group.parentElement!.children).filter(
            (child) => child !== group,
          );
          const overlaps = siblings.some((child) => {
            const other = child.getBoundingClientRect();
            return (
              other.right > rect.left &&
              other.left < rect.right &&
              other.bottom > rect.top &&
              other.top < rect.bottom
            );
          });
          return overlaps || group.scrollWidth > group.clientWidth + 1
            ? [group.getAttribute('aria-label')]
            : [];
        }),
      );
      expect(collisions, kind + ' at ' + width).toEqual([]);
    }
    if (title !== null && label !== null) {
      await page.setViewportSize({ width: 768, height: 960 });
      if (kind !== 'bio') {
        const copies = page.getByRole('group', {
          name: title + ' editor controls',
          exact: true,
        });
        await expect(copies).toHaveCount(2);
        await expect(copies.first().getByTitle('Drag to reorder')).toHaveCount(
          0,
        );
        await expect(
          copies.first().getByRole('button', { name: /^Move / }),
        ).toHaveCount(0);
        await expect(copies.last().getByTitle('Drag to reorder')).toBeVisible();
        await expect(
          copies.last().getByRole('button', { name: /^Move / }),
        ).toHaveCount(2);
      }
      const target = toolbar(title)
        .locator('..')
        .getByText(label, { exact: true });
      await target.evaluate((node) => node.scrollIntoView({ block: 'center' }));
      // Use a real coordinate click. Locator clicks can retry around an obstruction.
      const rect = (await target.boundingBox())!;
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (kind === 'voiceover' || kind === 'press') {
        const close = page.getByRole('button', { name: 'Close detail' });
        await expect(close).toBeVisible();
        await expect(
          toolbar(title).getByRole('button', { name: 'Edit ' + title }),
        ).toBeEnabled();
        await expect(toolbar(title).getByTitle('Drag to reorder')).toHaveCount(
          0,
        );
        await expect(
          toolbar(title).getByRole('button', { name: /^Move / }),
        ).toHaveCount(0);
        await close.click();
        const opener = page
          .getByRole('button', { name: 'Open ' + title, exact: true })
          .last();
        await expect(opener).toBeFocused();
        await page.goBack();
        await close.click();
        await expect(opener).toBeFocused();
      }
      expect(writes, kind).toEqual([]);
    }
  }
  /* oxlint-enable no-await-in-loop */
  expect(writes).toEqual([]);
});
