import { expect, it } from 'vitest';
import {
  aHomeDTO,
  aVoiceoverDTO,
  aMusicDTO,
  aStreamingDTO,
  aPressDTO,
  aBioDTO,
  anEntryDTO,
} from '../../../../../test/contentFixtures';
import {
  mockContentRepository,
  type MockCollection,
} from '../../../../../test/mockContentRepository';
import { mockServices } from '../../../../../test/mockServices';
import { fakeNotifications } from '../../../../../test/fakes';
import {
  image,
  eyebrow,
  trivia,
  entry,
  release,
  clip,
  appearance,
  chapter,
  current,
} from '../../../../../test/contentWriteCases';
import type { ContentResult } from '../../../domain/models/ContentResult';
import type { PageContent } from '../../../domain/models/PageContent';
import type { OrderedPageRecord, PageScope } from '../../../domain/models/Page';
import { CopyKind } from '../../../domain/models/PageCopy';
import type {
  PageCollectionController,
  PageController,
} from '../../../domain/ports/PageController';
import { toPageContent } from '../../mappers/contentAggregate';
import { toContentEntry } from '../../mappers/contentEntry';
import {
  eyebrowPolicy,
  triviaPolicy,
  entryPolicy,
  releasePolicy,
  clipPolicy,
  appearancePolicy,
  chapterPolicy,
  currentPolicy,
  type CollectionPolicy,
} from '../pageContent/collections';
import { PageService } from '../PageService';

const home = toPageContent(aHomeDTO());
const voice = toPageContent(aVoiceoverDTO());
const music = toPageContent(aMusicDTO());
const streaming = toPageContent(aStreamingDTO());
const press = toPageContent(aPressDTO());
const bio = toPageContent(aBioDTO());
type Repository = ReturnType<typeof mockContentRepository>;
function fixture(content = home) {
  const repository = mockContentRepository();
  repository.page.mockResolvedValue({ ok: true, value: content });
  const { site, session } = mockServices();
  session.publish({
    ...session.getSnapshot(),
    path: '/cms/voiceover?role=00000000-0000-4000-8000-000000000028',
    authenticated: true,
  });
  const alerts = fakeNotifications();
  return {
    repository,
    site,
    session,
    alerts,
    service: new PageService(
      content.page.id,
      repository,
      alerts,
      site,
      session,
    ),
  };
}

interface CollectionCase {
  name: string;
  content: PageContent;
  rows: (content: PageContent) => readonly OrderedPageRecord[] | null;
  prepare: (repository: Repository) => void;
  create: (page: PageController) => Promise<ContentResult<unknown>>;
  update: (page: PageController) => Promise<ContentResult<unknown>>;
  remove: (page: PageController) => Promise<ContentResult<void>>;
  createdInput: (repository: Repository) => unknown;
}
function collectionCase<T extends OrderedPageRecord, Input extends PageScope>(
  name: string,
  content: PageContent,
  policy: CollectionPolicy<T>,
  controller: (page: PageController) => PageCollectionController<T, Input>,
  source: (repository: Repository) => MockCollection<T, Input>,
  input: Omit<Input, 'pageId'>,
  canonical?: T,
): CollectionCase {
  const row = canonical ?? {
    ...policy.rows(content)![0]!,
    id: '00000000-0000-4000-8000-0000000000c8',
  };
  return {
    name,
    content,
    rows: policy.rows,
    prepare: (repository) => {
      const port = source(repository);
      port.create.mockResolvedValue({ ok: true, value: row });
      port.update.mockResolvedValue({
        ok: true,
        value: { ...row, revision: 'saved' },
      });
      port.remove.mockResolvedValue({ ok: true, value: undefined });
    },
    create: (page) => controller(page).create(input),
    update: (page) =>
      controller(page).update(row.id, {
        ...input,
        expectedRevision: row.revision,
      }),
    remove: (page) => controller(page).remove(row),
    createdInput: (repository) => source(repository).create.mock.lastCall![0],
  };
}
const untrustedEyebrow = {
  ...eyebrow,
  pageId: '00000000-0000-4000-8000-0000000003e7',
};
const cases = [
  collectionCase(
    'eyebrows',
    voice,
    eyebrowPolicy,
    (p) => p.eyebrows,
    (r) => r.eyebrows,
    untrustedEyebrow,
  ),
  collectionCase(
    'trivia',
    voice,
    triviaPolicy,
    (p) => p.trivia,
    (r) => r.trivia,
    trivia,
  ),
  collectionCase(
    'entries',
    voice,
    entryPolicy,
    (p) => p.entries,
    (r) => r.entries,
    entry,
    toContentEntry(
      anEntryDTO({ id: '00000000-0000-4000-8000-0000000000c8', metadata: [] }),
    ),
  ),
  collectionCase(
    'releases',
    music,
    releasePolicy,
    (p) => p.releases,
    (r) => r.releases,
    release,
  ),
  collectionCase(
    'clips',
    streaming,
    clipPolicy,
    (p) => p.clips,
    (r) => r.clips,
    clip,
  ),
  collectionCase(
    'appearances',
    press,
    appearancePolicy,
    (p) => p.appearances,
    (r) => r.appearances,
    appearance,
  ),
  collectionCase(
    'chapters',
    bio,
    chapterPolicy,
    (p) => p.chapters,
    (r) => r.chapters,
    chapter,
  ),
  collectionCase(
    'current work',
    bio,
    currentPolicy,
    (p) => p.currentItems,
    (r) => r.currentItems,
    current,
  ),
];

