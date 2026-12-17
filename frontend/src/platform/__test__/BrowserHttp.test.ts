import { it, expect, vi } from 'vitest';
import { BrowserHttp, cookie } from '../BrowserHttp';
import { fixturePorts } from '../../../../test/fakes';
it('extracts and decodes an exact cookie key', () => {
  expect(cookie('other=bad; csrftoken=hello%20world', 'csrftoken')).toBe(
    'hello world',
  );
  expect(cookie('prefixcsrftoken=bad', 'csrftoken')).toBeNull();
});
it('bounds public content reads and creates a fresh abort signal for a manual retry', async () => {
  const aborted = new AbortController();
  aborted.abort();
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValueOnce(aborted.signal);
  try {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async (_url, init) => {
        init?.signal?.throwIfAborted();
        return Response.json({ pages: [] });
      });
    const http = new BrowserHttp(fetcher, () => '', fixturePorts().tokens);
    const read = () =>
      http.request('/api/v2/site/', 'GET', undefined, false, 'content');
    expect(await read()).toEqual({ status: null, data: null });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(await read()).toEqual({ status: 200, data: { pages: [] } });
    expect(timeout).toHaveBeenCalledTimes(2);
  } finally {
    timeout.mockRestore();
  }
});

it('uses public GET requests and normalizes failed responses', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }))
    .mockResolvedValueOnce(new Response('failure', { status: 500 }))
    .mockRejectedValueOnce(new TypeError('Network'))
    .mockResolvedValueOnce(new Response('not json', { status: 200 }));
  const service = new BrowserHttp(fetcher, () => '', fixturePorts().tokens);
  expect(await service.request('/api')).toEqual({
    status: 200,
    data: { ok: true },
  });
  expect(fetcher).toHaveBeenCalledWith('/api', undefined);
  for (let i = 0; i < 3; i++)
    // oxlint-disable-next-line no-await-in-loop -- Consume the queued responses in order.
    expect(await service.request('/api')).toEqual({ status: null, data: null });
});
it('omits authorization when a protected request has no stored token', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const http = new BrowserHttp(
    fetcher,
    () => 'csrftoken=csrf',
    fixturePorts().tokens,
  );
  await http.request('/api/v2/session/', 'POST', undefined, true);
  expect(fetcher.mock.calls[0]![1]?.headers).not.toHaveProperty(
    'Authorization',
  );
});
it('sends csrf, credentials and token only when requested', async () => {
  const ports = fixturePorts();
  ports.tokens.write('abc');
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response('{}', { status: 200 }));
  const service = new BrowserHttp(
    fetcher,
    () => 'csrftoken=csrf',
    ports.tokens,
  );
  await service.request('/api/v2/contact/', 'POST', { name: 'Visitor' });
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/v2/contact/',
    expect.objectContaining({
      method: 'POST',
      body: '{"name":"Visitor"}',
      headers: { 'X-CSRFToken': 'csrf', 'Content-Type': 'application/json' },
    }),
  );
  await service.request(
    '/api/skills/',
    'PATCH',
    { voice_acting: 'Voice' },
    true,
  );
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/skills/',
    expect.objectContaining({
      credentials: 'same-origin',
      headers: {
        'X-CSRFToken': 'csrf',
        'Content-Type': 'application/json',
        Authorization: 'Token abc',
      },
    }),
  );
  const missingCookie = new BrowserHttp(fetcher, () => '', ports.tokens);
  await missingCookie.request('/api/v2/session/', 'POST', undefined, true);
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/v2/session/',
    expect.objectContaining({
      headers: {
        'X-CSRFToken': 'null',
        'Content-Type': 'application/json',
        Authorization: 'Token abc',
      },
    }),
  );
});
it('bootstraps a fresh Vite CSRF cookie once for concurrent writes and reuses it', async () => {
  let cookies = '';
  let release!: () => void;
  const bootstrap = new Promise<Response>((resolve) => {
    release = () => {
      cookies = 'csrftoken=dev-csrf';
      resolve(new Response('{}'));
    };
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (path) =>
      path === '/api/v2/session/' ? bootstrap : new Response('{}'),
    );
  const service = new BrowserHttp(
    fetcher,
    () => cookies,
    fixturePorts().tokens,
  );
  const first = service.request('/api/one/', 'POST', {});
  const second = service.request('/api/two/', 'PATCH', {});
  expect(fetcher).toHaveBeenCalledOnce();
  release();
  await Promise.all([first, second]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/two/',
    expect.objectContaining({
      headers: {
        'X-CSRFToken': 'dev-csrf',
        'Content-Type': 'application/json',
      },
    }),
  );
  await service.request('/api/three/', 'POST');
  expect(fetcher).toHaveBeenCalledTimes(4);
});
it('allows a failed CSRF bootstrap to retry on the next write', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValue(new Response('{}'));
  const service = new BrowserHttp(fetcher, () => '', fixturePorts().tokens);
  expect((await service.request('/api/one/', 'POST')).status).toBeNull();
  expect((await service.request('/api/one/', 'POST')).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it('uses status-only logout responses without requiring JSON bodies', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('upstream error', { status: 500 }));
  const service = new BrowserHttp(
    fetcher,
    () => 'csrftoken=csrf',
    fixturePorts().tokens,
  );
  expect(
    await service.request(
      '/api/v2/session/logout/',
      'POST',
      undefined,
      true,
      'status',
    ),
  ).toEqual({ status: 500, data: null });
});

it('preserves content API statuses including created, empty success and malformed error bodies', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('{"id":42}', { status: 201 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(
      new Response('{"detail":"Missing"}', { status: 404 }),
    )
    .mockResolvedValueOnce(new Response('upstream failed', { status: 502 }))
    .mockRejectedValueOnce(new TypeError('Offline'));
  const http = new BrowserHttp(
    fetcher,
    () => 'csrftoken=csrf',
    fixturePorts().tokens,
  );
  expect(
    await http.request('/api/v2/pages/copy/', 'POST', {}, true, 'content'),
  ).toEqual({ status: 201, data: { id: 42 } });
  expect(
    await http.request(
      '/api/v2/pages/copy/',
      'DELETE',
      undefined,
      true,
      'content',
    ),
  ).toEqual({ status: 204, data: null });
  expect(
    await http.request(
      '/api/v2/pages/00000000-0000-4000-8000-00000000002a/',
      'GET',
      undefined,
      false,
      'content',
    ),
  ).toEqual({ status: 404, data: { detail: 'Missing' } });
  expect(
    await http.request(
      '/api/v2/pages/00000000-0000-4000-8000-00000000002a/',
      'GET',
      undefined,
      false,
      'content',
    ),
  ).toEqual({ status: 502, data: null });
  expect(
    await http.request(
      '/api/v2/pages/00000000-0000-4000-8000-00000000002a/',
      'GET',
      undefined,
      false,
      'content',
    ),
  ).toEqual({ status: null, data: null });
});

it('lets the browser set the multipart boundary while retaining auth and CSRF headers', async () => {
  const ports = fixturePorts();
  ports.tokens.write('editor');
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response('{"id":42}', { status: 201 }));
  const http = new BrowserHttp(fetcher, () => 'csrftoken=csrf', ports.tokens);
  const body = new FormData();
  body.append(
    'file',
    new File(['image'], 'portrait.png', { type: 'image/png' }),
  );
  await http.request('/api/v2/media/assets/', 'POST', body, true, 'content');
  expect(fetcher).toHaveBeenCalledWith('/api/v2/media/assets/', {
    method: 'POST',
    cache: 'no-cache',
    signal: expect.any(AbortSignal),
    credentials: 'same-origin',
    body,
    headers: { 'X-CSRFToken': 'csrf', Authorization: 'Token editor' },
  });
});

it('binds a write to its original credential before CSRF bootstrap completes', async () => {
  const { tokens } = fixturePorts();
  tokens.write('old-token');
  let release!: () => void;
  const bootstrap = new Promise<Response>((resolve) => {
    release = () => resolve(new Response('{}'));
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (path) =>
      path === '/api/v2/session/' ? bootstrap : new Response('{}'),
    );
  const http = new BrowserHttp(fetcher, () => '', tokens);
  const pending = http.request(
    '/api/v2/pages/copy/',
    'PATCH',
    {},
    true,
    'content',
  );
  tokens.write('new-token');
  release();
  await pending;
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/v2/pages/copy/',
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Token old-token' }),
    }),
  );
});

