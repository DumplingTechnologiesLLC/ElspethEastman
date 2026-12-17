import { it, expect, aggregate, login, stablePage } from './fixtures.ts';
import type { SiteDTO } from '../frontend/src/application/dto/PageDTO';
import type { Locator } from '@playwright/test';

async function linksStayInCards(links: Locator) {
  return links.evaluateAll(
    (items) =>
      items.length > 0 &&
      items.every((link) => {
        link.scrollIntoView({ block: 'center' });
        const card = link.closest('article')!;
        const box = link.getBoundingClientRect();
        return (
          card.scrollWidth <= card.clientWidth + 1 &&
          [0.1, 0.9].every(
            (edge) =>
              document
                .elementFromPoint(
                  box.left + edge * box.width,
                  box.top + box.height / 2,
                )
                ?.closest('a') === link,
          )
        );
      }),
  );
}

it.each([
  ['', 'A distinctive voice'],
  ['voiceover', 'Voiceover'],
  ['music', 'Music'],
  ['streaming', 'Streaming'],
  ['press', 'Press'],
  ['bio', 'Bio'],
] as const)(([slug, heading]) =>
  it(`loads ${slug || 'home'} on a fresh public request`, async ({ page }) => {
    await page.goto('/' + slug);
    await stablePage(page);
    expect(await page.title()).toContain('Elspeth Eastman');
    if (slug === '')
      await expect(
        page.getByRole('heading', { name: new RegExp(heading) }),
      ).toBeVisible();
    else
      await expect(
        page.getByRole('heading', { name: heading, exact: true, level: 1 }),
      ).toBeVisible();
    await expect(page.getByText('© 2026 Elspeth Eastman')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Page settings', exact: true }),
    ).toHaveCount(0);
  }),
);
it.each([
  ['home', '/cms', 'Voice actor'],
  ['voiceover', '/cms/voiceover', 'Character'],
] as const)(([kind, path, label]) =>
  it(
    'opens the first ' +
      kind +
      ' identity without publishing a neighboring move',
    async ({ page, hasTouch }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page, false, path);
      const before = (await aggregate(page, kind)).eyebrows;
      const edit = page.getByRole('button', {
        name: 'Edit identity label 1 “' + label + '”',
        exact: true,
      });
      if (hasTouch) await edit.tap();
      else await edit.click();
      await expect(page.getByRole('dialog').getByLabel(/^Label/)).toHaveValue(
        label,
      );
      expect((await aggregate(page, kind)).eyebrows).toEqual(before);
    },
  ),
);

