import { expect, it } from 'vitest';
import {
  aHomeDTO,
  aVoiceoverDTO,
  aMusicDTO,
  aMusicFeatureDTO,
  aReleaseDTO,
  aStreamingDTO,
  aPressDTO,
  aBioDTO,
  anEntryDTO,
  anAppearanceDTO,
} from '../../../../../../test/contentFixtures';
import { mockServices } from '../../../../../../test/mockServices';
import { toPageContent } from '../../../mappers/contentAggregate';
import type { PageContent } from '../../../../domain/models/PageContent';
import type { ContentDraft } from '../../../../domain/models/ContentEditor';
import { EditorFieldKey as Key } from '../../../../domain/models/ContentEditor';
import { PageCollection } from '../../../../domain/models/PageCollection';
import { planForPage } from '../planForPage';
import { validateDraft } from '../draft';

const image = {
  assetId: '00000000-0000-4000-8000-000000000014',
  altText: 'Portrait',
  caption: 'In the studio',
};
const entry = {
  title: 'Tristana',
  eyebrow: 'League of Legends',
  description: 'Character summary',
  image,
  action: { label: 'Project', url: 'https://example.invalid/project' },
  category: null,
  publishedAt: null,
  metadata: [{ key: 'details', label: 'Details', value: 'Character detail' }],
};
const cases = [
  {
    type: PageCollection.ContentEntries,
    port: 'entries',
    revision: 'original-entry-revision',
    dto: aVoiceoverDTO(),
    id: '00000000-0000-4000-8000-000000000028',
    expected: entry,
  },
  {
    type: PageCollection.ContentEntries,
    port: 'entries',
    revision: 'original-entry-revision',
    dto: aStreamingDTO(),
    id: '00000000-0000-4000-8000-000000000028',
    expected: entry,
  },
  {
    type: PageCollection.ContentEntries,
    port: 'entries',
    revision: 'original-entry-revision',
    dto: aPressDTO(),
    id: '00000000-0000-4000-8000-000000000028',
    expected: {
      ...entry,
      publishedAt: '2026-10-01T14:30:00Z',
      metadata: [{ key: 'outlet', label: 'Publication', value: 'Outlet' }],
    },
  },
  {
    type: PageCollection.Releases,
    port: 'releases',
    revision: 'original-release-revision',
    dto: aMusicDTO(),
    id: '00000000-0000-4000-8000-000000000032',
    expected: {
      year: '2014',
      format: 'Album',
      title: 'Original music',
      description: 'Songs',
      artworkTitle: 'Original music',
      artwork: image,
      action: { label: 'Listen', url: 'https://example.invalid/album' },
    },
  },
  {
    type: PageCollection.StreamClips,
    port: 'clips',
    revision: 'original-clip-revision',
    dto: aStreamingDTO(),
    id: '00000000-0000-4000-8000-00000000003c',
    expected: {
      eyebrow: 'Game',
      title: 'Highlights',
      category: 'Highlights',
      action: { label: 'Play', url: 'https://example.invalid/clip' },
    },
  },
  {
    type: PageCollection.Appearances,
    port: 'appearances',
    revision: 'original-appearance-revision',
    dto: aPressDTO(),
    id: '00000000-0000-4000-8000-000000000046',
    expected: { year: '2026', title: 'Convention', format: 'Panel', url: null },
  },
  {
    type: PageCollection.BioChapters,
    port: 'chapters',
    revision: 'original-chapter-revision',
    dto: aBioDTO(),
    id: '00000000-0000-4000-8000-000000000050',
    expected: {
      eyebrow: 'Early years',
      heading: 'The beginning',
      body: 'A chapter',
    },
  },
  {
    type: PageCollection.CurrentItems,
    port: 'currentItems',
    revision: 'original-current-revision',
    dto: aBioDTO(),
    id: '00000000-0000-4000-8000-00000000005a',
    expected: {
      eyebrow: 'Music',
      title: 'Practice',
      description: 'Current work',
      link: null,
    },
  },
] as const;
function fixture(content: PageContent) {
  const { page } = mockServices();
  page.publish({ ...page.getSnapshot(), content, pageId: content.page.id });
  return {
    page,
    plan: (target: Parameters<typeof planForPage>[1]) =>
      planForPage(page, target, {
        next: () => '00000000-0000-4000-8000-000000000001',
      }),
  };
}
function change(draft: ContentDraft, key: Key, next: string): ContentDraft {
  return {
    ...draft,
    fields: draft.fields.map((item) =>
      item.key === key ? { ...item, value: next } : item,
    ),
  };
}

