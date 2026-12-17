/* oxlint-disable no-await-in-loop -- These interactions share one browser and depend on its preceding state. */
import { copyFile, unlink } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import {
  it,
  expect,
  login,
  aggregate,
  actionResponse,
  stablePage,
} from './fixtures.ts';
const cases = [
  {
    kind: 'voiceover',
    add: 'Add role',
    name: 'Character',
    endpoint: 'content/entries',
    image: true,
    fields: {
      Character: 'New role',
      Franchise: 'Test franchise',
      Summary: 'Test role summary',
    },
  },
  {
    kind: 'music',
    add: 'Add release',
    name: 'Title',
    endpoint: 'music/releases',
    image: true,
    fields: {
      Year: '2026',
      Format: 'Single',
      Title: 'New release',
      Description: 'Test release',
      'Action label': 'Listen',
      'Action URL': 'https://example.invalid/new-release',
    },
  },
  {
    kind: 'streaming',
    add: 'Add stream',
    name: 'Title',
    endpoint: 'content/entries',
    image: false,
    fields: {
      Title: 'New stream',
      Eyebrow: 'Game',
      Description: 'Test stream',
      'Action label': 'Watch',
      'Action URL': 'https://example.invalid/new-stream',
    },
  },
  {
    kind: 'streaming',
    add: 'Add clip',
    name: 'Title',
    endpoint: 'streaming/clips',
    image: false,
    fields: {
      Title: 'New clip',
      Eyebrow: 'Clip',
      Category: 'Highlights',
      'Action label': 'Play',
      'Action URL': 'https://example.invalid/new-clip',
    },
  },
  {
    kind: 'press',
    add: 'Add coverage',
    name: 'Title',
    endpoint: 'content/entries',
    image: true,
    fields: {
      Title: 'New coverage',
      Eyebrow: 'Interview',
      Description: 'Test coverage',
      'Action label': 'Read',
      'Action URL': 'https://example.invalid/new-coverage',
      'Row 1 value': 'Test outlet',
    },
  },
  {
    kind: 'press',
    add: 'Add appearance',
    name: 'Title',
    endpoint: 'press/appearances',
    image: false,
    fields: { Year: '2026', Title: 'New appearance', Format: 'Panel' },
  },
  {
    kind: 'bio',
    add: 'Add chapter',
    name: 'Heading',
    endpoint: 'bio/chapters',
    image: false,
    fields: {
      Eyebrow: 'New chapter',
      Heading: 'A new chapter',
      Body: 'Authored narrative',
    },
  },
  {
    kind: 'bio',
    add: 'Add current work',
    name: 'Title',
    endpoint: 'bio/current',
    image: false,
    fields: {
      Eyebrow: 'Activity',
      Title: 'New activity',
      Description: 'Current activity',
    },
  },
] as const;
async function fill(dialog: Locator, fields: Readonly<Record<string, string>>) {
  for (const [label, value] of Object.entries(fields))
    await dialog.getByLabel(new RegExp('^' + label + '(?: \\*)?$')).fill(value);
}
async function publish(
  page: Page,
  dialog: Locator,
  method: string,
  path: string,
  status = 200,
) {
  const result = await actionResponse<{ id: string }>(
    page,
    method,
    path,
    () => dialog.getByRole('button', { name: 'Publish changes' }).click(),
    status,
  );
  await expect(dialog).toHaveCount(0);
  return result;
}
async function remove(page: Page, title: string, path: string) {
  await page
    .getByRole('button', { name: 'Delete ' + title, exact: true })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('region', { name: 'Confirm deletion' }),
  ).toBeVisible();
  await actionResponse(
    page,
    'DELETE',
    path,
    () => dialog.getByRole('button', { name: 'Delete permanently' }).click(),
    204,
  );
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Edit ' + title, exact: true }),
  ).toHaveCount(0);
}
it.each(cases)((item) =>
  it(`creates, edits, reloads, and deletes ${item.add.toLowerCase()}`, async ({
    page,
  }) => {
    await login(page, false, '/cms/' + item.kind);
    await page.getByRole('button', { name: item.add, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await fill(dialog, item.fields);
    if (item.image) {
      await dialog
        .getByLabel('Choose image')
        .setInputFiles('portfolio/static/portfolio/v1/tristana.jpg');
      await expect(
        dialog.getByRole('img', { name: 'Current image preview' }),
      ).toBeVisible();
      await dialog.getByLabel('Image alt text').fill('Test artwork');
    }
    if (item.add === 'Add coverage')
      await dialog.getByLabel(/^Published at/).fill('2026-06-12T12:30:00');
    const created = await publish(
      page,
      dialog,
      'POST',
      '/api/v2/' + item.endpoint + '/',
      201,
    );
    const fields: Readonly<Record<string, string>> = item.fields;
    const title = fields[item.name]!;
    await expect(
      page.getByRole('button', { name: 'Edit ' + title, exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Edit ' + title, exact: true })
      .click();
    const updated = title + ' updated';
    await fill(page.getByRole('dialog'), { [item.name]: updated });
    const saved = await publish(
      page,
      page.getByRole('dialog'),
      'PATCH',
      '/api/v2/' + item.endpoint + '/' + created.id + '/',
    );
    expect(saved.id).toBe(created.id);
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Edit ' + updated, exact: true }),
    ).toBeVisible();
    await remove(
      page,
      updated,
      '/api/v2/' + item.endpoint + '/' + created.id + '/',
    );
  }),
);
async function renameVoiceoverInAnotherTab(page: Page, slug = 'characters') {
  const other = await page.context().newPage();
  try {
    await login(other, false, '/cms/voiceover');
    const { page: descriptor } = await aggregate(other, 'voiceover');
    await other
      .getByRole('button', { name: 'Page settings', exact: true })
      .click();
    const dialog = other.getByRole('dialog');
    await fill(dialog, { 'URL slug': slug });
    await publish(
      other,
      dialog,
      'PATCH',
      '/api/v2/pages/' + descriptor.id + '/',
    );
    await expect(other).toHaveURL('/cms/' + slug);
  } finally {
    await other.close();
  }
}

it('corrects cached navigation and public links when a fresh read discovers a rename', async ({
  page,
  request,
}) => {
  await login(page, false, '/cms/music');
  await renameVoiceoverInAnotherTab(page);
  const link = page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Voiceover', exact: true });
  await link.click();
  await expect(page).toHaveURL('/cms/characters');
  await expect(link).toHaveAttribute('href', '/cms/characters');
  const toggle = page.getByRole('link', {
    name: 'View public page',
    exact: true,
  });
  await expect(toggle).toHaveAttribute('href', '/characters');
  expect((await request.get('/characters')).status()).toBe(200);
  await page.goBack();
  await expect(page).toHaveURL('/cms/music');
});

it('allows anonymous visitors to open a published slug beginning with cms', async ({
  page,
}) => {
  await renameVoiceoverInAnotherTab(page, 'cms-credits');
  await page.goto('/cms-credits');
  await expect(
    page.getByRole('button', { name: 'Open Tristana' }),
  ).toBeVisible();
  await expect(page).toHaveURL('/cms-credits');
});

it('keeps the Press editor when it reuses a slug freed in another tab', async ({
  page,
}) => {
  await login(page, false, '/cms/press');
  const press = await aggregate(page, 'press');
  await renameVoiceoverInAnotherTab(page);
  await page
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, { 'URL slug': 'voiceover' });
  await publish(page, dialog, 'PATCH', '/api/v2/pages/' + press.page.id + '/');
  await expect(page).toHaveURL('/cms/voiceover');
  await expect(
    page.getByRole('button', {
      name: 'Edit Finding her voice again',
      exact: true,
    }),
  ).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(
    navigation.getByRole('link', { name: 'Press', exact: true }),
  ).toHaveAttribute('href', '/cms/voiceover');
  await expect(
    navigation.getByRole('link', { name: 'Voiceover', exact: true }),
  ).toHaveAttribute('href', '/cms/characters');
});

it('keeps a slug changed in another tab when saving only a navigation title', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  const voiceover = await aggregate(page, 'voiceover');
  await page
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, { 'Navigation title': 'Roles' });
  await renameVoiceoverInAnotherTab(page);
  await publish(
    page,
    dialog,
    'PATCH',
    '/api/v2/pages/' + voiceover.page.id + '/',
  );
  await expect(page).toHaveURL('/cms/characters');
  expect((await aggregate(page, 'voiceover')).page).toMatchObject({
    id: voiceover.page.id,
    title: 'Roles',
    slug: 'characters',
  });
});

it('edits page metadata without losing identity, selection, or query state', async ({
  page,
  request,
}) => {
  await login(page, false, '/cms/voiceover');
  const content = await aggregate(page, 'voiceover');
  const id = 'roles' in content ? content.roles[0]!.id : 0;
  await page.getByRole('button', { name: 'Open Tristana' }).click();
  await page.goto('/cms/voiceover?role=' + id + '#roles');
  await page
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, {
    'Navigation title': 'Characters',
    'URL slug': 'characters',
    'Action label': 'Reel',
    'Action URL': 'https://example.invalid/reel-updated',
  });
  await publish(
    page,
    dialog,
    'PATCH',
    '/api/v2/pages/' + content.page.id + '/',
  );
  await expect(page).toHaveURL('/cms/characters?role=' + id + '#roles');
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Characters' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Close detail' }),
  ).toBeVisible();
  expect((await request.get('/voiceover')).status()).toBe(404);
  expect((await request.get('/characters')).status()).toBe(200);
  await page
    .getByRole('link', { name: 'View public page', exact: true })
    .click();
  await expect(page).toHaveURL('/characters?role=' + id + '#roles');
});
it('reconciles promotion and complete ordering without refetching, then closes deleted selection', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  let reads = 0;
  page.on('request', (request) => {
    if (
      /^\/api\/v2\/pages\/[0-9a-f-]{36}\/$/i.test(
        new URL(request.url()).pathname,
      ) &&
      request.method() === 'GET'
    )
      reads++;
  });
  const content = await aggregate(page, 'voiceover');
  const roles = 'roles' in content ? content.roles : [];
  const target = roles.find((row) => row.title === 'Cadence')!;
  const group = page.getByRole('group', {
    name: 'Cadence editor controls',
    exact: true,
  });
  await actionResponse(page, 'PATCH', '/api/v2/content/features/', () =>
    group.getByRole('button', { name: 'Feature', exact: true }).click(),
  );
  await expect(page.getByRole('button', { name: 'Open Cadence' })).toHaveCount(
    2,
  );
  await actionResponse(page, 'PATCH', '/api/v2/collections/reorder/', () =>
    page
      .getByRole('group', { name: 'Cadence editor controls', exact: true })
      .last()
      .getByRole('button', { name: 'Move Cadence up' })
      .click(),
  );
  const saved = await aggregate(page, 'voiceover');
  expect('roles' in saved ? saved.roles[0]!.id : 0).toBe(target.id);
  expect(reads).toBe(0);
  await page.getByRole('button', { name: 'Open Cadence' }).first().click();
  await remove(page, 'Cadence', '/api/v2/content/entries/' + target.id + '/');
  await expect(page.getByRole('button', { name: 'Close detail' })).toHaveCount(
    0,
  );
  await expect(page).toHaveURL('/cms/voiceover');
  const final = await aggregate(page, 'voiceover');
  expect(
    'feature' in final && 'item_id' in final.feature
      ? final.feature.item_id
      : 0,
  ).toBeNull();
});
it('publishes responsive Music images and keeps long titles and credits readable', async ({
  page,
}) => {
  await login(page, false, '/cms/music');
  const music = await aggregate(page, 'music');
  if (!('releases' in music)) throw new Error('Expected music releases');
  const release = music.releases[0]!;
  const dialog = page.getByRole('dialog');
  const replaceImage = async (alt: string) => {
    await dialog
      .getByLabel('Choose image')
      .setInputFiles('portfolio/static/portfolio/v1/tristana.jpg');
    await dialog.getByLabel('Image alt text').fill(alt);
  };
  await page
    .getByRole('button', { name: 'Edit current practice', exact: true })
    .click();
  await fill(dialog, { Title: 'Composition', 'Row 1 value': 'Rachmaninoff' });
  await replaceImage('Practice image');
  await publish(page, dialog, 'PATCH', '/api/v2/music/features/');

  const artwork =
    'Crypt of the NecroDancer\nAmplified Original Soundtrack\n(Anniversary Edition)\nVolume I\nPiano\nStrings\nVocals\nBonus tracks\nLive';
  const credits = 'Piano by Elspeth\nVocals by Elspeth';
  await page
    .getByRole('button', { name: 'Edit ' + release.title, exact: true })
    .click();
  await fill(dialog, { 'Artwork title': artwork, Description: credits });
  await replaceImage('Album cover');
  await publish(
    page,
    dialog,
    'PATCH',
    '/api/v2/music/releases/' + release.id + '/',
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/music');
  await stablePage(page);
  for (const name of ['Practice image', 'Album cover']) {
    const image = page.getByRole('img', { name, exact: true });
    expect(
      await image.evaluate((img: HTMLImageElement) => img.currentSrc),
    ).toMatch(/\.webp$/);
  }
  const practice = page.getByRole('heading', {
    name: 'Composition',
    exact: true,
  });
  const cover = page.locator('#releases article figure p').first();
  const description = page.locator('#releases article h3 + p').first();
  expect(await cover.innerText()).toBe(artwork);
  expect(await description.innerText()).toBe(credits);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(practice).toBeVisible();
    expect(
      await practice.evaluate(
        (title) => title.scrollWidth <= title.clientWidth + 1,
      ),
    ).toBe(true);
    expect(
      await cover.evaluate((title) => {
        const bounds = title.getBoundingClientRect();
        const image = title
          .closest('figure')!
          .querySelector('img')!
          .getBoundingClientRect();
        return (
          title.scrollWidth <= title.clientWidth + 1 &&
          bounds.top >= image.top &&
          bounds.bottom <= image.bottom
        );
      }),
    ).toBe(true);
  }
});