it.each(cases)(
  'reconciles canonical $name CRUD within the owning page without refetching',
  async (testCase) => {
    const { service, repository } = fixture(testCase.content);
    await service.load();
    testCase.prepare(repository);
    expect(await testCase.create(service)).toMatchObject({
      ok: true,
      value: {
        id: '00000000-0000-4000-8000-0000000000c8',
        pageId: service.pageId,
      },
    });
    expect(testCase.createdInput(repository)).toMatchObject({
      pageId: service.pageId,
    });
    expect(
      testCase
        .rows(service.getSnapshot().content!)!
        .some((row) => row.id === '00000000-0000-4000-8000-0000000000c8'),
    ).toBe(true);
    expect(await testCase.update(service)).toMatchObject({
      ok: true,
      value: { id: '00000000-0000-4000-8000-0000000000c8', revision: 'saved' },
    });
    expect(await testCase.remove(service)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(
      testCase
        .rows(service.getSnapshot().content!)!
        .some((row) => row.id === '00000000-0000-4000-8000-0000000000c8'),
    ).toBe(false);
    expect(repository.page).toHaveBeenCalledOnce();
    expect(service.getSnapshot()).toMatchObject({
      status: 'ready',
      mutating: false,
    });
  },
);

it('updates registry metadata and keyed copy/image content from canonical responses', async () => {
  const { service, repository, site } = fixture();
  await service.load();
  expect(site.updatePage).toHaveBeenCalledExactlyOnceWith(home.page);
  site.updatePage.mockClear();
  const page = { ...home.page, title: 'Canonical title' };
  repository.metadata.mockResolvedValue({ ok: true, value: page });
  await service.metadata({
    title: { expected: home.page.title, value: 'Submitted' },
  });
  expect(site.updatePage).toHaveBeenCalledExactlyOnceWith(page);
  expect(service.getSnapshot().content!.page.title).toBe('Canonical title');
  const block = {
    ...home.copy[0]!,
    id: '00000000-0000-4000-8000-00000000001f',
    key: 'new',
    value: 'Canonical copy',
  };
  repository.copy.create.mockResolvedValue({ ok: true, value: block });
  const input = {
    pageId: '00000000-0000-4000-8000-0000000003e7',
    key: 'new',
    section: 'intro',
    kind: CopyKind.Body,
    value: 'Submitted',
  };
  await service.copy.create(input);
  expect(repository.copy.create).toHaveBeenCalledWith({
    ...input,
    pageId: '00000000-0000-4000-8000-000000000001',
  });
  repository.copy.update.mockResolvedValue({
    ok: true,
    value: { ...block, value: 'Canonical edit' },
  });
  await service.copy.update({
    expectedRevision: block.revision,
    key: 'new',
    value: 'Submitted edit',
  });
  expect(
    service
      .getSnapshot()
      .content!.copy.find(
        (row) => row.id === '00000000-0000-4000-8000-00000000001f',
      )!.value,
  ).toBe('Canonical edit');
  repository.copy.remove.mockResolvedValue({ ok: true, value: undefined });
  await service.copy.remove('new', block.revision);
  expect(service.getSnapshot().content!.copy).toHaveLength(1);
  const slot = home.images[0]!;
  const canonical = {
    ...slot,
    revision: 'updated-revision',
    image: { ...slot.image, altText: 'Canonical alt' },
  };
  repository.image.mockResolvedValue({ ok: true, value: canonical });
  await service.image({
    key: slot.key,
    expectedRevision: slot.revision,
    image,
  });
  expect(service.getSnapshot().content!.images[0]).toEqual(canonical);
  expect(repository.page).toHaveBeenCalledOnce();
});

it('rejects unloaded, overlapping, unavailable, and unsupported mutations before making requests', async () => {
  const { service, repository } = fixture();
  expect(
    await service.metadata({
      title: { expected: home.page.title, value: 'Early' },
    }),
  ).toMatchObject({
    ok: false,
  });
  expect(repository.metadata).not.toHaveBeenCalled();
  await service.load();
  expect(
    await service.trivia.create({ label: 'Hidden', value: 'Fact' }),
  ).toMatchObject({ ok: false });
  expect(
    await service.trivia.update('00000000-0000-4000-8000-000000000065', {
      expectedRevision: 'original',
      value: 'Hidden',
    }),
  ).toMatchObject({
    ok: false,
  });
  expect(await service.entries.create(entry)).toMatchObject({ ok: false });
  expect(
    await service.entries.update('00000000-0000-4000-8000-000000000028', {
      expectedRevision: 'original',
      title: 'Foreign',
    }),
  ).toMatchObject({
    ok: false,
  });
  expect(
    await service.eyebrows.update('00000000-0000-4000-8000-0000000003e7', {
      expectedRevision: 'original',
      label: 'Missing',
    }),
  ).toMatchObject({ ok: false });
  expect(
    await service.eyebrows.remove({
      ...home.eyebrows[0]!,
      id: '00000000-0000-4000-8000-0000000003e7',
    }),
  ).toMatchObject({ ok: false });
  expect(
    await service.copy.update({
      expectedRevision: home.copy[0]!.revision,
      key: 'missing',
      value: 'Text',
    }),
  ).toMatchObject({ ok: false });
  expect(await service.copy.remove('missing', 'unavailable')).toMatchObject({
    ok: false,
  });
  expect(
    await service.image({ key: 'missing', expectedRevision: 'missing', image }),
  ).toMatchObject({
    ok: false,
  });
  let finish!: () => void;
  repository.metadata.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, value: home.page });
      }),
  );
  const pending = service.metadata({
    title: { expected: home.page.title, value: 'First' },
  });
  const leave = service.start(true);
  expect(repository.page).toHaveBeenCalledOnce();
  expect(service.getSnapshot().content).toBe(home);
  leave();
  expect(service.getSnapshot().mutating).toBe(true);
  expect(
    await service.metadata({
      title: { expected: home.page.title, value: 'Duplicate' },
    }),
  ).toMatchObject({
    ok: false,
  });
  expect(repository.metadata).toHaveBeenCalledOnce();
  finish();
  await pending;
  expect(service.getSnapshot().mutating).toBe(false);
});