it('preserves status-mode GET success and legacy transport failure behavior', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('{}'))
    .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }));
  const http = new BrowserHttp(fetcher, () => '', fixturePorts().tokens);
  expect(
    await http.request('/status', 'GET', undefined, false, 'status'),
  ).toEqual({ status: 200, data: null });
  expect(
    await http.request('/status', 'GET', undefined, false, 'status'),
  ).toEqual({ status: null, data: null });
});

it('sends the operation key on multipart POST and a quoted snapshot on bodyless DELETE', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(null, { status: 204 }));
  const http = new BrowserHttp(
    fetcher,
    () => 'csrftoken=token',
    fixturePorts().tokens,
  );
  const body = new FormData();
  await http.request('/upload/', 'POST', body, true, 'content', {
    idempotencyKey: 'attempt',
  });
  const upload = fetcher.mock.lastCall![1]!;
  expect(upload.headers).toMatchObject({ 'Idempotency-Key': 'attempt' });
  expect(upload.headers).not.toHaveProperty('Content-Type');
  expect(upload.body).toBe(body);
  await http.request('/item/', 'DELETE', undefined, true, 'content', {
    expectedRevision: 'original',
  });
  const deletion = fetcher.mock.lastCall![1]!;
  expect(deletion.headers).toMatchObject({ 'If-Match': '"original"' });
  expect(deletion.body).toBeUndefined();
});