it.each(cases)(
  'builds typed $type inputs for $dto.kind create/edit/delete without copying server fields',
  async ({ type, port, dto, id, expected, revision }) => {
    const { page, plan } = fixture(toPageContent(dto));
    const edit = plan({ type, id })!;
    expect(edit.draft.canDelete).toBe(true);
    expect(validateDraft(edit.draft)).toBeNull();
    await edit.save(edit.draft);
    expect(page[port].update).toHaveBeenCalledExactlyOnceWith(id, {
      ...expected,
      expectedRevision: revision,
    });
    await edit.remove!();
    expect(page[port].remove).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id, revision }),
    );
    const create = plan({ type, id: null })!;
    expect(create.draft.canDelete).toBe(false);
    expect(create.remove).toBeUndefined();
    await create.save(edit.draft);
    expect(page[port].create).toHaveBeenCalledExactlyOnceWith(
      dto.page.kind === 'streaming' && port === 'entries'
        ? { ...entry, image: { ...image, caption: '' }, metadata: [] }
        : expected,
    );
    expect(
      plan({ type, id: '00000000-0000-4000-8000-0000000003e7' }),
    ).toBeNull();
  },
);

it('keeps the revision of an open entry draft when the page receives newer data', async () => {
  const { page, plan } = fixture(toPageContent(aVoiceoverDTO()));
  const target = {
    type: PageCollection.ContentEntries,
    id: anEntryDTO().id,
  } as const;
  const opened = plan(target)!;
  page.publish({
    ...page.getSnapshot(),
    content: toPageContent(
      aVoiceoverDTO({
        roles: [anEntryDTO({ revision: 'updated-entry-revision' })],
      }),
    ),
  });
  await opened.save(opened.draft);
  await opened.remove!();
  expect(page.entries.remove).toHaveBeenCalledWith(
    expect.objectContaining({
      id: target.id,
      revision: 'original-entry-revision',
      isFeatured: false,
    }),
  );
  expect(page.entries.update).toHaveBeenLastCalledWith(
    target.id,
    expect.objectContaining({ expectedRevision: 'original-entry-revision' }),
  );
  const reopened = plan(target)!;
  await reopened.save(reopened.draft);
  expect(page.entries.update).toHaveBeenLastCalledWith(
    target.id,
    expect.objectContaining({ expectedRevision: 'updated-entry-revision' }),
  );
});

it('accepts optional multiline cover text when creating and editing a release', async () => {
  const { page, plan } = fixture(toPageContent(aMusicDTO()));
  const id = aReleaseDTO().id;
  const edit = plan({ type: PageCollection.Releases, id })!;
  const create = plan({ type: PageCollection.Releases, id: null })!;
  for (const { draft } of [create, edit]) {
    expect(
      draft.fields.find(({ key }) => key === Key.ArtworkTitle),
    ).toMatchObject({
      kind: 'textarea',
      required: false,
    });
  }
  const artworkTitle = 'Elspeth!\nThe Musical';
  await edit.save(change(edit.draft, Key.ArtworkTitle, artworkTitle));
  expect(page.releases.update).toHaveBeenCalledWith(
    id,
    expect.objectContaining({ artworkTitle }),
  );
});

it('keeps each Music draft tied to its original revision until reopened', async () => {
  const { page, plan } = fixture(toPageContent(aMusicDTO()));
  const practice = { type: 'practice' } as const;
  const release = {
    type: PageCollection.Releases,
    id: aReleaseDTO().id,
  } as const;
  const openPractice = plan(practice)!;
  const openRelease = plan(release)!;
  page.publish({
    ...page.getSnapshot(),
    content: toPageContent(
      aMusicDTO({
        feature: aMusicFeatureDTO({ revision: 'new-practice' }),
        releases: [aReleaseDTO({ revision: 'new-release' })],
      }),
    ),
  });
  await openPractice.save(openPractice.draft);
  await openRelease.save(openRelease.draft);
  expect(page.practice).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedRevision: 'original-practice-revision' }),
  );
  expect(page.releases.update).toHaveBeenLastCalledWith(
    release.id,
    expect.objectContaining({ expectedRevision: 'original-release-revision' }),
  );
  const nextPractice = plan(practice)!;
  const nextRelease = plan(release)!;
  await nextPractice.save(nextPractice.draft);
  await nextRelease.save(nextRelease.draft);
  expect(page.practice).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedRevision: 'new-practice' }),
  );
  expect(page.releases.update).toHaveBeenLastCalledWith(
    release.id,
    expect.objectContaining({ expectedRevision: 'new-release' }),
  );
});

it('rejects collections on pages that do not own them', () => {
  const { plan } = fixture(toPageContent(aHomeDTO()));
  for (const { type } of cases) expect(plan({ type, id: null })).toBeNull();
  expect(plan({ type: 'practice' })).toBeNull();
});

