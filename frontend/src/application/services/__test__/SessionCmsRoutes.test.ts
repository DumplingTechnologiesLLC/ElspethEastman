import { expect, it } from 'vitest';
import { fakeNotifications, fixturePorts } from '../../../../../test/fakes';
import { SessionService } from '../SessionService';

it.each([
  ['/cms-news?returnTo=/cms#latest', null],
  ['/%63ms-news', null],
  ['/cms%2Fpress', null],
  [
    '/%63ms/%70ress?tab=pages#top',
    '/login?returnTo=%2F%2563ms%2F%2570ress%3Ftab%3Dpages%23top',
  ],
  ['/cmsnews#/cms', null],
  ['/press?next=/cms/press', null],
  ['/cms', '/login?returnTo=%2Fcms'],
  ['/cms?tab=pages#top', '/login?returnTo=%2Fcms%3Ftab%3Dpages%23top'],
  ['/cms/?tab=pages', '/login?returnTo=%2Fcms%2F%3Ftab%3Dpages'],
  [
    '/cms/press?entry=00000000-0000-4000-8000-00000000000c#coverage',
    '/login?returnTo=%2Fcms%2Fpress%3Fentry%3D00000000-0000-4000-8000-00000000000c%23coverage',
  ],
])(
  'routes an anonymous visit to %s without a session request',
  (path, redirect) => {
    const ports = fixturePorts();
    ports.navigation.go(path);
    const session = new SessionService(
      ports.http,
      ports.tokens,
      ports.navigation,
      fakeNotifications(),
      ports.clock,
    );

    const stop = session.start();

    expect(ports.http.request).not.toHaveBeenCalled();
    expect(ports.navigation.location()).toBe(redirect ?? path);
    expect(session.getSnapshot().authenticated).toBe(false);
    stop();
  },
);