it('wraps public identity labels and facts inside their own columns', async ({
  page,
}) => {
  const content = await aggregate(page, 'voiceover');
  const label = 'VoiceActorsAndStreamersForCharity2026';
  const fact = content.trivia[0]!;
  await page.route('**/api/v2/pages/' + content.page.id + '/', (route) =>
    route.fulfill({
      json: {
        ...content,
        eyebrows: [{ ...content.eyebrows[0]!, label }],
        trivia: [
          fact,
          {
            ...fact,
            id: crypto.randomUUID(),
            sort_order: 1,
            label: 'Bookings',
            value: 'bookings@example.com',
          },
          {
            ...fact,
            id: crypto.randomUUID(),
            sort_order: 2,
            label: 'Based in',
            value: 'Indianapolis',
          },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/voiceover');
  await stablePage(page);
  const intro = page.getByRole('complementary', { name: 'Page introduction' });
  const fits = () =>
    intro.evaluate((el) =>
      [el, ...el.querySelectorAll('dd, dt, span')].every(
        (item) => item.scrollWidth <= item.clientWidth + 1,
      ),
    );
  await expect(intro.getByText(label)).toBeVisible();
  await expect(intro.getByText('bookings@example.com')).toBeVisible();
  expect(await fits()).toBe(true);
  await page.setViewportSize({ width: 1024, height: 900 });
  expect(await fits()).toBe(true);
});

it('fits Home labels above the intro and loads one responsive portrait', async ({
  page,
}) => {
  const home = await aggregate(page, 'home');
  const last = 'M'.repeat(200);
  const labels = [
    'Voice Director',
    'Session Vocalist',
    'Content Creator',
    'Music Producer',
    last,
  ];
  await page.route('**/api/v2/pages/' + home.page.id + '/', (route) =>
    route.fulfill({
      json: {
        ...home,
        eyebrows: [
          ...home.eyebrows,
          ...labels.map((label, i) => ({
            ...home.eyebrows[0]!,
            label,
            id: crypto.randomUUID(),
            sort_order: home.eyebrows.length + i,
          })),
        ],
      },
    }),
  );
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/static/portfolio/v1/home')) requests.push(path);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await stablePage(page);
  expect(requests).toEqual([expect.stringMatching(/home-\d+\.webp$/)]);
  await page.setViewportSize({ width: 768, height: 1024 });
  const label = (await page.getByText(last, { exact: true }).boundingBox())!;
  const intro = (await page
    .getByRole('heading', { name: /A distinctive voice/ })
    .boundingBox())!;
  expect(label.y + label.height).toBeLessThan(intro.y);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(768);
});

it('keeps Bio chapters, work links and Explore titles inside their columns and loads one portrait', async ({
  page,
}) => {
  const bio = await aggregate(page, 'bio');
  if (!('chapters' in bio)) throw new Error('Expected Bio content');
  bio.current_items[0]!.link = {
    label: 'twitch.tv/elspeth/collections/VoiceActingHighlights',
    href: 'https://example.invalid/voice',
    is_external: true,
  };
  bio.current_items[1]!.link = {
    label: 'Watch here',
    href: 'https://example.invalid/stream',
    is_external: true,
  };
  bio.chapters[0]!.eyebrow = 'VoiceActingAndPerformance';
  bio.chapters[0]!.heading = 'Learning to perform on ElspethEastman.com';
  bio.chapters[0]!.body = 'ElspethEastman.com/VoiceActingAndPerformance'.repeat(
    3,
  );
  await page.route('**/api/v2/pages/' + bio.page.id + '/', (route) =>
    route.fulfill({ json: bio }),
  );
  const site = (await (
    await page.request.get('/api/v2/site/')
  ).json()) as SiteDTO;
  const title = 'VoiceoverAndPerformance';
  site.pages.find((item) => item.kind === 'voiceover')!.title = title;
  await page.route('**/api/v2/site/', (route) => route.fulfill({ json: site }));
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/static/portfolio/v1/bio')) requests.push(path);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/bio');
  await stablePage(page);
  expect(requests).toEqual([expect.stringMatching(/bio-\d+\.webp$/)]);
  const links = page.locator('[aria-label="Current work"] article a');
  const explore = page.locator('[aria-label="Explore the work"] a');
  await expect(explore.filter({ hasText: title })).toHaveAttribute(
    'href',
    '/voiceover',
  );
  const blocks = page.locator(
    '[aria-label="Biography chapters"] article, [aria-label="Explore the work"] a',
  );
  /* oxlint-disable no-await-in-loop -- Measure after each viewport change. */
  for (const width of [320, 390, 768, 820, 1024, 1240, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    expect(await linksStayInCards(links), 'Work links at ' + width).toBe(true);
    expect(
      await blocks.evaluateAll((items) =>
        items.every((item) => item.scrollWidth <= item.clientWidth + 1),
      ),
      'Chapters and Explore at ' + width,
    ).toBe(true);
  }
  /* oxlint-enable no-await-in-loop */
});

it('starts at the top on a second visit to Music from Bio Explore', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/bio');
  await stablePage(page);
  const music = page
    .locator('[aria-label="Explore the work"]')
    .getByRole('link', { name: 'Music' });
  await music.click();
  await expect(page).toHaveURL('/music');
  await stablePage(page);
  await page.goBack();
  await expect(page).toHaveURL('/bio');
  await stablePage(page);
  await music.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await music.click();
  await expect(page).toHaveURL('/music');
  await stablePage(page);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

it('navigates through the responsive menu and restores toggle focus with Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Open navigation' });
  await toggle.click();
  const menu = page.getByRole('navigation', { name: 'Mobile navigation' });
  await menu.getByRole('link', { name: 'Music', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await toggle.click();
  await menu.getByRole('link', { name: 'Bio', exact: true }).click();
  await expect(page).toHaveURL(/\/bio$/);
  await expect(
    page.getByRole('button', { name: 'Open navigation' }),
  ).toHaveAttribute('aria-expanded', 'false');
  const explore = page.getByRole('region', { name: 'Explore the work' });
  await expect(explore.getByRole('link')).toHaveText([
    'Voiceover',
    'Music',
    'Streaming',
    'Press',
  ]);
  await explore.getByRole('link', { name: 'Voiceover' }).click();
  await expect(page).toHaveURL(/\/voiceover$/);
});
it.each([
  ['voiceover', 'role', 'Tristana'],
  ['press', 'entry', 'Finding her voice again'],
] as const)(([kind, parameter, title]) =>
  it(`selects ${kind} detail from one cached aggregate, restores focus, and supports history`, async ({
    page,
  }) => {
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
    await page.goto('/' + kind);
    await stablePage(page);
    const trigger = page.getByRole('button', { name: 'Open ' + title });
    await trigger.click();
    await expect(page).toHaveURL(
      new RegExp('\\?' + parameter + '=[0-9a-f-]{36}$', 'i'),
    );
    await expect(
      page.getByRole('region', { name: title, exact: true }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Close detail' }).click();
    await expect(
      page.getByRole('button', { name: 'Open ' + title }),
    ).toBeFocused();
    expect(reads).toBe(1);
    await page.goBack();
    await expect(
      page.getByRole('button', { name: 'Close detail' }),
    ).toBeVisible();
    await page.goForward();
    await expect(trigger).toBeFocused();
    expect(reads).toBe(1);
    await page.goto('/' + kind + '?' + parameter + '=999999');
    await expect(
      page.getByRole('button', { name: 'Close detail' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Open ' + title }),
    ).toBeVisible();
    const content = await aggregate(page, kind);
    const entries =
      'roles' in content
        ? content.roles
        : 'entries' in content
          ? content.entries
          : [];
    const id = entries.find((row) => row.title === title)!.id;
    await page.goto('/' + kind + '?' + parameter + '=' + id + '#selected');
    await expect(
      page.getByRole('button', { name: 'Close detail' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close detail' }).click();
    await expect(page).toHaveURL(new RegExp('/' + kind + '#selected$'));
  }),
);
it('keeps old and unknown page addresses missing', async ({ request }) => {
  const responses = await Promise.all(
    ['/projects', '/unknown-page', '/cms/unknown-page'].map((path) =>
      request.get(path),
    ),
  );
  for (const response of responses) expect(response.status()).toBe(404);
});
it('retries a failed aggregate read without replacing the registered route', async ({
  page,
}) => {
  await page.route('**/api/v2/pages/*/', (route) =>
    route.fulfill({
      status: 503,
      json: { detail: 'Temporarily unavailable', fields: {} },
    }),
  );
  await page.goto('/voiceover');
  await expect(
    page.getByRole('heading', {
      name: 'Unable to load this page',
      exact: true,
    }),
  ).toBeVisible();
  await page.unroute('**/api/v2/pages/*/');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Open Tristana' }),
  ).toBeVisible();
  await expect(page).toHaveURL('/voiceover');
});

it('fits work summaries, full detail headings and long metadata in narrow columns', async ({
  page,
}) => {
  const press = await aggregate(page, 'press');
  const coverage = 'entries' in press ? press.entries[0]! : null;
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/press?entry=' + coverage!.id);
  const detail = page.locator('article');
  await expect(
    detail.getByRole('heading', { name: coverage!.title }),
  ).toBeVisible();
  const fits = () =>
    detail.evaluate((article) => {
      const heading = article.querySelector('h2')!;
      const label = heading.previousElementSibling!;
      const close = article.querySelector('button')!;
      return (
        label.getBoundingClientRect().top >=
          close.getBoundingClientRect().bottom &&
        [heading, label, ...article.querySelectorAll('dd,dt,p,a')].every(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        )
      );
    });
  expect(await fits()).toBe(true);
  const voice = await aggregate(page, 'voiceover');
  const role = 'roles' in voice ? voice.roles[0]! : null;
  role!.metadata[0]!.value = 'CryptOfTheNecroDancer.com';
  role!.title =
    'A very long title for a character with an exceptionally long name '.repeat(
      3,
    );
  await page.route('**/api/v2/pages/' + voice.page.id + '/', (route) =>
    route.fulfill({ json: voice }),
  );
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/voiceover');
  await stablePage(page);
  const summary = page.getByText(role!.description, { exact: true });
  expect(
    await summary.evaluate(
      (node) =>
        node.scrollWidth <= node.clientWidth + 1 &&
        node.scrollHeight <= node.clientHeight + 1,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: /Open A very long title/ }).click();
  await expect(detail.getByText(role!.metadata[0]!.value)).toBeVisible();
  expect(await fits()).toBe(true);
});

it('keeps Press text and appearance links visible across column widths', async ({
  page,
}) => {
  const content = await aggregate(page, 'press');
  if (!('appearances' in content)) throw new Error('Expected Press content');
  const hero = content.entries.find((row) => row.is_featured)!;
  hero.title =
    'Behind the microphone with Elspeth Eastman: voice acting, music, and streaming';
  hero.description = hero.description.repeat(4);
  hero.category = 'Career retrospective';
  const card = content.entries.find((row) => !row.is_featured)!;
  card.metadata[0]!.value = 'ThePatrickScottPattersonProject.com';
  card.category = 'VideoGameVoiceActingInterviews'.repeat(3);
  card.action!.label = 'ReadTheFullInterview'.repeat(4);
  const appearance = content.appearances[0]!;
  appearance.url = 'https://example.invalid/event';
  appearance.year = '2019–2026';
  appearance.format =
    'Online convention panel and live audience questions and answers';
  content.appearances[1]!.title = 'TheGamingCommunityCharityLivestream';
  await page.route('**/api/v2/pages/' + content.page.id + '/', (route) =>
    route.fulfill({ json: content }),
  );
  await page.goto('/press');
  await stablePage(page);
  const banner = page.locator('article').first();
  const link = page.getByRole('link', { name: appearance.title, exact: true });
  await expect(banner.getByText(hero.category, { exact: true })).toBeVisible();
  await expect(link).toHaveAttribute('href', appearance.url);
  /* oxlint-disable no-await-in-loop -- Test geometry and pointer targets after each resize. */
  for (const width of [320, 768, 1024, 1240, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    const clipping = await page.locator('article').evaluateAll((cards) =>
      cards.flatMap((item) => {
        const box = item.getBoundingClientRect();
        return [...item.querySelectorAll('h2, p, span')]
          .filter((text) => {
            const rect = text.getBoundingClientRect();
            return (
              rect.top < box.top ||
              rect.bottom > box.bottom ||
              rect.left < box.left ||
              rect.right > box.right ||
              text.scrollWidth > text.clientWidth + 1
            );
          })
          .map((text) => text.textContent);
      }),
    );
    expect(clipping, 'Clipped Press text at ' + width).toEqual([]);
    await link.click({ trial: true });
    expect(
      await link.evaluate((node) => {
        const title = node.getBoundingClientRect();
        const format = node.nextElementSibling!.getBoundingClientRect();
        return (
          title.width > 0 &&
          (title.right <= format.left || title.bottom <= format.top) &&
          document.documentElement.scrollWidth <= innerWidth
        );
      }),
      'Appearance layout at ' + width,
    ).toBe(true);
  }
  /* oxlint-enable no-await-in-loop */
  await banner.getByRole('button').click();
  await expect(page.getByText('Category', { exact: true })).toBeVisible();
  await expect(page.getByText(hero.category, { exact: true })).toBeVisible();
});

it('keeps long stream and clip links inside their own cards', async ({
  page,
}) => {
  const content = await aggregate(page, 'streaming');
  if (!('clips' in content)) throw new Error('Expected streaming content');
  for (const row of [
    ...content.clips,
    ...content.entries.filter((entry) => !entry.is_featured),
  ]) {
    row.eyebrow = '@TheLegendOfZeldaTearsOfTheKingdom';
    row.category = 'SuperMarioWorldRandomizer'.repeat(3);
    row.action!.label =
      'twitch.tv/elspeth/clip/' + 'TheLegendOfZeldaTearsOfTheKingdom'.repeat(3);
  }
  await page.route('**/api/v2/pages/' + content.page.id + '/', (route) =>
    route.fulfill({ json: content }),
  );
  await page.goto('/streaming');
  await stablePage(page);
  await expect(
    page.getByRole('heading', { name: 'Featured stream', exact: true }),
  ).toBeVisible();
  const links = page.locator(
    'section:is([aria-label="Recent streams"],[aria-label="Clips"]) article a',
  );
  await expect(links).toHaveCount(5);
  /* oxlint-disable no-await-in-loop -- Each hit test needs its card in the current viewport. */
  for (const width of [320, 768, 1240, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    expect(await linksStayInCards(links), 'Link hit targets at ' + width).toBe(
      true,
    );
  }
  /* oxlint-enable no-await-in-loop */
});

it('shows the entire featured stream summary without a detail view', async ({
  page,
}) => {
  const streaming = await aggregate(page, 'streaming');
  const summary =
    'Joining the push toward one million subscribers. Catch the full collaboration and Q&A over on Twitch.';
  if ('clips' in streaming)
    streaming.entries.find((row) => row.is_featured)!.description = summary;
  await page.route('**/api/v2/pages/' + streaming.page.id + '/', (route) =>
    route.fulfill({ json: streaming }),
  );
  await page.setViewportSize({ width: 768, height: 960 });
  await page.goto('/streaming');
  await stablePage(page);
  const text = page.getByText(summary, { exact: true });
  expect(
    await text.evaluate(
      (node) =>
        node.scrollWidth <= node.clientWidth + 1 &&
        node.getBoundingClientRect().bottom <=
          node.closest('article')!.getBoundingClientRect().bottom,
    ),
  ).toBe(true);
});

it('opens the last role at the top on small screens and returns to it after Back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const content = await aggregate(page, 'voiceover');
  const heading = content.copy.find((block) => block.section === 'roles')!;
  heading.value = 'CryptOfTheNecroDancerAndCadenceOfHyrule';
  await page.route('**/api/v2/pages/' + content.page.id + '/', (route) =>
    route.fulfill({ json: content }),
  );
  await page.goto('/voiceover');
  await stablePage(page);
  const trigger = page.getByRole('button', { name: 'Open Major Enatsu' });
  const close = page.getByRole('button', { name: 'Close detail' });
  await trigger.click();
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByText(heading.value + ' · Selected', { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await close.click();
  await expect(trigger).toBeFocused();
  await page.goBack();
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toBeInViewport();
});