it('keeps the practice singleton independent and strips temporary fact keys on save', async () => {
  const { page, plan } = fixture(toPageContent(aMusicDTO()));
  const practice = plan({ type: 'practice' })!;
  expect(practice.remove).toBeUndefined();
  expect(practice.draft.rows).toMatchObject({ max: 2 });
  await practice.save(practice.draft);
  expect(page.practice).toHaveBeenCalledExactlyOnceWith({
    expectedRevision: 'original-practice-revision',
    title: 'Cello',
    eyebrow: 'Practice',
    description: 'Practice notes',
    image,
    action: { label: 'Watch', url: 'https://example.invalid/watch' },
    facts: [{ label: 'Current study', value: 'Etude' }],
  });
  expect(page.releases.update).not.toHaveBeenCalled();
});

it('requires the Press outlet row but hides publication fields on other entry kinds', async () => {
  const { page, plan } = fixture(toPageContent(aPressDTO()));
  const create = plan({ type: PageCollection.ContentEntries, id: null })!;
  expect(create.draft.rows).toMatchObject({
    requiredKeys: ['outlet'],
    items: [{ key: 'outlet', label: 'Outlet', value: '' }],
  });
  const edit = plan({
    type: PageCollection.ContentEntries,
    id: '00000000-0000-4000-8000-000000000028',
  })!;
  await edit.save(
    change(change(edit.draft, Key.PublishedAt, ''), Key.Category, 'Interview'),
  );
  expect(page.entries.update).toHaveBeenCalledWith(
    '00000000-0000-4000-8000-000000000028',
    expect.objectContaining({ publishedAt: null, category: 'Interview' }),
  );
  await edit.save(
    change(edit.draft, Key.PublishedAt, '2026-10-01T14:30:00.123456'),
  );
  expect(page.entries.update).toHaveBeenCalledWith(
    '00000000-0000-4000-8000-000000000028',
    expect.objectContaining({ publishedAt: '2026-10-01T14:30:00.123456Z' }),
  );
  const noDate = fixture(
    toPageContent(
      aPressDTO({
        entries: [
          anEntryDTO({
            page_id: '00000000-0000-4000-8000-000000000005',
            published_at: null,
          }),
        ],
      }),
    ),
  );
  expect(
    noDate.plan({
      type: PageCollection.ContentEntries,
      id: '00000000-0000-4000-8000-000000000028',
    })!.draft.fields,
  ).toContainEqual(
    expect.objectContaining({ key: Key.PublishedAt, value: '' }),
  );
});

it('permits imageless nonfeatured streams and requires the image of an existing hero', async () => {
  const content = toPageContent(
    aStreamingDTO({
      entries: [
        anEntryDTO({
          page_id: '00000000-0000-4000-8000-000000000004',
          image: null,
          action: null,
          category: 'Gaming',
          is_featured: false,
        }),
      ],
      feature: {
        page_id: '00000000-0000-4000-8000-000000000004',
        item_id: null,
      },
    }),
  );
  const { page, plan } = fixture(content);
  const stream = plan({
    type: PageCollection.ContentEntries,
    id: '00000000-0000-4000-8000-000000000028',
  })!;
  expect(stream.draft.image).toEqual({ asset: null, required: false });
  expect(stream.draft.fields).toContainEqual(
    expect.objectContaining({ key: Key.Category, value: 'Gaming' }),
  );
  await stream.save(stream.draft);
  expect(page.entries.update).toHaveBeenCalledWith(
    '00000000-0000-4000-8000-000000000028',
    expect.objectContaining({ image: null, category: 'Gaming', action: null }),
  );
  const hero = fixture(toPageContent(aStreamingDTO())).plan({
    type: PageCollection.ContentEntries,
    id: '00000000-0000-4000-8000-000000000028',
  })!;
  expect(hero.draft.image!.required).toBe(true);
});

it('preserves optional appearance destinations and current-work links', async () => {
  const { page, plan } = fixture(
    toPageContent(
      aPressDTO({
        appearances: [
          anAppearanceDTO({ url: 'https://example.invalid/event' }),
        ],
      }),
    ),
  );
  const appearance = plan({
    type: PageCollection.Appearances,
    id: '00000000-0000-4000-8000-000000000046',
  })!;
  await appearance.save(appearance.draft);
  expect(page.appearances.update).toHaveBeenCalledWith(
    '00000000-0000-4000-8000-000000000046',
    expect.objectContaining({ url: 'https://example.invalid/event' }),
  );
  const current = fixture(toPageContent(aBioDTO()));
  const draft = current.plan({
    type: PageCollection.CurrentItems,
    id: '00000000-0000-4000-8000-00000000005a',
  })!;
  await draft.save(
    change(
      change(draft.draft, Key.ActionLabel, 'Visit'),
      Key.ActionUrl,
      'https://example.invalid/current',
    ),
  );
  expect(current.page.currentItems.update).toHaveBeenCalledWith(
    '00000000-0000-4000-8000-00000000005a',
    expect.objectContaining({
      link: { label: 'Visit', url: 'https://example.invalid/current' },
    }),
  );
});

