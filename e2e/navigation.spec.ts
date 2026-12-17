import { it, expect, login, stablePage } from './fixtures.ts';

it('abandons the login form when leaving through a site link', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel(/^Username/).fill('e2e-editor');
  await page.getByLabel(/^Password/).fill('e2e-only-password');
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Music' })
    .click();
  await expect(page).toHaveURL('/music');
  await stablePage(page);
  await page.goBack();
  await expect(page.getByLabel(/^Password/)).toHaveValue('');
  await expect(page.getByLabel(/^Username/)).toHaveValue('');
});

it('keeps a draft after declining Back, then allows deliberate discard and Forward', async ({
  page,
}) => {
  await login(page, false, '/cms/music');
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Voiceover' })
    .click();
  const settings = page.getByRole('button', {
    name: 'Page settings',
    exact: true,
  });
  await expect(page).toHaveURL('/cms/voiceover');
  await settings.click();
  const title = page.getByRole('dialog').getByLabel(/^Navigation title/);
  await title.fill('Unpublished change');
  const decline = page.waitForEvent('dialog').then(async (dialog) => {
    await dialog.dismiss();
    expect(dialog.message()).toContain('Discard unpublished changes');
  });
  await Promise.all([decline, page.evaluate(() => history.back())]);
  await expect(page).toHaveURL('/cms/voiceover');
  await expect(title).toHaveValue('Unpublished change');
  page.once('dialog', (dialog) => dialog.accept());
  await page.goBack();
  await expect(page).toHaveURL('/cms/music');
  await expect(title).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL('/cms/voiceover');
  await settings.click();
  await expect(title).toHaveValue('Voiceover');
});

it('closes the mobile menu before focus moves behind it and when history changes', async ({
  page,
  browserName,
}) => {
  await login(page, false, '/cms/music');
  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = page.getByRole('button', { name: 'Open navigation' });
  const menu = page.getByRole('navigation', { name: 'Mobile navigation' });
  await toggle.click();
  await menu.getByRole('link', { name: 'Voiceover' }).click();
  await expect(page).toHaveURL('/cms/voiceover');
  await toggle.click();
  await menu.getByRole('link').last().focus();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(menu).toBeHidden();
  await expect(
    page.getByRole('link', { name: 'View public page' }),
  ).toBeFocused();
  await toggle.click();
  await page.goBack();
  await expect(page).toHaveURL('/cms/music');
  await expect(menu).toBeHidden();
});
