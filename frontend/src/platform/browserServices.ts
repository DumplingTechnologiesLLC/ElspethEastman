import { BrowserIdentifiers } from './BrowserIdentifiers';
import { createServiceContainer } from '../composition/createServiceContainer';

import type { Clock } from '../domain/ports/Clock';
import { BrowserNavigation } from './BrowserNavigation';
import { BrowserTabStorage } from './BrowserTabStorage';
import { BrowserTokenStorage } from './BrowserTokenStorage';
import { BrowserHttp } from './BrowserHttp';
export const tokenKey = 'ElspethEastmanAuthToken';
/** Browser effects are bound here so domain services also run without a DOM. */
export function browserServices(browser: Window) {
  const tokens = new BrowserTokenStorage(browser, tokenKey);
  const navigation = new BrowserNavigation(browser);
  const clock: Clock = {
    now: () => Date.now(),
    later: (callback, milliseconds) => {
      const id = browser.setTimeout(callback, milliseconds);
      return () => browser.clearTimeout(id);
    },
  };
  const limit = Number(
    browser.document.querySelector<HTMLMetaElement>(
      'meta[name="media-upload-max-bytes"]',
    )?.content,
  );
  return createServiceContainer({
    draftStorage: new BrowserTabStorage(browser),
    digestFile: async (file) => {
      const digest = await browser.crypto.subtle.digest(
        'SHA-256',
        await file.arrayBuffer(),
      );
      return new Uint8Array(digest).join(',');
    },
    maxUploadBytes:
      Number.isSafeInteger(limit) && limit > 0 ? limit : undefined,
    http: new BrowserHttp(
      browser.fetch.bind(browser),
      () => browser.document.cookie,
      tokens,
    ),
    tokens,
    identifiers: new BrowserIdentifiers(browser.crypto),
    navigation,
    clock,
    confirm: () =>
      browser.confirm(
        'Are you sure you want to delete this item? This action cannot be undone.',
      ),
  });
}
