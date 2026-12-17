import { expect, it, vi } from 'vitest';
import { BrowserNavigation } from '../BrowserNavigation';

const visit = (position: number, path: string) => {
  history.replaceState({ portfolioIndex: position }, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

it('starts a new page at the top and preserves detail, fragment and history scroll', () => {
  history.replaceState(null, '', '/bio');
  const navigation = new BrowserNavigation(window);
  const stop = navigation.listen(vi.fn());
  navigation.go('/music');
  expect(window.scrollTo).toHaveBeenCalledWith({
    top: 0,
    left: 0,
    behavior: 'instant',
  });
  navigation.go('/music?release=1');
  navigation.go('/bio#chapters');
  visit(1, '/music');
  navigation.replace('/music?release=2');
  navigation.setPendingEdit('saving');
  navigation.go('/bio');
  expect(window.scrollTo).toHaveBeenCalledTimes(1);
  stop();
});

it('keeps the original index and draft when a traversal is declined, including hash changes', () => {
  history.replaceState({ portfolioIndex: 3 }, '', '/cms/music');
  const navigation = new BrowserNavigation(window);
  const changed = vi.fn();
  const stop = navigation.listen(changed);
  const second = navigation.listen(vi.fn());
  second();
  const go = vi.spyOn(history, 'go').mockImplementation(() => {});
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  navigation.go('/cms/voiceover');
  navigation.setPendingEdit('dirty');
  navigation.setPendingEdit('dirty');
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  visit(2, '/cms#content');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(go).toHaveBeenCalledWith(2);
  visit(4, '/cms/voiceover');
  expect(changed).toHaveBeenCalledTimes(1);
  expect(confirm).toHaveBeenCalledTimes(1);
  visit(2, '/cms#content');
  expect(changed).toHaveBeenCalledTimes(2);
  navigation.setPendingEdit(null);
  history.replaceState(null, '', '/cms#links');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  expect(history.state.portfolioIndex).toBe(3);
  expect(changed).toHaveBeenCalledTimes(3);
  stop();
});

it('protects application links and lets mandatory redirects and in-page selections through', () => {
  history.replaceState(null, '', '/cms');
  const navigation = new BrowserNavigation(window);
  const stop = navigation.listen(vi.fn());
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  navigation.setPendingEdit('dirty');
  navigation.go('/cms#details');
  expect(navigation.location()).toBe('/cms#details');
  navigation.go('/cms/music');
  expect(navigation.location()).toBe('/cms#details');
  navigation.go('/cms/music');
  expect(navigation.location()).toBe('/cms/music');
  navigation.setPendingEdit('saving');
  navigation.go('/press');
  expect(navigation.location()).toBe('/cms/music');
  navigation.replace('/login');
  expect(navigation.location()).toBe('/login');
  expect(confirm).toHaveBeenCalledTimes(2);
  stop();
  expect(
    window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  ).toBe(true);
});