it('edits the music singleton without changing release membership', async ({
  page,
}) => {
  await login(page, false, '/cms/music');
  const before = await aggregate(page, 'music');
  await page
    .getByRole('button', { name: 'Edit current practice', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, {
    Title: 'Piano practice',
    'Row 1 label': 'Focus',
    'Row 1 value': 'Scales',
  });
  await dialog.getByRole('button', { name: 'Move row 2 up' }).click();
  await expect(
    dialog.getByRole('button', { name: 'Add row', exact: true }),
  ).toBeDisabled();
  await publish(page, dialog, 'PATCH', '/api/v2/music/features/');
  const after = await aggregate(page, 'music');
  expect(
    'releases' in after && 'releases' in before ? after.releases : [],
  ).toEqual('releases' in before ? before.releases : []);
  expect(
    'feature' in after && 'title' in after.feature ? after.feature.title : '',
  ).toBe('Piano practice');
});

it.each([
  ['voiceover', 'role', 'Tristana', 'Roles'],
  ['press', 'entry', 'Finding her voice again', 'Coverage'],
] as const)(([kind, parameter, title, collection]) =>
  it(`restores ${kind} collection focus after deleting the selected entry through a native modal`, async ({
    page,
  }) => {
    await login(page, false, '/cms/' + kind);
    const content = await aggregate(page, kind);
    const entries =
      'roles' in content
        ? content.roles
        : 'entries' in content
          ? content.entries
          : [];
    const selected = entries.find((entry) => entry.title === title)!;
    await page
      .getByRole('button', { name: 'Open ' + title, exact: true })
      .click();
    await expect(page).toHaveURL(
      '/cms/' + kind + '?' + parameter + '=' + selected.id,
    );
    const detail = page.getByRole('region', { name: title, exact: true });
    await expect(detail).toBeFocused();
    await detail
      .getByRole('button', { name: 'Delete ' + title, exact: true })
      .click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(
      true,
    );
    await actionResponse(
      page,
      'DELETE',
      '/api/v2/content/entries/' + selected.id + '/',
      () => dialog.getByRole('button', { name: 'Delete permanently' }).click(),
      204,
    );
    await expect(dialog).toHaveCount(0);
    await expect(detail).toHaveCount(0);
    await expect(page).toHaveURL('/cms/' + kind);
    await expect(
      page.getByRole('region', { name: collection, exact: true }),
    ).toBeFocused();
  }),
);
it('edits shared copy, labels, facts, and fixed image uses through isolated forms', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('button', { name: 'Add text', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Text treatment/).selectOption('body');
  await dialog.getByLabel(/^Text \*/).fill('New home paragraph');
  await publish(page, dialog, 'POST', '/api/v2/pages/copy/', 201);
  await expect(
    page.getByText('New home paragraph', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Add identity label', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await fill(dialog, { Label: 'Creator' });
  const label = await publish(
    page,
    dialog,
    'POST',
    '/api/v2/pages/eyebrows/',
    201,
  );
  await page
    .getByRole('button', { name: 'Edit identity label' })
    .last()
    .click();
  dialog = page.getByRole('dialog');
  await fill(dialog, { Label: 'Performer' });
  await publish(
    page,
    dialog,
    'PATCH',
    '/api/v2/pages/eyebrows/' + label.id + '/',
  );
  await page
    .getByRole('button', { name: 'Edit hero image', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await chooseImage(dialog, 'tristana');
  await fill(dialog, {
    'Image alt text': 'Updated portrait alt',
    'Image caption': 'Portrait caption',
  });
  await publish(page, dialog, 'PATCH', '/api/v2/pages/images/');
  await expect(
    page.getByRole('img', { name: 'Updated portrait alt' }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Updated portrait alt' }),
  ).toHaveAttribute('srcset', /\.webp 480w, .*\.webp 800w/);
  await page.goto('/cms/bio');
  await page.getByRole('button', { name: 'Add fact', exact: true }).click();
  dialog = page.getByRole('dialog');
  await fill(dialog, { Label: 'Instrument', Value: 'Cello' });
  await publish(page, dialog, 'POST', '/api/v2/pages/trivia/', 201);
  await expect(page.getByText('Instrument', { exact: true })).toBeVisible();
});
it('retains failed drafts and canonical data, disables duplicate writes, and traps modal focus', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  await page
    .getByRole('button', { name: 'Edit Tristana', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, { Character: 'Retained draft' });
  await page.route('**/api/v2/content/entries/*/', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 400,
          json: {
            detail: 'Review fields',
            fields: { title: ['Server title error'] },
          },
        })
      : route.continue(),
  );
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(
    dialog.getByText('Server title error', { exact: true }).first(),
  ).toBeVisible();
  await expect(dialog.getByLabel(/^Character/)).toHaveValue('Retained draft');
  const invalid = dialog.getByLabel(/^Character/);
  await expect(invalid).toBeFocused();
  await expect(invalid).toHaveCSS('outline-style', 'solid');
  await expect(invalid).toHaveCSS('outline-width', '2px');
  await page.unroute('**/api/v2/content/entries/*/');
  const close = dialog.getByRole('button', { name: 'Close editor' });
  const submit = dialog.getByRole('button', { name: 'Publish changes' });
  await close.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(submit).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  for (let index = 0; index < 24; index++) {
    await page.keyboard.press('Tab');
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
  }
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route('**/api/v2/content/entries/*/', async (route) => {
    if (route.request().method() === 'PATCH') {
      writes++;
      await pending;
    }
    await route.continue();
  });
  const response = page.waitForResponse(
    (pendingResponse) =>
      pendingResponse.request().method() === 'PATCH' &&
      pendingResponse.url().includes('/api/v2/content/entries/'),
  );
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(
    dialog.getByRole('button', { name: 'Publishing…' }),
  ).toBeDisabled();
  release();
  expect((await response).status()).toBe(200);
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(1);
  await expect(
    page.getByRole('button', { name: 'Edit Retained draft', exact: true }),
  ).toBeVisible();
});

it('keeps the draft when a text selection ends on the backdrop', async ({
  page,
}) => {
  const dialog = await editTristana(page);
  const summary = dialog.getByLabel(/^Summary/);
  const draft = 'Unsaved changes to the character description.';
  await summary.fill(draft);
  await summary.evaluate((field) => field.scrollIntoView({ block: 'center' }));
  const box = (await summary.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 55, box.y + 14, { steps: 15 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(summary).toHaveValue(draft);
  await page.mouse.click(10, 10);
  await expect(dialog).toHaveCount(0);
});

it('Escape cancels a draft and restores its opener without saving', async ({
  page,
}) => {
  await login(page, false, '/cms/bio');
  const origin = page.getByRole('button', { name: 'Add chapter', exact: true });
  await origin.click();
  await page
    .getByRole('dialog')
    .getByLabel(/^Heading/)
    .fill('Cancelled chapter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(origin).toBeFocused();
  await origin.click();
  await expect(page.getByRole('dialog').getByLabel(/^Heading/)).toHaveValue('');
});
it.each(['server', 'network'] as const)((failure) =>
  it(`keeps a CMS draft and allows retry after ${failure} failure`, async ({
    page,
  }) => {
    await login(page, false, '/cms/voiceover');
    await page
      .getByRole('button', { name: 'Edit Tristana', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await fill(dialog, { Character: 'Retry draft' });
    await page.route('**/api/v2/content/entries/*/', (route) =>
      route.request().method() !== 'PATCH'
        ? route.continue()
        : failure === 'server'
          ? route.fulfill({
              status: 500,
              json: { detail: 'Temporary failure', fields: {} },
            })
          : route.abort('failed'),
    );
    await dialog.getByRole('button', { name: 'Publish changes' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByLabel(/^Character/)).toHaveValue('Retry draft');
    const current = await aggregate(page, 'voiceover');
    expect('roles' in current ? current.roles[0]!.title : '').toBe('Tristana');
    await page.unroute('**/api/v2/content/entries/*/');
    const id = 'roles' in current ? current.roles[0]!.id : 0;
    await publish(page, dialog, 'PATCH', '/api/v2/content/entries/' + id + '/');
    await expect(
      page.getByRole('button', { name: 'Edit Retry draft', exact: true }),
    ).toBeVisible();
  }),
);
async function openPortrait(tab: Page) {
  await tab.getByRole('button', { name: 'Edit portrait', exact: true }).click();
  return tab.getByRole('dialog');
}

it('protects an open portrait draft and refreshes the image on CMS re-entry', async ({
  page,
  context,
}) => {
  const endpoint = '/api/v2/pages/images/';
  await login(page, false, '/cms/bio');
  const original = await openPortrait(page);
  const alt = 'Portrait in the recording studio';
  await fill(original, { 'Image alt text': alt });
  const other = await context.newPage();
  const credit = 'Updated photographer credit';
  try {
    await login(other, false, '/cms/bio');
    const replacement = await openPortrait(other);
    await replacement
      .getByLabel('Choose image')
      .setInputFiles('portfolio/static/portfolio/v1/home.jpg');
    await expect(
      replacement.getByRole('img', { name: 'Current image preview' }),
    ).toHaveAttribute('src', /^blob:/);
    await fill(replacement, {
      'Image caption': credit,
      'Image alt text': 'New portrait in the studio',
    });
    await publish(other, replacement, 'PATCH', endpoint);
  } finally {
    await other.close();
  }
  const portrait = async () =>
    (await aggregate(page, 'bio')).images.find(
      (slot) => slot.key === 'portrait',
    )!.image;
  const latest = await portrait();
  expect(latest.asset.sources?.[0]?.width).toBe(480);
  await actionResponse(
    page,
    'PATCH',
    endpoint,
    () => original.getByRole('button', { name: 'Publish changes' }).click(),
    409,
  );
  await expect(original.getByRole('alert')).toContainText('This image changed');
  await expect(original.getByLabel(/^Image alt text/)).toHaveValue(alt);
  expect(await portrait()).toEqual(latest);
  await page.keyboard.press('Escape');
  await expect(original).toHaveCount(0);
  const menu = page.getByRole('navigation', { name: 'Main navigation' });
  await menu.getByRole('link', { name: 'Music', exact: true }).click();
  await expect(page).toHaveURL('/cms/music');
  await menu.getByRole('link', { name: 'Bio', exact: true }).click();
  const current = await openPortrait(page);
  await expect(current.getByLabel(/^Image caption/)).toHaveValue(credit);
  await expect(
    current.getByRole('img', { name: 'Current image preview' }),
  ).toHaveAttribute('src', latest.asset.url);
  await fill(current, { 'Image alt text': alt });
  await publish(page, current, 'PATCH', endpoint);
  expect(await portrait()).toMatchObject({
    asset: { id: latest.asset.id },
    caption: credit,
    alt_text: alt,
  });
  await page.goto('/bio');
  await stablePage(page);
  const image = page.getByRole('img', { name: alt });
  await expect(image).toHaveAttribute('srcset', /480w/);
  const selected = await image.evaluate(
    (element: HTMLImageElement) => new URL(element.currentSrc).pathname,
  );
  expect(latest.asset.sources?.map((source) => source.url)).toContain(selected);
  expect(selected).not.toEqual(latest.asset.url);
});

it('rejects corrupt media without replacing the current image, then associates a verified upload', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  const before = await aggregate(page, 'voiceover');
  const entry = 'roles' in before ? before.roles[0]! : null;
  expect(entry).not.toBeNull();
  await page
    .getByRole('button', { name: 'Edit Tristana', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await tryCorruptImage(page, dialog);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(
    dialog.getByRole('img', { name: 'Current image preview' }),
  ).toHaveAttribute('src', entry!.image!.asset.url);
  await expect(dialog.getByLabel('Image alt text')).toHaveValue(
    entry!.image!.alt_text,
  );
  await dialog
    .getByLabel('Choose image')
    .setInputFiles('portfolio/static/portfolio/v1/tristana.jpg');
  await expect(
    dialog.getByRole('img', { name: 'Current image preview' }),
  ).toHaveAttribute('src', /^blob:/);
  await expect(dialog.getByLabel('Image alt text')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(dialog.getByLabel('Image alt text')).toBeFocused();
  await fill(dialog, { 'Image alt text': 'New Tristana artwork' });
  await publish(
    page,
    dialog,
    'PATCH',
    '/api/v2/content/entries/' + entry!.id + '/',
  );
  const after = await aggregate(page, 'voiceover');
  const asset = 'roles' in after ? after.roles[0]!.image!.asset : null;
  expect(asset!.id).not.toBe(entry!.image!.asset.id);
  expect(asset!.sources?.[0]?.width).toBe(480);
  // Measure the public page separately from the CMS preview.
  await page.setViewportSize({ width: 768, height: 1024 });
  const requests: string[] = [];
  page.on('request', (request) =>
    requests.push(new URL(request.url()).pathname),
  );
  await page.goto('/voiceover');
  const image = page.getByRole('img', { name: 'New Tristana artwork' });
  await image.scrollIntoViewIfNeeded();
  await image.evaluate((node) => (node as HTMLImageElement).decode());
  const selected = await image.evaluate(
    (node) => new URL((node as HTMLImageElement).currentSrc).pathname,
  );
  expect(selected).toBe(new URL(asset!.sources![0]!.url, page.url()).pathname);
  expect(requests).not.toContain(new URL(asset!.url, page.url()).pathname);
});

it('allows native date navigation and distinguishes a partial publication date from a deliberate clear', async ({
  page,
}) => {
  await login(page, false, '/cms/press');
  const before = await aggregate(page, 'press');
  const entry =
    'entries' in before
      ? before.entries.find((row) => row.title === 'Finding her voice again')
      : null;
  if (!entry) throw new Error('Missing Press coverage fixture');
  expect(entry.published_at).not.toBeNull();
  const path = '/api/v2/content/entries/' + entry.id + '/';
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith(path)) writes++;
  });
  await page
    .getByRole('button', { name: 'Edit ' + entry.title, exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  const date = dialog.getByLabel(/^Published at/);
  await date.focus();
  await page.keyboard.press('Tab');
  await expect(date).toBeFocused();
  await page.keyboard.press('Backspace');
  const incomplete = () =>
    date.evaluate((input: HTMLInputElement) => input.validity.badInput);
  expect(await incomplete()).toBe(true);
  await dialog.getByLabel(/^Title/).fill('Edited coverage');
  const submit = dialog.getByRole('button', { name: 'Publish changes' });
  await submit.click();
  await expect(date).toBeFocused();
  await dialog.getByRole('button', { name: 'Delete item' }).click();
  await dialog.getByRole('button', { name: 'Keep item' }).click();
  expect(await incomplete()).toBe(true);
  await submit.click();
  await expect(date).toBeFocused();
  expect(writes).toBe(0);
  await date.fill('2026-07-01T15:30');
  await publish(page, dialog, 'PATCH', path);
  await page
    .getByRole('button', { name: 'Edit Edited coverage', exact: true })
    .click();
  await expect(date).toHaveValue('2026-07-01T15:30');
  await date.fill('');
  await publish(page, dialog, 'PATCH', path);
  const after = await aggregate(page, 'press');
  expect(
    'entries' in after &&
      after.entries.find((row) => row.id === entry.id)?.published_at,
  ).toBeNull();
  expect(writes).toBe(2);
});

it.each(['123456', '123000'] as const)((fraction) =>
  it(`preserves a persisted publication timestamp with .${fraction} when editing another field`, async ({
    page,
  }) => {
    await login(page, false, '/cms/press');
    const before = await aggregate(page, 'press');
    const entry =
      'entries' in before
        ? before.entries.find((row) => row.title === 'Finding her voice again')
        : null;
    if (!entry) throw new Error('Missing Press coverage fixture');
    const token = await page.evaluate(() =>
      sessionStorage.getItem('ElspethEastmanAuthToken'),
    );
    const timestamp = `2026-04-04T12:00:00.${fraction}Z`;
    const response = await page.request.patch(
      '/api/v2/content/entries/' + entry.id + '/',
      {
        headers: { Authorization: `Token ${token}` },
        data: {
          published_at: timestamp,
          ...('revision' in entry && { revision: entry.revision }),
        },
      },
    );
    expect(response.status()).toBe(200);
    await page.reload();
    await page
      .getByRole('button', {
        name: 'Edit Finding her voice again',
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(/^Published at/)).toHaveValue(
      '2026-04-04T12:00:00.123',
    );
    await dialog.getByLabel(/^Title/).fill('Same publication, updated title');
    await publish(
      page,
      dialog,
      'PATCH',
      '/api/v2/content/entries/' + entry.id + '/',
    );
    const after = await aggregate(page, 'press');
    const saved =
      'entries' in after
        ? after.entries.find((row) => row.id === entry.id)
        : null;
    expect(saved?.published_at).toBe(timestamp);
  }),
);
const moveUp = (tab: Page, title: string, status: number) =>
  actionResponse(
    tab,
    'PATCH',
    '/api/v2/collections/reorder/',
    () =>
      tab
        .getByRole('button', { name: 'Move ' + title + ' up', exact: true })
        .last()
        .click(),
    status,
  );

const promote = (tab: Page, name: string, status = 200) =>
  actionResponse(
    tab,
    'PATCH',
    '/api/v2/content/features/',
    () =>
      tab
        .getByRole('group', { name: name + ' editor controls', exact: true })
        .last()
        .getByRole('button', { name: 'Feature', exact: true })
        .click(),
    status,
  );

it('preserves a new feature when a stale tab confirms deletion', async ({
  page,
  context,
}) => {
  await login(page, false, '/cms/voiceover');
  const other = await context.newPage();
  await login(other, false, '/cms/voiceover');
  const initial = await aggregate(page, 'voiceover');
  if (!('roles' in initial)) throw new Error('Expected voiceover roles');
  const role = initial.roles.find((row) => row.title === 'Cadence')!;
  await page
    .getByRole('button', { name: 'Delete Cadence', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('region', { name: 'Confirm deletion' }),
  ).toBeVisible();
  await promote(other, role.title);
  await actionResponse(
    page,
    'DELETE',
    '/api/v2/content/entries/' + role.id + '/',
    () => dialog.getByRole('button', { name: 'Delete permanently' }).click(),
    412,
  );
  await expect(dialog.getByRole('alert')).toContainText(
    'featured status changed',
  );
  expect(await aggregate(other, 'voiceover')).toMatchObject({
    feature: { item_id: role.id },
  });
  await other.close();
});

it('reads the complete release order when a saved edit comes back in a different position', async ({
  page,
  context,
}) => {
  await login(page, false, '/cms/music');
  const other = await context.newPage();
  await login(other, false, '/cms/music');
  const initial = await aggregate(page, 'music');
  if (!('releases' in initial)) throw new Error('Expected music releases');
  const [a, b, c, d, ...rest] = initial.releases;
  await page
    .getByRole('button', { name: 'Edit ' + b!.title, exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, { Title: 'Edited release' });
  await moveUp(other, b!.title, 200);
  await publish(page, dialog, 'PATCH', '/api/v2/music/releases/' + b!.id + '/');
  await expect(
    page.getByRole('button', { name: 'Move Edited release up', exact: true }),
  ).toBeDisabled();
  await moveUp(page, d!.title, 200);
  const saved = await aggregate(page, 'music');
  expect('releases' in saved && saved.releases.map((row) => row.id)).toEqual(
    [b, a, d, c, ...rest].map((row) => row!.id),
  );
});

it('preserves an earlier move when a second tab submits a stale list', async ({
  page,
  context,
}) => {
  await login(page, false, '/cms/music');
  const other = await context.newPage();
  await login(other, false, '/cms/music');
  const initial = await aggregate(page, 'music');
  if (!('releases' in initial)) throw new Error('Expected music releases');
  const [a, b, c, d, ...rest] = initial.releases;
  await moveUp(other, b!.title, 200);
  await moveUp(page, d!.title, 409);
  await expect(
    page.getByText(/This list changed\. Refresh the page/).first(),
  ).toBeVisible();
  const saved = await aggregate(page, 'music');
  expect('releases' in saved && saved.releases.map((row) => row.id)).toEqual(
    [b, a, c, d, ...rest].map((row) => row!.id),
  );
  await other.close();
});

it.each(['Edit', 'Delete'] as const)((command) =>
  it(`shows the replacement hero after choosing ${command} on a former feature in another tab`, async ({
    page,
    context,
  }) => {
    await login(page, false, '/cms/voiceover');
    const initial = await aggregate(page, 'voiceover');
    if (!('roles' in initial)) throw new Error('Expected voiceover roles');
    const previous = initial.roles.find((row) => row.title === 'Tristana')!;
    if (!previous.is_featured) await promote(page, previous.title);
    await expect(
      page.getByRole('button', { name: 'Open Tristana', exact: true }),
    ).toHaveCount(2);
    const other = await context.newPage();
    await login(other, false, '/cms/voiceover');
    await page
      .getByRole('button', { name: command + ' Tristana', exact: true })
      .first()
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await promote(other, 'Cadence');
    const path = '/api/v2/content/entries/' + previous.id + '/';
    if (command === 'Edit') {
      await fill(dialog, { Summary: 'Updated character summary.' });
      await publish(page, dialog, 'PATCH', path);
    } else {
      await actionResponse(
        page,
        'DELETE',
        path,
        () =>
          dialog.getByRole('button', { name: 'Delete permanently' }).click(),
        412,
      );
      await expect(dialog.getByRole('alert')).toContainText(
        'featured status changed',
      );
      await page.reload();
      await remove(page, previous.title, path);
    }
    await expect(
      page.getByRole('button', { name: 'Open Cadence', exact: true }),
    ).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: 'Remove feature', exact: true }).first(),
    ).toBeVisible();
    await other.close();
  }),
);

it.each([
  {
    kind: 'home',
    control: 'Edit text block',
    draft: /^Text \*/,
    fresh: /^Text \*/,
    value: 'Fresh paragraph',
  },
  {
    kind: 'home',
    control: 'Edit identity label',
    draft: /^Label/,
    fresh: /^Label/,
    value: 'Fresh identity',
  },
  {
    kind: 'bio',
    control: 'Edit fact',
    draft: /^Label/,
    fresh: /^Value/,
    value: 'Fresh fact',
  },
  {
    kind: 'voiceover',
    control: 'Page settings',
    draft: /^Navigation title/,
    fresh: /^Navigation title/,
    value: 'New title',
  },
  {
    kind: 'voiceover',
    control: 'Page settings',
    draft: /^URL slug/,
    fresh: /^URL slug/,
    value: 'new-route',
  },
  {
    kind: 'voiceover',
    control: 'Page settings',
    draft: /^Action label/,
    fresh: /^Action URL/,
    value: 'https://example.invalid/new-reel',
  },
] as const)((item) =>
  it(
    'protects concurrent edits in ' + item.control + ' ' + item.draft.source,
    async ({ page, context }) => {
      const path = item.kind === 'home' ? '/cms' : '/cms/' + item.kind;
      await login(page, false, path);
      const other = await context.newPage();
      await login(other, false, path);
      for (const tab of [page, other])
        await tab
          .getByRole('button', {
            name: item.control,
            exact: item.control === 'Page settings',
          })
          .first()
          .click();
      const stale = page.getByRole('dialog');
      await stale.getByLabel(item.draft).fill('draft-from-the-first-tab');
      await other.getByRole('dialog').getByLabel(item.fresh).fill(item.value);
      const saved = await submitSharedChange(other);
      expect(saved.status()).toBe(200);
      const conflict = await submitSharedChange(page);
      expect(conflict.status()).toBe(409);
      await expect(stale.getByRole('alert')).toContainText(
        'changed since you opened it',
      );
      await expect(stale.getByLabel(item.draft)).toHaveValue(
        'draft-from-the-first-tab',
      );
      if (item.fresh.test('URL slug')) {
        await expect(other).toHaveURL('/cms/' + item.value);
        expect((await page.request.get('/' + item.value)).status()).toBe(200);
        await expect(page).toHaveURL('/cms/' + item.value);
        page.once('dialog', (dialog) => dialog.accept());
        expect((await page.reload())?.status()).toBe(200);
        await expect(
          page.getByRole('button', { name: 'Edit Tristana', exact: true }),
        ).toBeVisible();
        await page.getByText('Recover draft text from this tab').click();
        await expect(
          page.getByRole('textbox', { name: 'Recovered draft text' }),
        ).toHaveValue(/draft-from-the-first-tab/);
      }
      await other.reload();
      await other
        .getByRole('button', {
          name: item.control,
          exact: item.control === 'Page settings',
        })
        .first()
        .click();
      await expect(
        other.getByRole('dialog').getByLabel(item.fresh),
      ).toHaveValue(item.value);
      await other.close();
    },
  ),
);

it('keeps a conflicting draft on its original page when another page takes the old URL', async ({
  page,
  context,
}) => {
  const voice = await aggregate(page, 'voiceover');
  if (!('roles' in voice)) throw new Error('Expected voiceover roles');
  const suffix = '?role=' + voice.roles[0]!.id + '#roles';
  await login(page, false, '/cms/voiceover' + suffix);
  await page
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  const draft = page.getByRole('dialog');
  await fill(draft, { 'URL slug': 'my-roles' });
  await renameVoiceoverInAnotherTab(page);
  const other = await context.newPage();
  await login(other, false, '/cms/press');
  await other
    .getByRole('button', { name: 'Page settings', exact: true })
    .click();
  await fill(other.getByRole('dialog'), { 'URL slug': 'voiceover' });
  expect((await submitSharedChange(other)).status()).toBe(200);
  expect((await submitSharedChange(page)).status()).toBe(409);
  await expect(page).toHaveURL('/cms/characters' + suffix);
  await expect(draft.getByLabel(/^URL slug/)).toHaveValue('my-roles');
  // The same draft still carries the original precondition.
  expect((await submitSharedChange(page)).status()).toBe(409);
  page.once('dialog', (dialog) => dialog.accept());
  expect((await page.reload())?.status()).toBe(200);
  await expect(page).toHaveURL('/cms/characters' + suffix);
  await expect(
    page.getByRole('button', { name: 'Close detail' }),
  ).toBeVisible();
  await expect(
    page.getByText('Recover draft text from this tab'),
  ).toBeVisible();
  expect((await aggregate(page, 'voiceover')).page.slug).toBe('characters');
  expect((await aggregate(page, 'press')).page.slug).toBe('voiceover');
});

async function submitSharedChange(tab: Page) {
  const pending = tab.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await tab
    .getByRole('dialog')
    .getByRole('button', { name: 'Publish changes' })
    .click();
  return pending;
}

it('refreshes after a committed save loses its response and retains the draft without replay', async ({
  page,
}) => {
  await login(page, false, '/cms/voiceover');
  await page
    .getByRole('button', { name: 'Edit Tristana', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await fill(dialog, { Character: 'Published once' });
  let writes = 0;
  await page.route('**/api/v2/content/entries/*/', async (route) => {
    writes++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort('failed');
  });
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Could not confirm the save',
  );
  await expect(dialog.getByLabel(/^Character/)).toHaveValue('Published once');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Edit Published once', exact: true }),
  ).toBeEnabled();
  expect(writes).toBe(1);
});

it('requires reviewing a changed entry before featuring it', async ({
  page,
  context,
}) => {
  await login(page, false, '/cms/voiceover');
  const initial = await aggregate(page, 'voiceover');
  if (!('roles' in initial)) throw new Error('Expected voiceover roles');
  const target = initial.roles.find((row) => row.title === 'Cadence')!;
  const other = await context.newPage();
  await login(other, false, '/cms/voiceover');
  await other
    .getByRole('button', { name: 'Edit Cadence', exact: true })
    .click();
  const dialog = other.getByRole('dialog');
  await fill(dialog, { Character: 'Renamed role' });
  await publish(
    other,
    dialog,
    'PATCH',
    '/api/v2/content/entries/' + target.id + '/',
  );
  await other.close();
  await promote(page, 'Cadence', 409);
  await expect(page.getByText(/This entry changed/).first()).toBeVisible();
  const after = await aggregate(page, 'voiceover');
  expect('roles' in after && after.feature).toEqual(initial.feature);
  await page.reload();
  await promote(page, 'Renamed role');
  await expect(
    page.getByRole('button', { name: 'Open Renamed role', exact: true }),
  ).toHaveCount(2);
});

const mediaPath = '/api/v2/media/assets/';
async function chooseImage(dialog: Locator, name: string) {
  await dialog
    .getByLabel('Choose image')
    .setInputFiles('portfolio/static/portfolio/v1/' + name + '.jpg');
  await expect(
    dialog.getByRole('img', { name: 'Current image preview' }),
  ).toHaveAttribute('src', /^blob:/);
}

async function tryCorruptImage(page: Page, dialog: Locator) {
  await dialog.getByLabel('Choose image').setInputFiles({
    name: 'invalid.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('Invalid image bytes'),
  });
  await fill(dialog, { 'Image alt text': 'An invalid upload' });
  await actionResponse(
    page,
    'POST',
    mediaPath,
    () => dialog.getByRole('button', { name: 'Publish changes' }).click(),
    400,
  );
}

async function editTristana(page: Page) {
  await login(page, false, '/cms/voiceover');
  await page
    .getByRole('button', { name: 'Edit Tristana', exact: true })
    .first()
    .click();
  return page.getByRole('dialog');
}

it('keeps the draft when the file picker is cancelled', async ({
  page,
  browserName,
}) => {
  const dialog = await editTristana(page);
  await fill(dialog, { Character: 'Keep the draft' });
  const picker = dialog.getByLabel('Choose image');
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    await session.send('Page.setInterceptFileChooserDialog', {
      enabled: true,
      cancel: true,
    });
    await picker.click();
    await session.detach();
  } else {
    await picker.dispatchEvent('cancel', { bubbles: true, cancelable: false });
  }
  await expect(dialog.getByLabel(/^Character/)).toHaveValue('Keep the draft');
});

it('names the saved record and returns from delete confirmation without losing edits', async ({
  page,
}) => {
  const dialog = await editTristana(page);
  await fill(dialog, { Character: 'An unsaved rename' });
  const deleteButton = dialog.getByRole('button', { name: 'Delete item' });
  const keep = dialog.getByRole('button', { name: 'Keep item' });
  await deleteButton.focus();
  await page.keyboard.press('Enter');
  await expect(keep).toBeFocused();
  await expect(
    dialog.getByRole('region', { name: 'Confirm deletion' }),
  ).toContainText('Tristana');
  await page.keyboard.press('Escape');
  await expect(deleteButton).toBeFocused();
  await expect(dialog.getByLabel(/^Character/)).toHaveValue(
    'An unsaved rename',
  );
  await deleteButton.click();
  await keep.click();
  await expect(deleteButton).toBeFocused();
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'Delete Cadence', exact: true })
    .first()
    .click();
  await expect(keep).toBeFocused();
  await expect(
    dialog.getByRole('region', { name: 'Confirm deletion' }),
  ).toContainText('Cadence');
});

it('shows the conflict inside a long form after another tab saves first', async ({
  page,
  context,
}) => {
  const dialog = await editTristana(page);
  const other = await context.newPage();
  try {
    const another = await editTristana(other);
    await fill(another, { Character: 'Published in the second tab' });
    expect((await submitSharedChange(other)).status()).toBe(200);
  } finally {
    await other.close();
  }
  await fill(dialog, { Character: 'Still in my draft' });
  expect((await submitSharedChange(page)).status()).toBe(409);
  const alert = dialog.getByRole('alert');
  await expect(alert).toBeFocused();
  await expect(alert).toBeInViewport();
  await expect(dialog.getByLabel(/^Character/)).toHaveValue(
    'Still in my draft',
  );
  await fill(dialog, { Character: '' });
  for (let attempt = 0; attempt < 2; attempt++) {
    await dialog.getByRole('button', { name: 'Publish changes' }).click();
    await expect(dialog.getByLabel(/^Character/)).toBeFocused();
  }
});

it('keeps images local through replacement, validation, removal and cancellation', async ({
  page,
}) => {
  const dialog = await editTristana(page);
  let uploads = 0;
  page.on('request', (request) => {
    if (request.url().endsWith(mediaPath)) uploads++;
  });
  await chooseImage(dialog, 'tristana');
  const first = await dialog.getByRole('img').getAttribute('src');
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(dialog.getByLabel('Image alt text')).toBeFocused();
  await fill(dialog, {
    'Image alt text': 'Tristana portrait',
    'Image caption': 'First caption',
    'New image credit': 'First credit',
    'New image source URL': 'https://example.invalid/first',
  });
  await chooseImage(dialog, 'cadence');
  await expect(dialog.getByRole('img')).not.toHaveAttribute('src', first!);
  for (const label of [
    'Image alt text',
    'Image caption',
    'New image credit',
    'New image source URL',
  ])
    await expect(dialog.getByLabel(label)).toHaveValue('');
  await dialog.getByRole('button', { name: 'Remove image' }).click();
  await expect(dialog.getByRole('img')).toHaveCount(0);
  await chooseImage(dialog, 'tristana');
  await fill(dialog, { 'Image alt text': 'Unpublished photo' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(uploads).toBe(0);
});

it('uploads once across a failed association and retries with the same asset', async ({
  page,
}) => {
  const dialog = await editTristana(page);
  const path =
    '/api/v2/content/entries/' + (await tristanaRecord(page)).id + '/';
  const ids: string[] = [];
  let uploads = 0;
  page.on('request', (request) => {
    if (request.url().endsWith(mediaPath)) uploads++;
  });
  await page.route('**' + path, async (route) => {
    ids.push(route.request().postDataJSON().image.asset_id);
    if (ids.length === 1)
      await route.fulfill({ status: 400, json: { detail: 'Try again' } });
    else await route.continue();
  });
  await chooseImage(dialog, 'cadence');
  await fill(dialog, {
    'Image alt text': 'Cadence with her shovel',
    'New image credit': 'Second credit',
  });
  const submit = dialog.getByRole('button', { name: 'Publish changes' });
  const asset = await actionResponse<{ id: string }>(
    page,
    'POST',
    mediaPath,
    () => submit.click(),
    201,
  );
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(dialog.getByLabel('Choose image')).toBeDisabled();
  await expect(dialog.getByLabel('New image credit')).toBeDisabled();
  await publish(page, dialog, 'PATCH', path);
  expect(uploads).toBe(1);
  expect(ids).toEqual([asset.id, asset.id]);
  expect((await tristanaRecord(page)).image).toMatchObject({
    alt_text: 'Cadence with her shovel',
    caption: '',
    asset: { id: asset.id, credit: 'Second credit', source_url: '' },
  });
});

it('recovers a lost upload reply after the original moves and accepts a different image', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    let lost = 0;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (
        lost < 2 &&
        response.url.endsWith('/api/v2/media/assets/') &&
        response.status === 201
      ) {
        lost++;
        await response.clone().json();
        throw new TypeError('Simulated lost reply');
      }
      return response;
    };
  });
  const dialog = await editTristana(page);
  await fill(dialog, { Summary: 'Unsaved role changes' });
  const original = info.outputPath('original.jpg');
  await copyFile('portfolio/static/portfolio/v1/tristana.jpg', original);
  const submit = () =>
    actionResponse<{ id: string }>(
      page,
      'POST',
      mediaPath,
      () => dialog.getByRole('button', { name: 'Publish changes' }).click(),
      201,
    );
  await dialog.getByLabel('Choose image').setInputFiles(original);
  await fill(dialog, { 'Image alt text': 'First selection' });
  const first = await submit();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await unlink(original);
  await chooseImage(dialog, 'tristana');
  await fill(dialog, { 'Image alt text': 'Same bytes' });
  const retry = await submit();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(retry.id).toBe(first.id);
  await chooseImage(dialog, 'cadence');
  await fill(dialog, { 'Image alt text': 'New photo' });
  const next = await submit();
  expect(next.id).not.toBe(first.id);
  await expect(dialog).toHaveCount(0);
  const saved = await tristanaRecord(page);
  expect(saved.description).toBe('Unsaved role changes');
  expect(saved.image!.asset.id).toBe(next.id);
});

it('shows optional stream alt text only while its image is attached', async ({
  page,
}) => {
  await login(page, false, '/cms/streaming');
  const data = await aggregate(page, 'streaming');
  if (!('entries' in data)) throw new Error('Expected streams');
  const stream = data.entries.find((row) => !row.image)!;
  await page
    .getByRole('button', { name: 'Edit ' + stream.title, exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  const alt = dialog.getByLabel('Image alt text');
  await expect(dialog).toBeVisible();
  await expect(alt).toHaveCount(0);
  await expect(dialog.getByText('Display metadata')).toHaveCount(0);
  await chooseImage(dialog, 'cadence');
  await expect(alt).toBeEnabled();
  await expect(dialog.getByLabel('Image caption')).toHaveCount(0);
  await alt.fill('Temporary screenshot');
  await dialog.getByRole('button', { name: 'Remove image' }).click();
  await expect(alt).toHaveCount(0);
  await fill(dialog, { Title: 'Stream without a screenshot' });
  await publish(
    page,
    dialog,
    'PATCH',
    '/api/v2/content/entries/' + stream.id + '/',
  );
  const after = await aggregate(page, 'streaming');
  expect(
    'entries' in after && after.entries.find((row) => row.id === stream.id),
  ).toMatchObject({
    title: 'Stream without a screenshot',
    image: null,
  });
});

it('blocks over-limit files in the editor before upload', async ({ page }) => {
  const dialog = await editTristana(page);
  const limit = Number(
    await page
      .locator('meta[name="media-upload-max-bytes"]')
      .getAttribute('content'),
  );
  expect(limit).toBe(10 * 1024 * 1024);
  let requests = 0;
  page.on('request', (request) => {
    if (request.url().endsWith(mediaPath)) requests++;
  });
  await dialog.getByLabel('Choose image').setInputFiles({
    name: 'large.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(limit + 1),
  });
  await expect(dialog.getByRole('alert')).toContainText(
    'Choose an image no larger',
  );
  expect(requests).toBe(0);
});

async function tristanaRecord(page: Page) {
  const data = await aggregate(page, 'voiceover');
  if (!('roles' in data)) throw new Error('Expected voiceover roles');
  return data.roles.find((role) => role.title === 'Tristana')!;
}

it.each(['PATCH', 'DELETE'] as const)((method) =>
  it(`keeps the editor open while a ${method} is pending`, async ({ page }) => {
    const dialog = await editTristana(page);
    const entry = await tristanaRecord(page);
    const path = '/api/v2/content/entries/' + entry.id + '/';
    const deleting = method === 'DELETE';
    if (deleting)
      await dialog.getByRole('button', { name: 'Delete item' }).click();
    else await fill(dialog, { Summary: 'Published after confirmation' });
    let finish!: () => void;
    const hold = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        if (route.request().method() === method) await hold;
        await route.continue();
      },
    );
    const completed = page.waitForResponse(
      (response) =>
        response.request().method() === method &&
        new URL(response.url()).pathname === path,
    );
    try {
      await dialog
        .getByRole('button', {
          name: deleting ? 'Delete permanently' : 'Publish changes',
        })
        .click();
      await expect(
        dialog.getByRole('button', {
          name: deleting ? 'Deleting…' : 'Publishing…',
        }),
      ).toBeDisabled();
      await expect(
        dialog.getByRole('button', { name: deleting ? 'Keep item' : 'Cancel' }),
      ).toBeDisabled();
      await expect(
        dialog.getByRole('button', { name: 'Close editor' }),
      ).toBeDisabled();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
      await page.mouse.click(2, 2);
      await expect(dialog).toBeVisible();
    } finally {
      finish();
    }
    expect((await completed).status()).toBe(deleting ? 204 : 200);
    await expect(dialog).toHaveCount(0);
  }),
);

it('keeps unsaved credit and source visible after a failed replacement', async ({
  page,
}) => {
  const dialog = await editTristana(page);
  const entry = await tristanaRecord(page);
  const path = '/api/v2/content/entries/' + entry.id + '/';
  const credit = dialog.getByLabel(/^New image credit/);
  const source = dialog.getByLabel(/^New image source URL/);
  await credit.fill('New photographer');
  await source.fill('https://example.invalid/photo');
  await tryCorruptImage(page, dialog);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await fill(dialog, { Summary: 'Keep the summary too' });
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith(path)) writes++;
  });
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Upload an image');
  await expect(credit).toHaveValue('New photographer');
  await expect(source).toHaveValue('https://example.invalid/photo');
  expect(writes).toBe(0);
  await chooseImage(dialog, 'cadence');
  await expect(credit).toBeEnabled();
  const uploaded = page.waitForResponse((res) => res.url().endsWith(mediaPath));
  await fill(dialog, { 'Image alt text': 'Cadence artwork' });
  await publish(page, dialog, 'PATCH', path);
  expect(writes).toBe(1);
  const saved = await tristanaRecord(page);
  expect(saved.description).toBe('Keep the summary too');
  expect(saved.image!.asset).toMatchObject({
    id: (await (await uploaded).json()).id,
    credit: 'New photographer',
    source_url: 'https://example.invalid/photo',
  });
});

it('gives a replacement metadata row a new key and database identity', async ({
  page,
}) => {
  const dialog = await editTristana(page);
  const entry = await tristanaRecord(page);
  const path = '/api/v2/content/entries/' + entry.id + '/';
  const row = entry.metadata.length + 1;
  async function addFact(label: string, value: string) {
    await dialog.getByRole('button', { name: 'Add row' }).click();
    await fill(dialog, {
      ['Row ' + row + ' label']: label,
      ['Row ' + row + ' value']: value,
    });
    await publish(page, dialog, 'PATCH', path);
    return (await tristanaRecord(page)).metadata[row - 1]!;
  }
  const original = await addFact('Language', 'French');
  await page
    .getByRole('button', { name: 'Edit Tristana', exact: true })
    .first()
    .click();
  await dialog
    .getByRole('button', { name: 'Remove row ' + row, exact: true })
    .click();
  const replacement = await addFact('Platform', 'Mobile');
  expect(replacement.key).not.toBe(original.key);
  expect(replacement.id).not.toBe(original.id);
  expect(replacement.value).toBe('Mobile');
});