it.each([
  ['2026-10-01T14:30:00.123456Z', '2026-10-01T14:30:00.123'],
  ['2026-10-01T14:30:00.123000Z', '2026-10-01T14:30:00.123'],
  ['2026-10-01T14:30:00.120001Z', '2026-10-01T14:30:00.12'],
  ['2026-10-01T14:30:00.000000Z', '2026-10-01T14:30'],
  ['2026-10-01T14:30:05Z', '2026-10-01T14:30:05'],
  [null, ''],
])(
  'displays %s in a native datetime control while preserving the unchanged timestamp',
  async (timestamp, display) => {
    const dto = aPressDTO();
    dto.entries[0]!.published_at = timestamp;
    const { page, plan } = fixture(toPageContent(dto));
    const edit = plan({
      type: PageCollection.ContentEntries,
      id: dto.entries[0]!.id,
    })!;
    const input = document.createElement('input');
    input.type = 'datetime-local';
    input.value = edit.draft.fields.find(
      (item) => item.key === Key.PublishedAt,
    )!.value;
    expect(input.value).toBe(display);
    await edit.save(edit.draft);
    expect(page.entries.update).toHaveBeenLastCalledWith(
      dto.entries[0]!.id,
      expect.objectContaining({ publishedAt: timestamp }),
    );
    await edit.save(
      change(edit.draft, Key.PublishedAt, '2026-11-01T10:15:30.456'),
    );
    expect(page.entries.update).toHaveBeenLastCalledWith(
      dto.entries[0]!.id,
      expect.objectContaining({ publishedAt: '2026-11-01T10:15:30.456Z' }),
    );
  },
);

it('retains explicit submillisecond values supplied to the domain editor', async () => {
  const dto = aPressDTO();
  const { page, plan } = fixture(toPageContent(dto));
  const edit = plan({
    type: PageCollection.ContentEntries,
    id: dto.entries[0]!.id,
  })!;
  await edit.save(
    change(edit.draft, Key.PublishedAt, '2026-11-01T10:15:30.123456'),
  );
  expect(page.entries.update).toHaveBeenLastCalledWith(
    dto.entries[0]!.id,
    expect.objectContaining({ publishedAt: '2026-11-01T10:15:30.123456Z' }),
  );
});

it('hides stream captions and facts, preserving only the values that still belong to this entry and image', async () => {
  const dto = aStreamingDTO();
  const { page, plan } = fixture(toPageContent(dto));
  const id = dto.entries[0]!.id;
  const edit = plan({ type: PageCollection.ContentEntries, id })!;
  const create = plan({ type: PageCollection.ContentEntries, id: null })!;
  for (const { draft } of [edit, create]) {
    expect(draft.rows).toBeNull();
    expect(draft.fields.map((item) => item.key)).not.toContain(Key.Caption);
  }
  await edit.save(change(edit.draft, Key.Title, 'Updated title'));
  expect(page.entries.update).toHaveBeenLastCalledWith(
    id,
    expect.objectContaining({
      title: 'Updated title',
      image,
      metadata: entry.metadata,
    }),
  );
  const replacement = { ...edit.draft.image!.asset!, id: 'replacement' };
  await edit.save({
    ...change(edit.draft, Key.AltText, 'New stream image'),
    image: { asset: replacement, required: true },
  });
  expect(page.entries.update).toHaveBeenLastCalledWith(
    id,
    expect.objectContaining({
      image: {
        assetId: replacement.id,
        altText: 'New stream image',
        caption: '',
      },
      metadata: entry.metadata,
    }),
  );
  await create.save(create.draft);
  expect(page.entries.create).toHaveBeenLastCalledWith(
    expect.objectContaining({ image: null, metadata: [] }),
  );
});

it('requests responsive images for practice and both release editors', () => {
  const { plan } = fixture(toPageContent(aMusicDTO()));
  expect(plan({ type: 'practice' })?.responsiveImage).toBe(true);
  for (const id of [null, aReleaseDTO().id]) {
    expect(plan({ type: PageCollection.Releases, id })?.responsiveImage).toBe(
      true,
    );
  }
});

it('requests responsive artwork when creating or editing a role, press item, or stream', () => {
  for (const dto of [aVoiceoverDTO(), aPressDTO(), aStreamingDTO()]) {
    const { plan } = fixture(toPageContent(dto));
    for (const id of [null, '00000000-0000-4000-8000-000000000028']) {
      expect(
        plan({ type: PageCollection.ContentEntries, id })?.responsiveImage,
      ).toBe(true);
    }
    expect(
      plan({ type: PageCollection.ContentEntries, id: 'missing' }),
    ).toBeNull();
  }
});