it('retains the cache and canonical failure on validation, forbidden, and rejected writes', async () => {
  const { service, repository, alerts, session } = fixture(voice);
  await service.load();
  const validation = {
    ok: false,
    error: { status: 400, detail: 'Invalid', fields: { title: ['Required'] } },
  } as const;
  repository.metadata.mockResolvedValueOnce(validation);
  expect(
    await service.metadata({ title: { expected: home.page.title, value: '' } }),
  ).toBe(validation);
  expect(service.getSnapshot().content).toBe(voice);
  expect(alerts.show).not.toHaveBeenCalled();
  repository.metadata.mockRejectedValueOnce(new Error('Offline'));
  expect(
    await service.metadata({
      title: { expected: home.page.title, value: 'Text' },
    }),
  ).toMatchObject({
    ok: false,
    error: { status: null },
  });
  expect(alerts.show).toHaveBeenCalledOnce();
  repository.metadata.mockResolvedValueOnce({
    ok: false,
    error: { status: 403, detail: 'Forbidden', fields: {} },
  });
  await service.metadata({
    title: { expected: home.page.title, value: 'Text' },
  });
  expect(session.expire).toHaveBeenCalledExactlyOnceWith(
    '/cms/voiceover?role=00000000-0000-4000-8000-000000000028',
    0,
  );
  expect(service.getSnapshot()).toMatchObject({
    content: voice,
    mutating: false,
  });
});

