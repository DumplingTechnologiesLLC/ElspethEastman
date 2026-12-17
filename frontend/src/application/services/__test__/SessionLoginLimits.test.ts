import { describe, expect, it, vi } from 'vitest';
import { fakeNotifications, fixturePorts } from '../../../../../test/fakes';
import { SessionService } from '../SessionService';

describe('session login throttling', () => {
  it.each([
    [429, 'Please wait 30 seconds before trying again.'],
    [503, 'Sign-in is temporarily unavailable. Please try again later.'],
    [429, undefined],
  ])('shows retry guidance for a %s response', async (status, detail) => {
    const ports = fixturePorts();
    const notifications = fakeNotifications();
    const service = new SessionService(
      ports.http,
      ports.tokens,
      ports.navigation,
      notifications,
      ports.clock,
    );
    vi.mocked(ports.http.request).mockResolvedValueOnce({
      status,
      data: { detail },
    });
    service.change('username', 'editor');
    service.change('password', 'password');

    await service.login();

    expect(notifications.show).toHaveBeenCalledWith({
      title: 'Sign-in unavailable',
      content:
        detail ?? 'Please wait a few minutes before trying to sign in again.',
      flavor: 'error',
    });
    expect(service.getSnapshot()).toMatchObject({
      authenticated: false,
      username: 'editor',
      submitting: false,
    });
  });
});