it('bounds CSRF bootstrap, ordinary CMS writes and uploads with fresh signals', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  try {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async (_url, init) => {
        init?.signal?.throwIfAborted();
        return Response.json({});
      });
    const http = new BrowserHttp(fetcher, () => '', fixturePorts().tokens);
    const stopped = new AbortController();
    stopped.abort();
    timeout.mockReturnValueOnce(stopped.signal);
    const patch = () =>
      http.request('/api/v2/pages/copy/', 'PATCH', {}, true, 'content');
    expect(await patch()).toEqual({ status: null, data: null });
    expect(fetcher).toHaveBeenCalledOnce();
    timeout
      .mockReturnValueOnce(new AbortController().signal)
      .mockReturnValueOnce(stopped.signal);
    expect(await patch()).toEqual({ status: null, data: null });
    expect((await patch()).status).toBe(200);
    await http.request(
      '/api/v2/media/assets/',
      'POST',
      new FormData(),
      true,
      'content',
    );
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([
      15000, 15000, 15000, 15000, 15000, 15000, 60000,
    ]);
    expect(fetcher.mock.calls[4]![1]!.signal).not.toBe(stopped.signal);
  } finally {
    timeout.mockRestore();
  }
});

it('loads public content without access to cookies', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const service = new BrowserHttp(
    fetcher,
    () => {
      throw new DOMException('Blocked', 'SecurityError');
    },
    fixturePorts().tokens,
  );
  expect(
    await service.request('/api/v2/site/', 'GET', undefined, false, 'content'),
  ).toEqual({ status: 200, data: {} });
});

it.each([
  '/api/v2/session/login/',
  '/api/v2/session/logout/',
  '/api/v2/contact/',
])('bounds a stalled form submission to %s', async (path) => {
  const controller = new AbortController();
  controller.abort();
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(controller.signal);
  try {
    const fetcher = vi.fn<typeof fetch>(async (_, init) => {
      init?.signal?.throwIfAborted();
      return new Response('{}');
    });
    const service = new BrowserHttp(
      fetcher,
      () => 'csrftoken=csrf',
      fixturePorts().tokens,
    );
    expect(await service.request(path, 'POST')).toEqual({
      status: null,
      data: null,
    });
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(fetcher).toHaveBeenCalledOnce();
  } finally {
    timeout.mockRestore();
  }
});