it('rejects canonical replies that change ownership, identity, or a keyed address', async () => {
  const { service, repository } = fixture();
  await service.load();
  repository.eyebrows.create.mockResolvedValueOnce({
    ok: true,
    value: {
      ...home.eyebrows[0]!,
      pageId: '00000000-0000-4000-8000-0000000003e7',
    },
  });
  expect(await service.eyebrows.create({ label: 'Text' })).toMatchObject({
    ok: false,
  });
  repository.eyebrows.update.mockResolvedValueOnce({
    ok: true,
    value: { ...home.eyebrows[0]!, id: '00000000-0000-4000-8000-0000000003e7' },
  });
  expect(
    await service.eyebrows.update('00000000-0000-4000-8000-000000000064', {
      expectedRevision: 'original',
      label: 'Text',
    }),
  ).toMatchObject({
    ok: false,
  });
  repository.copy.create.mockResolvedValueOnce({
    ok: true,
    value: home.copy[0]!,
  });
  expect(
    await service.copy.create({
      key: 'different',
      section: 'intro',
      kind: CopyKind.Body,
      value: 'Text',
    }),
  ).toMatchObject({ ok: false });
  repository.copy.update.mockResolvedValueOnce({
    ok: true,
    value: { ...home.copy[0]!, key: 'different' },
  });
  expect(
    await service.copy.update({
      expectedRevision: home.copy[0]!.revision,
      key: home.copy[0]!.key,
      value: 'Text',
    }),
  ).toMatchObject({ ok: false });
  repository.image.mockResolvedValueOnce({
    ok: true,
    value: { ...home.images[0]!, key: 'different' },
  });
  expect(
    await service.image({
      key: home.images[0]!.key,
      expectedRevision: home.images[0]!.revision,
      image,
    }),
  ).toMatchObject({ ok: false });
  expect(service.getSnapshot().content).toBe(home);
});

it('refreshes the selection after a demoted entry is saved and keeps a failed refresh retryable', async () => {
  const dto = aVoiceoverDTO();
  const original = dto.roles[0]!;
  const featured = toPageContent({
    ...dto,
    roles: [{ ...original, is_featured: true }],
    feature: { ...dto.feature, item_id: original.id },
  });
  const { service, repository } = fixture(featured);
  await service.load();
  const edited = toContentEntry({
    ...original,
    title: 'Updated title',
    is_featured: false,
  });
  repository.entries.update.mockResolvedValueOnce({ ok: true, value: edited });
  repository.page.mockRejectedValueOnce(new Error('Offline'));
  expect(
    await service.entries.update(original.id, {
      expectedRevision: original.revision,
      title: edited.title,
    }),
  ).toEqual({ ok: true, value: edited });
  expect(service.getSnapshot()).toMatchObject({
    status: 'error',
    content: null,
    mutating: false,
  });
  repository.page.mockResolvedValueOnce({ ok: true, value: voice });
  await service.load();
  expect(service.getSnapshot()).toMatchObject({
    status: 'ready',
    content: voice,
  });
  expect(repository.entries.update).toHaveBeenCalledOnce();
});

