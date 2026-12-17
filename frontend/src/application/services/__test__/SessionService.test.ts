import { expect, it, vi } from 'vitest';
import { fakeNotifications, fixturePorts } from '../../../../../test/fakes';
import { SessionService } from '../SessionService';

const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

it.each([false, true])(
  'preserves deep CMS return paths during validation (token %s)',
  async (authenticated) => {
    const ports = fixturePorts();
    ports.navigation.go(
      '/cms/press?entry=00000000-0000-4000-8000-00000000000c#coverage',
    );
    if (authenticated) ports.tokens.write('expired');
    vi.mocked(ports.http.request).mockResolvedValue({
      status: 200,
      data: { isAuthenticated: false },
    });
    const session = new SessionService(
      ports.http,
      ports.tokens,
      ports.navigation,
      fakeNotifications(),
      ports.clock,
    );
    const stop = session.start();
    await tick();
    expect(ports.navigation.replace).toHaveBeenCalledWith(
      '/login?returnTo=%2Fcms%2Fpress%3Fentry%3D00000000-0000-4000-8000-00000000000c%23coverage',
    );
    expect(ports.tokens.read()).toBeNull();
    expect(ports.http.request).toHaveBeenCalledTimes(authenticated ? 1 : 0);
    stop();
  },
);

it('clears credentials on explicit expiry and retains the CMS return location once', async () => {
  const ports = fixturePorts();
  ports.tokens.write('editor');
  ports.navigation.go(
    '/cms/press?entry=00000000-0000-4000-8000-00000000000c#coverage',
  );
  vi.mocked(ports.http.request).mockResolvedValueOnce({
    status: 200,
    data: { isAuthenticated: true, editorId: 'editor' },
  });
  const alerts = fakeNotifications();
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    alerts,
    ports.clock,
  );
  const stop = session.start();
  await tick();
  session.change('username', 'Editor');
  session.change('password', 'Password');
  session.expire(session.getSnapshot().path);
  expect(session.getSnapshot()).toMatchObject({
    username: '',
    password: '',
    errors: {},
  });
  await tick();
  expect(ports.tokens.read()).toBeNull();
  expect(session.getSnapshot().authenticated).toBe(false);
  expect(ports.navigation.replace).toHaveBeenCalledWith(
    '/login?returnTo=%2Fcms%2Fpress%3Fentry%3D00000000-0000-4000-8000-00000000000c%23coverage',
  );
  expect(alerts.show).toHaveBeenCalledOnce();
  session.expire('/cms/press');
  expect(alerts.show).toHaveBeenCalledOnce();
  stop();
});

it('records a safe return location even when no browser token exists', () => {
  const ports = fixturePorts();
  ports.navigation.go('/cms');
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  session.expire('https://evil.invalid/cms');
  expect(ports.navigation.replace).toHaveBeenCalledWith(
    '/login?returnTo=%2Fcms',
  );
});

it.each([
  '/cms-credits',
  '/cms2',
  '/press?next=/cms#fragment',
  '/login?returnTo=%2Fcms',
])(
  'clears a revoked token silently and leaves %s accessible to guests',
  async (path) => {
    const ports = fixturePorts();
    ports.navigation.go(path);
    ports.tokens.write('expired');
    const alerts = fakeNotifications();
    const session = new SessionService(
      ports.http,
      ports.tokens,
      ports.navigation,
      alerts,
      ports.clock,
    );
    const stop = session.start();
    await tick();
    expect(ports.tokens.read()).toBeNull();
    expect(session.getSnapshot().authenticated).toBe(false);
    ports.storageChanged();
    await tick();
    expect(ports.navigation.replace).not.toHaveBeenCalled();
    expect(alerts.show).not.toHaveBeenCalled();
    stop();
  },
);

