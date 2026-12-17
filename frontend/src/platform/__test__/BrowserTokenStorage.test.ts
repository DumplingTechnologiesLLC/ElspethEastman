import { expect, it, vi } from 'vitest';
import { BrowserTokenStorage } from '../BrowserTokenStorage';

it('tracks each local credential write and external credential changes', () => {
  window.sessionStorage.clear();
  const tokens = new BrowserTokenStorage(window, 'review-token');
  expect(tokens.revision()).toBe(0);
  tokens.write('first');
  expect(tokens.read()).toBe('first');
  expect(tokens.revision()).toBe(1);
  tokens.write('first');
  expect(tokens.revision()).toBe(2);
  window.sessionStorage.setItem('review-token', 'external');
  expect(tokens.revision()).toBe(3);
  expect(tokens.read()).toBe('external');
  tokens.write(null);
  expect(tokens.read()).toBeNull();
  expect(tokens.revision()).toBe(4);
  const changed = vi.fn();
  const stop = tokens.listen(changed);
  window.dispatchEvent(new StorageEvent('storage'));
  expect(changed).toHaveBeenCalledOnce();
  stop();
  window.dispatchEvent(new StorageEvent('storage'));
  expect(changed).toHaveBeenCalledOnce();
});

it('keeps blocked storage local to the document and forgets credentials on logout', () => {
  const blocked = {
    get sessionStorage(): Storage {
      throw new DOMException('Blocked', 'SecurityError');
    },
  } as Window;
  const tokens = new BrowserTokenStorage(blocked, 'token');
  expect(tokens.read()).toBeNull();
  tokens.write('first');
  expect(tokens.read()).toBe('first');
  expect(new BrowserTokenStorage(blocked, 'token').read()).toBeNull();
  tokens.write(null);
  expect(tokens.read()).toBeNull();
  expect(tokens.revision()).toBe(2);
});

it('removes obsolete credentials when the store fills and can persist again later', () => {
  const tokens = new BrowserTokenStorage(window, 'limited');
  tokens.write('old');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  try {
    tokens.write('new');
    expect(tokens.read()).toBe('new');
    expect(window.sessionStorage.getItem('limited')).toBeNull();
    tokens.write('saved');
    expect(window.sessionStorage.getItem('limited')).toBe('saved');
    expect(tokens.read()).toBe('saved');
    tokens.write(null);
  } finally {
    vi.restoreAllMocks();
  }
});
