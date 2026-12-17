import {
  cases,
  action,
  image,
  imageDTO,
} from '../../../../test/contentWriteCases';
import { expect, it, vi } from 'vitest';
import type { Http } from '../../domain/ports/Http';
import { PageKind } from '../../domain/models/Page';
import { CopyKind } from '../../domain/models/PageCopy';
import { PageCollection } from '../../domain/models/PageCollection';
import { HttpContentRepository } from '../HttpContentRepository';
import {
  aBioDTO,
  aCopyDTO,
  aCurrentItemDTO,
  aHomeDTO,
  aMediaAssetDTO,
  aMusicFeatureDTO,
  aReleaseDTO,
  aPageDTO,
  anEntryDTO,
} from '../../../../test/contentFixtures';

function fixture() {
  const request = vi.fn<Http['request']>();
  return {
    request,
    repository: new HttpContentRepository({
      request: request as Http['request'],
    }),
  };
}
it.each(cases)(
  'uses the $name collection contract and whitelists its write fields',
  async (testCase) => {
    const { request, repository } = fixture();
    request.mockResolvedValueOnce({ status: 201, data: testCase.dto });
    expect(await testCase.create(repository)).toMatchObject({
      ok: true,
      value: { id: testCase.id, pageId: testCase.pageId },
    });
    expect(request).toHaveBeenLastCalledWith(
      testCase.path,
      'POST',
      { page_id: testCase.pageId, ...testCase.body },
      true,
      'content',
    );
    request.mockResolvedValueOnce({ status: 200, data: testCase.dto });
    expect(await testCase.update(repository)).toMatchObject({
      ok: true,
      value: { id: testCase.id },
    });
    expect(request).toHaveBeenLastCalledWith(
      `${testCase.path}${testCase.id}/`,
      'PATCH',
      { ...testCase.body, revision: 'reviewed' },
      true,
      'content',
    );
    request.mockResolvedValueOnce({ status: 200, data: testCase.dto });
    await testCase.emptyUpdate(repository);
    expect(request).toHaveBeenLastCalledWith(
      `${testCase.path}${testCase.id}/`,
      'PATCH',
      { revision: 'reviewed' },
      true,
      'content',
    );
    request.mockResolvedValueOnce({ status: 204, data: null });
    expect(await testCase.remove(repository)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(request).toHaveBeenLastCalledWith(
      `${testCase.path}${testCase.id}/` +
        (testCase.name === 'entries' ? '?expected_featured=false' : ''),
      'DELETE',
      undefined,
      true,
      'content',
      { expectedRevision: 'reviewed' },
    );
  },
);

it('maps public registry and aggregate reads without attaching editor credentials', async () => {
  const { request, repository } = fixture();
  request.mockResolvedValueOnce({
    status: 200,
    data: { pages: [aPageDTO('home'), aPageDTO('voiceover')] },
  });
  expect(await repository.site()).toMatchObject({
    ok: true,
    value: [
      { id: '00000000-0000-4000-8000-000000000001', kind: PageKind.Home },
      { id: '00000000-0000-4000-8000-000000000002', kind: PageKind.Voiceover },
    ],
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/site/',
    'GET',
    undefined,
    false,
    'content',
  );
  request.mockResolvedValueOnce({ status: 200, data: aBioDTO() });
  expect(
    await repository.page('00000000-0000-4000-8000-000000000006'),
  ).toMatchObject({
    ok: true,
    value: {
      kind: PageKind.Bio,
      currentItems: [{ id: '00000000-0000-4000-8000-00000000005a' }],
    },
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/00000000-0000-4000-8000-000000000006/',
    'GET',
    undefined,
    false,
    'content',
  );
});

it('keeps metadata omission and explicit CTA clearing distinct', async () => {
  const { request, repository } = fixture();
  request.mockResolvedValue({ status: 200, data: aPageDTO('voiceover') });
  await repository.metadata('00000000-0000-4000-8000-000000000002', {
    title: { expected: 'Voiceover', value: 'Characters' },
    slug: { expected: 'voiceover', value: 'characters' },
    primaryAction: { expected: null, value: action },
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/00000000-0000-4000-8000-000000000002/',
    'PATCH',
    {
      title: 'Characters',
      expected_title: 'Voiceover',
      expected_slug: 'voiceover',
      expected_primary_action: null,
      slug: 'characters',
      primary_action: action,
    },
    true,
    'content',
  );
  await repository.metadata('00000000-0000-4000-8000-000000000002', {
    primaryAction: { value: null, expected: action },
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/00000000-0000-4000-8000-000000000002/',
    'PATCH',
    { primary_action: null, expected_primary_action: action },
    true,
    'content',
  );
  await repository.metadata('00000000-0000-4000-8000-000000000002', {});
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/00000000-0000-4000-8000-000000000002/',
    'PATCH',
    {},
    true,
    'content',
  );
});

it('uses stable keyed copy/image addresses and encodes delete queries', async () => {
  const { request, repository } = fixture();
  request.mockResolvedValue({ status: 200, data: aCopyDTO() });
  const input = {
    pageId: '00000000-0000-4000-8000-000000000001',
    key: 'intro',
    section: 'intro',
    kind: CopyKind.Body,
    value: 'Text',
    id: '00000000-0000-4000-8000-00000000001e',
    sortOrder: 4,
  };
  await repository.copy.create(input);
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/copy/',
    'POST',
    {
      page_id: '00000000-0000-4000-8000-000000000001',
      key: 'intro',
      section: 'intro',
      kind: 'body',
      value: 'Text',
    },
    true,
    'content',
  );
  await repository.copy.update({ ...input, expectedRevision: 'copy' });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/copy/',
    'PATCH',
    {
      page_id: '00000000-0000-4000-8000-000000000001',
      key: 'intro',
      revision: 'copy',
      kind: 'body',
      value: 'Text',
    },
    true,
    'content',
  );
  await repository.copy.update({
    pageId: '00000000-0000-4000-8000-000000000001',
    key: 'intro',
    expectedRevision: 'copy',
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/copy/',
    'PATCH',
    {
      page_id: '00000000-0000-4000-8000-000000000001',
      key: 'intro',
      revision: 'copy',
    },
    true,
    'content',
  );
  request.mockResolvedValueOnce({ status: 204, data: null });
  expect(
    await repository.copy.remove(
      {
        pageId: '00000000-0000-4000-8000-000000000001',
        key: 'intro & more',
      },
      'copy',
    ),
  ).toEqual({ ok: true, value: undefined });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/copy/?page_id=00000000-0000-4000-8000-000000000001&key=intro+%26+more',
    'DELETE',
    undefined,
    true,
    'content',
    { expectedRevision: 'copy' },
  );
  request.mockResolvedValueOnce({ status: 200, data: aHomeDTO().images[0] });
  await repository.image({
    pageId: '00000000-0000-4000-8000-000000000001',
    key: 'hero',
    expectedRevision: 'hero-revision',
    image,
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/images/',
    'PATCH',
    {
      page_id: '00000000-0000-4000-8000-000000000001',
      key: 'hero',
      revision: 'hero-revision',
      image: imageDTO,
    },
    true,
    'content',
  );
});

it('sends the original entry revision and returns conflicts without retrying', async () => {
  const { request, repository } = fixture();
  const { id, revision } = anEntryDTO();
  const detail = 'This entry changed since you opened it.';
  request.mockResolvedValueOnce({ status: 409, data: { detail } });
  const result = await repository.entries.update(id, {
    expectedRevision: revision,
    title: 'My edit',
  });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    `/api/v2/content/entries/${id}/`,
    'PATCH',
    { revision, title: 'My edit' },
    true,
    'content',
  );
  expect(result).toEqual({
    ok: false,
    error: { status: 409, detail, fields: {} },
  });
});

it('sends the release revision once and surfaces a conflicting edit', async () => {
  const { request, repository } = fixture();
  const { id, revision } = aReleaseDTO();
  const detail = 'This item changed since you opened it.';
  request.mockResolvedValueOnce({ status: 409, data: { detail } });
  const result = await repository.releases.update(id, {
    expectedRevision: revision,
    description: 'My description',
  });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    `/api/v2/music/releases/${id}/`,
    'PATCH',
    { revision, description: 'My description' },
    true,
    'content',
  );
  expect(result).toEqual({
    ok: false,
    error: { status: 409, detail, fields: {} },
  });
});

it('retains explicit null values in entry and current-work updates', async () => {
  const { request, repository } = fixture();
  request.mockResolvedValueOnce({
    status: 200,
    data: anEntryDTO({ image: null, action: null }),
  });
  await repository.entries.update('00000000-0000-4000-8000-000000000028', {
    expectedRevision: 'original',
    image: null,
    action: null,
    metadata: [],
    category: 'Interview',
    publishedAt: '2026-10-01T14:30:00Z',
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/content/entries/00000000-0000-4000-8000-000000000028/',
    'PATCH',
    {
      revision: 'original',
      image: null,
      action: null,
      metadata: [],
      category: 'Interview',
      published_at: '2026-10-01T14:30:00Z',
    },
    true,
    'content',
  );
  request.mockResolvedValueOnce({ status: 200, data: aCurrentItemDTO() });
  await repository.currentItems.update('00000000-0000-4000-8000-00000000005a', {
    expectedRevision: 'original',
    link: null,
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/bio/current/00000000-0000-4000-8000-00000000005a/',
    'PATCH',
    { revision: 'original', link: null },
    true,
    'content',
  );
});

it('uses the complete practice input and canonical reorder and feature responses', async () => {
  const { request, repository } = fixture();
  request.mockResolvedValueOnce({ status: 200, data: aMusicFeatureDTO() });
  await repository.practice({
    pageId: '00000000-0000-4000-8000-000000000003',
    expectedRevision: 'original-practice-revision',
    eyebrow: 'Practice',
    title: 'Cello',
    description: 'Notes',
    image,
    facts: [{ label: 'Focus', value: 'Bowing' }],
    action,
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/music/features/',
    'PATCH',
    {
      page_id: '00000000-0000-4000-8000-000000000003',
      revision: 'original-practice-revision',
      eyebrow: 'Practice',
      title: 'Cello',
      description: 'Notes',
      image: imageDTO,
      facts: [{ label: 'Focus', value: 'Bowing' }],
      action,
    },
    true,
    'content',
  );
  request.mockResolvedValueOnce({
    status: 200,
    data: {
      page_id: '00000000-0000-4000-8000-000000000002',
      collection: 'content_entries',
      section: null,
      ordered_ids: [
        '00000000-0000-4000-8000-000000000029',
        '00000000-0000-4000-8000-000000000028',
      ],
    },
  });
  expect(
    await repository.reorder({
      pageId: '00000000-0000-4000-8000-000000000002',
      collection: PageCollection.ContentEntries,
      section: null,
      expectedIds: [
        '00000000-0000-4000-8000-000000000028',
        '00000000-0000-4000-8000-000000000029',
      ],
      orderedIds: [
        '00000000-0000-4000-8000-000000000029',
        '00000000-0000-4000-8000-000000000028',
      ],
    }),
  ).toEqual({
    ok: true,
    value: {
      pageId: '00000000-0000-4000-8000-000000000002',
      collection: PageCollection.ContentEntries,
      section: null,
      orderedIds: [
        '00000000-0000-4000-8000-000000000029',
        '00000000-0000-4000-8000-000000000028',
      ],
    },
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/collections/reorder/',
    'PATCH',
    {
      page_id: '00000000-0000-4000-8000-000000000002',
      collection: 'content_entries',
      section: null,
      expected_ids: [
        '00000000-0000-4000-8000-000000000028',
        '00000000-0000-4000-8000-000000000029',
      ],
      ordered_ids: [
        '00000000-0000-4000-8000-000000000029',
        '00000000-0000-4000-8000-000000000028',
      ],
    },
    true,
    'content',
  );
  request.mockResolvedValueOnce({
    status: 200,
    data: { page_id: '00000000-0000-4000-8000-000000000002', item_id: null },
  });
  expect(
    await repository.feature({
      pageId: '00000000-0000-4000-8000-000000000002',
      itemId: null,
      targetRevision: null,
      expectedItemId: '00000000-0000-4000-8000-000000000028',
    }),
  ).toEqual({
    ok: true,
    value: { pageId: '00000000-0000-4000-8000-000000000002', itemId: null },
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/content/features/',
    'PATCH',
    {
      page_id: '00000000-0000-4000-8000-000000000002',
      item_id: null,
      target_revision: null,
      expected_item_id: '00000000-0000-4000-8000-000000000028',
    },
    true,
    'content',
  );
});

it('requests responsive variants for an opted-in upload', async () => {
  const { request, repository } = fixture();
  request.mockResolvedValueOnce({ status: 201, data: aMediaAssetDTO() });
  await repository.upload({
    file: new File(['image'], 'home.png'),
    credit: '',
    sourceUrl: '',
    responsive: true,
  });
  const body = request.mock.lastCall![2];
  if (!(body instanceof FormData)) throw new Error('Expected multipart data');
  expect(body.get('responsive')).toBe('true');
});

it('sends uploaded binaries as multipart data and returns the verified asset', async () => {
  const { request, repository } = fixture();
  const file = new File(['image'], 'portrait.png', { type: 'image/png' });
  request.mockResolvedValueOnce({ status: 201, data: aMediaAssetDTO() });
  expect(
    await repository.upload({
      file,
      credit: 'Photographer',
      sourceUrl: 'https://example.invalid/source',
    }),
  ).toMatchObject({
    ok: true,
    value: {
      id: '00000000-0000-4000-8000-000000000014',
      mimeType: 'image/png',
    },
  });
  const body = request.mock.lastCall![2];
  expect(body).toBeInstanceOf(FormData);
  if (!(body instanceof FormData)) throw new Error('Expected multipart data');
  expect(body.get('file')).toBeInstanceOf(File);
  expect(body.get('credit')).toBe('Photographer');
  expect(body.get('source_url')).toBe('https://example.invalid/source');
  expect(body.has('responsive')).toBe(false);
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/media/assets/',
    'POST',
    body,
    true,
    'content',
  );
});

it.each([null, 100, 304, 400, 403, 404, 500])(
  'preserves unsuccessful transport status %s',
  async (status) => {
    const { request, repository } = fixture();
    request.mockResolvedValue({
      status,
      data: {
        detail: 'Request failed',
        fields: { 'image.alt_text': ['Required'] },
      },
    });
    expect(
      await repository.page('00000000-0000-4000-8000-000000000001'),
    ).toEqual({
      ok: false,
      error: {
        status,
        detail: 'Request failed',
        fields: { 'image.altText': ['Required'] },
      },
    });
  },
);

it('normalizes rejected transport and unreadable success bodies without losing an HTTP status', async () => {
  const { request, repository } = fixture();
  request.mockRejectedValueOnce(new TypeError('Offline'));
  expect(await repository.site()).toMatchObject({
    ok: false,
    error: { status: null },
  });
  request.mockResolvedValueOnce({ status: 200, data: null });
  expect(await repository.site()).toMatchObject({
    ok: false,
    error: { status: 200 },
  });
  request.mockResolvedValueOnce({ status: 200, data: { pages: null } });
  expect(await repository.site()).toMatchObject({
    ok: false,
    error: { status: 200, detail: expect.stringContaining('could not read') },
  });
  request.mockResolvedValueOnce({ status: 403, data: { detail: 'Forbidden' } });
  expect(
    await repository.eyebrows.remove({
      id: 'row',
      pageId: 'page',
      sortOrder: 0,
      label: 'Label',
      revision: 'reviewed',
    }),
  ).toEqual({
    ok: false,
    error: { status: 403, detail: 'Forbidden', fields: {} },
  });
});

it('keeps revision conditions and creation keys out of content payloads', async () => {
  const { request, repository } = fixture();
  const pageId = aHomeDTO().page.id;
  const idempotencyKey = '00000000-0000-4000-8000-000000000080';
  const expectedRevision = 'draft-revision';
  request.mockResolvedValue({ status: 409, data: null });
  await repository.eyebrows.create({
    pageId,
    label: 'Voice actor',
    idempotencyKey,
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/eyebrows/',
    'POST',
    { page_id: pageId, label: 'Voice actor' },
    true,
    'content',
    { idempotencyKey },
  );
  await repository.copy.create({
    pageId,
    key: 'intro',
    section: 'intro',
    kind: CopyKind.Body,
    value: 'Text',
    idempotencyKey,
  });
  expect(request.mock.lastCall![5]).toEqual({ idempotencyKey });
  await repository.upload({
    file: new File(['image'], 'art.png'),
    credit: '',
    sourceUrl: '',
    idempotencyKey,
  });
  expect(request.mock.lastCall![5]).toEqual({ idempotencyKey });
  await repository.eyebrows.remove({
    id: 'row',
    pageId,
    sortOrder: 0,
    label: 'Label',
    revision: expectedRevision,
  });
  expect(request).toHaveBeenLastCalledWith(
    '/api/v2/pages/eyebrows/row/',
    'DELETE',
    undefined,
    true,
    'content',
    { expectedRevision },
  );
  await repository.copy.remove({ pageId, key: 'intro' }, expectedRevision);
  expect(request.mock.lastCall![5]).toEqual({ expectedRevision });
});
