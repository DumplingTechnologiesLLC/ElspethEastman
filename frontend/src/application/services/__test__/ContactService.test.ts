import { BrowserHttp } from '../../../platform/BrowserHttp';
import { createServiceContainer } from '../../../composition/createServiceContainer';
import { describe, expect, it, vi } from 'vitest';
import { fixturePorts } from '../../../../../test/fakes';
import { ContactService } from '../ContactService';

describe('contact submission limits', () => {
  it.each([
    [429, 'Too many messages have been submitted. Please try again later.'],
    [413, 'The contact form is too large. Please shorten your message.'],
    [
      503,
      'The contact form is temporarily unavailable. Please try again later.',
    ],
  ])(
    'shows a useful message and retains the draft on %s',
    async (status, content) => {
      const draft = {
        name: 'Visitor',
        email: 'visitor@example.invalid',
        message: 'Hello',
      };
      const request = vi.fn().mockResolvedValue({ status, data: null });
      const show = vi.fn();
      const service = new ContactService(
        { request },
        { show },
        fixturePorts().identifiers,
      );
      service.change('name', draft.name);
      service.change('email', draft.email);
      service.change('message', draft.message);

      await service.submit();

      expect(show).toHaveBeenCalledWith({
        title: 'Could not send message',
        content,
        flavor: 'error',
      });
      expect(service.getSnapshot()).toMatchObject({ draft, submitting: false });
    },
  );
});

describe('contact delivery confirmations', () => {
  it.each([null, 200, 202, 409, 500, 502])(
    'retains the draft and reports an unconfirmed %s response',
    async (status) => {
      const request = vi
        .fn()
        .mockResolvedValue({ status, data: { detail: 'Unexpected reply' } });
      const show = vi.fn();
      const service = new ContactService(
        { request },
        { show },
        fixturePorts().identifiers,
      );
      service.change('name', 'Visitor');
      service.change('email', 'visitor@example.invalid');
      service.change('message', 'Keep this draft');
      await service.submit();
      expect(service.getSnapshot()).toMatchObject({
        submitting: false,
        draft: { message: 'Keep this draft' },
      });
      expect(show).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          title: 'Delivery unconfirmed',
          flavor: 'error',
        }),
      );
    },
  );

  it('keeps one key for retries, replacing it when the message changes or delivery succeeds', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ status: 200, data: null })
      .mockResolvedValueOnce({ status: 202, data: {} })
      .mockResolvedValue({ status: 200, data: { message: 'Success' } });
    const service = new ContactService(
      { request },
      { show: vi.fn() },
      fixturePorts().identifiers,
    );
    function fill() {
      service.change('name', 'Visitor');
      service.change('email', 'visitor@example.invalid');
      service.change('message', 'First');
    }
    fill();
    await service.submit();
    expect(service.getSnapshot().draft.message).toBe('First');
    service.change('message', 'First');
    await service.submit();
    service.change('message', 'Revised');
    await service.submit();
    expect(service.getSnapshot().draft.message).toBe('');
    fill();
    await service.submit();
    const keys = request.mock.calls.map((call) => call[3].idempotencyKey);
    expect(keys[1]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(3);
  });
});

it('unlocks a stalled submission and reuses its key with a fresh timeout on retry', async () => {
  const ports = fixturePorts();
  const aborted = new AbortController();
  aborted.abort();
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValueOnce(aborted.signal);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (_url, init) => {
      init?.signal?.throwIfAborted();
      return Response.json({ message: 'Success' });
    });
  try {
    const http = new BrowserHttp(fetcher, () => 'csrftoken=csrf', ports.tokens);
    const { contact, dispose } = createServiceContainer({
      ...ports,
      http,
      digestFile: (file) => file.text(),
    });
    contact.change('name', 'Visitor');
    contact.change('email', 'visitor@example.invalid');
    contact.change('message', 'Waiting');
    await contact.submit();
    expect(contact.getSnapshot()).toMatchObject({
      submitting: false,
      draft: { message: 'Waiting' },
    });
    await contact.submit();
    expect(timeout.mock.calls).toEqual([[15_000], [15_000]]);
    expect(fetcher.mock.calls[0]![1]!.headers).toEqual(
      fetcher.mock.calls[1]![1]!.headers,
    );
    expect(fetcher.mock.calls[0]![1]!.headers).toHaveProperty(
      'Idempotency-Key',
    );
    expect(contact.getSnapshot().draft.message).toBe('');
    dispose();
  } finally {
    timeout.mockRestore();
  }
});