it('deleting the cached hero reads the new selection and closes only a matching selected location', async () => {
  for (const [routePageId, selectedId, close] of [
    [
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000028',
      true,
    ],
    [
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-00000000002a',
      false,
    ],
    [
      '00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000028',
      false,
    ],
  ] as const) {
    const data = toPageContent(
      aVoiceoverDTO({
        feature: {
          page_id: '00000000-0000-4000-8000-000000000002',
          item_id: '00000000-0000-4000-8000-000000000028',
        },
        roles: [anEntryDTO({ is_featured: true })],
      }),
    );
    const { service, repository, site } = fixture(data);
    // oxlint-disable-next-line no-await-in-loop -- Exercise each independent route context.
    await service.load();
    site.publish({
      ...site.getSnapshot(),
      route: {
        type: 'page',
        page: { ...data.page, id: routePageId },
        editor: true,
        selectedId,
        anchor: '',
      },
    });
    const replacementId = '00000000-0000-4000-8000-00000000002a';
    repository.page.mockResolvedValueOnce({
      ok: true,
      value: toPageContent(
        aVoiceoverDTO({
          feature: { page_id: data.page.id, item_id: replacementId },
          roles: [anEntryDTO({ id: replacementId, is_featured: true })],
        }),
      ),
    });
    repository.entries.remove.mockResolvedValue({ ok: true, value: undefined });
    // oxlint-disable-next-line no-await-in-loop -- Complete this context before checking the next.
    await service.entries.remove(toContentEntry(anEntryDTO()));
    expect(service.getSnapshot().content).toMatchObject({
      roles: [{ id: replacementId, isFeatured: true }],
      feature: { pageId: data.page.id, itemId: replacementId },
    });
    expect(site.select).toHaveBeenCalledTimes(close ? 1 : 0);
  }
});

it.each([409, 412, 428])(
  'resolves the current page by ID before reporting a conflict (%s) without replaying the edit',
  async (status) => {
    const { service, repository, site } = fixture(voice);
    await service.load();
    const dto = aVoiceoverDTO();
    dto.page.slug = 'characters';
    const latest = toPageContent(dto);
    const conflict = {
      ok: false,
      error: { status, detail: 'Review the current page.', fields: {} },
    } as const;
    repository.metadata.mockResolvedValueOnce(conflict);
    repository.page.mockResolvedValueOnce({ ok: true, value: latest });
    const edit = { slug: { expected: voice.page.slug, value: 'other' } };
    expect(await service.metadata(edit)).toEqual(conflict);
    expect(repository.metadata).toHaveBeenCalledExactlyOnceWith(
      voice.page.id,
      edit,
    );
    expect(repository.page).toHaveBeenLastCalledWith(voice.page.id);
    expect(site.updatePage).toHaveBeenLastCalledWith(latest.page);
    expect(service.getSnapshot()).toMatchObject({
      status: 'ready',
      content: latest,
      mutating: false,
    });
  },
);

it('keeps the draft page available and directs the editor to the CMS root if conflict recovery is offline', async () => {
  const { service, repository, site } = fixture(voice);
  await service.load();
  repository.metadata.mockResolvedValueOnce({
    ok: false,
    error: { status: 409, detail: 'Refresh this page.', fields: {} },
  });
  repository.page.mockRejectedValueOnce(new Error('Offline'));
  const result = await service.metadata({
    slug: { expected: voice.page.slug, value: 'other' },
  });
  expect(result).toMatchObject({
    ok: false,
    error: { status: 409, detail: expect.stringContaining('/cms') },
  });
  expect(service.getSnapshot()).toMatchObject({
    status: 'ready',
    content: voice,
    mutating: false,
  });
  expect(site.updatePage).toHaveBeenCalledOnce();
  expect(repository.metadata).toHaveBeenCalledOnce();
});