it('returns to the selected CMS item after successful login', async () => {
  const ports = fixturePorts();
  ports.navigation.go(
    '/login?returnTo=%2Fcms%2Fvoiceover%3Frole%3D00000000-0000-4000-8000-000000000004',
  );
  vi.mocked(ports.http.request).mockResolvedValueOnce({
    status: 200,
    data: { token: 'editor' },
  });
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  session.change('username', 'Editor');
  session.change('password', 'Password');
  await session.login();
  expect(ports.pending).toHaveLength(0);
  expect(ports.navigation.go).toHaveBeenLastCalledWith(
    '/cms/voiceover?role=00000000-0000-4000-8000-000000000004',
  );
});

it.each([200, 400])(
  'handles a missing login response body with status %s',
  async (status) => {
    const ports = fixturePorts();
    vi.mocked(ports.http.request).mockResolvedValue({ status, data: null });
    const session = new SessionService(
      ports.http,
      ports.tokens,
      ports.navigation,
      fakeNotifications(),
      ports.clock,
    );
    session.change('username', 'Editor');
    session.change('password', 'Password');
    await session.login();
    expect(session.getSnapshot().authenticated).toBe(false);
    expect(session.getSnapshot().submitting).toBe(false);
    expect(ports.tokens.read()).toBeNull();
  },
);

it('ignores stale validation responses after expiry and after unsubscribing', async () => {
  const ports = fixturePorts();
  ports.tokens.write('editor');
  let release!: () => void;
  vi.mocked(ports.http.request).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            status: 200,
            data: { isAuthenticated: true, editorId: 'editor' },
          });
      }),
  );
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  const stop = session.start();
  session.expire('/cms/voiceover');
  stop();
  release();
  await tick();
  expect(session.getSnapshot().authenticated).toBe(false);
  expect(ports.tokens.read()).toBeNull();
});

it('ignores query-only changes during validation and prevents duplicate login requests', async () => {
  const ports = fixturePorts();
  ports.tokens.write('editor');
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  const stop = session.start();
  await tick();
  session.navigate('/?role=00000000-0000-4000-8000-000000000004');
  expect(ports.http.request).toHaveBeenCalledOnce();
  let release!: () => void;
  vi.mocked(ports.http.request).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ status: 400, data: null });
      }),
  );
  session.change('username', 'Editor');
  session.change('password', 'Password');
  const pending = session.login();
  await session.login();
  expect(ports.http.request).toHaveBeenCalledTimes(2);
  release();
  await pending;
  expect(session.getSnapshot().submitting).toBe(false);
  stop();
});

it('ignores expiry and validation belonging to a replaced credential', async () => {
  const ports = fixturePorts();
  ports.tokens.write('old-token');
  let release!: () => void;
  vi.mocked(ports.http.request).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ status: 403, data: null });
      }),
  );
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  const oldRevision = session.revision();
  const stop = session.start();
  ports.tokens.write('new-token');
  session.expire('/cms/press', oldRevision);
  release();
  await tick();
  expect(ports.tokens.read()).toBe('new-token');
  expect(session.getSnapshot().authenticated).toBe(true);
  expect(ports.navigation.replace).not.toHaveBeenCalled();
  session.expire('/cms/press', session.revision());
  expect(ports.tokens.read()).toBeNull();
  stop();
});

it('does not clear a newer credential when an older logout completes', async () => {
  const ports = fixturePorts();
  ports.tokens.write('old-token');
  let release!: () => void;
  vi.mocked(ports.http.request).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ status: 200, data: null });
      }),
  );
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  const pending = session.logout();
  ports.tokens.write('new-token');
  release();
  await pending;
  expect(ports.tokens.read()).toBe('new-token');
  expect(session.getSnapshot().authenticated).toBe(true);
  expect(ports.navigation.go).not.toHaveBeenCalled();
});