it('keeps a successful edit saved when the full order needs a second read', async () => {
  const { service, repository } = fixture(music);
  const original = releasePolicy.rows(music)![0]!;
  const saved = {
    ...original,
    title: 'Renamed',
    sortOrder: original.sortOrder + 1,
  };
  await service.load();
  repository.releases.update.mockResolvedValueOnce({ ok: true, value: saved });
  repository.page.mockRejectedValueOnce(new Error('Offline'));
  expect(
    await service.releases.update(original.id, {
      expectedRevision: original.revision,
      title: saved.title,
    }),
  ).toEqual({ ok: true, value: saved });
  expect(service.getSnapshot()).toMatchObject({
    status: 'error',
    content: null,
    mutating: false,
  });
  const latest = releasePolicy.replace(music, [saved]);
  repository.page.mockResolvedValueOnce({ ok: true, value: latest });
  await service.load();
  expect(service.getSnapshot().content).toBe(latest);
  expect(repository.releases.update).toHaveBeenCalledOnce();
});

it('refreshes an uncertain save without replaying it or replacing the draft with a success', async () => {
  const { service, repository, site } = fixture(voice);
  await service.load();
  const dto = aVoiceoverDTO();
  dto.page.title = 'Committed';
  const committed = toPageContent(dto);
  repository.metadata.mockResolvedValueOnce({
    ok: false,
    error: { status: null, detail: 'Timeout', fields: {} },
  });
  repository.page.mockResolvedValueOnce({ ok: true, value: committed });
  expect(
    await service.metadata({
      title: { expected: home.page.title, value: 'Committed' },
    }),
  ).toMatchObject({
    ok: false,
    error: { detail: expect.stringContaining('refreshed') },
  });
  expect(service.getSnapshot()).toMatchObject({
    content: committed,
    mutating: false,
    status: 'ready',
  });
  expect(site.updatePage).toHaveBeenCalledWith(committed.page);
  expect(repository.metadata).toHaveBeenCalledOnce();
});

it('requires a successful refresh after a failed read before permitting another write', async () => {
  const { service, repository } = fixture(voice);
  await service.load();
  repository.metadata.mockResolvedValueOnce({
    ok: false,
    error: { status: 502, detail: 'Unavailable', fields: {} },
  });
  repository.page.mockRejectedValueOnce(new Error('Still offline'));
  const save = () =>
    service.metadata({ title: { expected: home.page.title, value: 'Retry' } });
  expect(await save()).toMatchObject({
    ok: false,
    error: { detail: expect.stringContaining('connection') },
  });
  expect(service.getSnapshot()).toMatchObject({
    content: voice,
    mutating: false,
    status: 'ready',
  });
  expect(await save()).toMatchObject({
    ok: false,
    error: { detail: expect.stringContaining('refreshed') },
  });
  expect(repository.metadata).toHaveBeenCalledOnce();
  repository.metadata.mockResolvedValueOnce({
    ok: true,
    value: { ...voice.page, title: 'Retry' },
  });
  expect((await save()).ok).toBe(true);
  expect(repository.metadata).toHaveBeenCalledTimes(2);
});

it.each([
  [200, 2],
  [404, 1],
] as const)(
  'checks the page after an unreadable success but not a rejected write (%i)',
  async (status, reads) => {
    const { service, repository } = fixture(voice);
    await service.load();
    repository.metadata.mockResolvedValueOnce({
      ok: false,
      error: { status, detail: 'Unexpected', fields: {} },
    });
    await service.metadata({
      title: { expected: home.page.title, value: 'Check' },
    });
    expect(repository.page).toHaveBeenCalledTimes(reads);
  },
);

it('releases the mutation lock when the repository throws synchronously', async () => {
  const { service, repository } = fixture(voice);
  await service.load();
  repository.metadata.mockImplementationOnce(() => {
    throw new Error('Invalid input');
  });
  expect(
    (
      await service.metadata({
        title: { expected: home.page.title, value: 'Check' },
      })
    ).ok,
  ).toBe(false);
  expect(service.getSnapshot().mutating).toBe(false);
});