it('handles anonymous navigation locally and validates a successful login exactly once', async () => {
  const ports = fixturePorts();
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  const stop = session.start();
  session.navigate('/projects');
  session.navigate('/cms/press?tab=all#coverage');
  expect(ports.navigation.location()).toBe(
    '/login?returnTo=%2Fcms%2Fpress%3Ftab%3Dall%23coverage',
  );
  expect(ports.http.request).not.toHaveBeenCalled();
  vi.mocked(ports.http.request)
    .mockResolvedValueOnce({ status: 200, data: { token: 'editor' } })
    .mockResolvedValueOnce({
      status: 200,
      data: { isAuthenticated: true, editorId: 'editor' },
    });
  session.change('username', 'Editor');
  session.change('password', 'Password');
  await Promise.all([session.login(), session.login()]);
  await tick();
  expect(ports.navigation.location()).toBe('/cms/press?tab=all#coverage');
  expect(ports.tokens.read()).toBe('editor');
  expect(session.getSnapshot()).toMatchObject({
    authenticated: true,
    username: '',
    password: '',
    errors: {},
    submitting: false,
  });
  expect(
    vi.mocked(ports.http.request).mock.calls.map(([path]) => path),
  ).toEqual(['/api/v2/session/login/', '/api/v2/session/']);
  stop();
});

it('clears abandoned credentials and keeps a late sign-in out of a fresh attempt', async () => {
  const ports = fixturePorts();
  ports.navigation.go('/login');
  const alerts = fakeNotifications();
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    alerts,
    ports.clock,
  );
  const stop = session.start();
  session.change('username', 'Editor');
  session.change('password', 'Password');
  session.navigate('/login#content');
  expect(session.getSnapshot().password).toBe('Password');
  vi.mocked(ports.http.request).mockResolvedValueOnce({
    status: 200,
    data: { token: 'abandoned' },
  });
  const pending = session.login();
  session.navigate('/music');
  session.navigate('/login');
  expect(session.getSnapshot()).toMatchObject({
    username: '',
    password: '',
    errors: {},
    submitting: false,
  });
  session.change('username', 'New editor');
  session.change('password', 'New password');
  await pending;
  expect(ports.tokens.read()).toBeNull();
  expect(alerts.show).not.toHaveBeenCalled();
  expect(session.getSnapshot()).toMatchObject({
    path: '/login',
    password: 'New password',
    authenticated: false,
  });
  stop();
  expect(session.getSnapshot().password).toBe('');
});

it('ignores a pending login after another credential takes over', async () => {
  const ports = fixturePorts();
  const session = new SessionService(
    ports.http,
    ports.tokens,
    ports.navigation,
    fakeNotifications(),
    ports.clock,
  );
  vi.mocked(ports.http.request).mockResolvedValueOnce({
    status: 200,
    data: { token: 'stale' },
  });
  session.change('username', 'Editor');
  session.change('password', 'Password');
  const pending = session.login();
  ports.tokens.write('newer');
  await pending;
  expect(ports.tokens.read()).toBe('newer');
  expect(ports.navigation.go).not.toHaveBeenCalled();
  expect(session.getSnapshot().submitting).toBe(false);
});

it.each([
  { status: null, data: null },
  { status: 503, data: null },
  { status: 403, data: null },
  { status: 200, data: null },
  { status: 200, data: { isAuthenticated: true } },
  { status: 200, data: { isAuthenticated: true, editorId: '' } },
])(
  'keeps an inconclusive session check (%j) retryable without clearing the editor',
  async (response) => {
    const ports = fixturePorts();
    ports.tokens.write('current');
    ports.navigation.go('/cms/music');
    vi.mocked(ports.http.request)
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({
        status: 200,
        data: { isAuthenticated: true, editorId: 'editor' },
      });
    const session = new SessionService(
      ports.http,
      ports.tokens,
      ports.navigation,
      fakeNotifications(),
      ports.clock,
    );
    const stop = session.start();
    expect(session.getSnapshot().verification).toBe('checking');
    await tick();
    expect(session.getSnapshot()).toMatchObject({
      verification: 'unavailable',
      authenticated: true,
      path: '/cms/music',
    });
    expect(ports.tokens.read()).toBe('current');
    await Promise.all([session.retryValidation(), session.retryValidation()]);
    expect(ports.http.request).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot().verification).toBe('verified');
    stop();
  },
);
