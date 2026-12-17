import { expect, it } from 'vitest';
import { anEntryDTO } from '../../../../../test/contentFixtures';
import { mockServices } from '../../../../../test/mockServices';
import { toContentEntry } from '../contentEntry';
import { workEntry } from '../workEntry';
it('projects public data and canonical feature intents without copying server metadata IDs', () => {
  const { page, editor } = mockServices();
  const dto = anEntryDTO();
  dto.image!.asset.sources = [
    { width: 480, url: '/small.webp' },
    { width: 800, url: '/medium.webp' },
  ];
  const entry = toContentEntry(dto);
  const publicView = workEntry(
    entry,
    page,
    editor,
    false,
    ['00000000-0000-4000-8000-000000000028'],
    0,
  );
  expect(publicView).toMatchObject({
    actions: null,
    badge: null,
    image: {
      altText: 'Portrait',
      srcSet: '/small.webp 480w, /medium.webp 800w',
    },
    metadata: [{ key: 'details', label: 'Details', value: 'Character detail' }],
  });
  expect(publicView.metadata[0]).not.toHaveProperty('id');
  const cms = workEntry(
    entry,
    page,
    editor,
    true,
    ['00000000-0000-4000-8000-000000000028'],
    0,
  );
  cms.actions!.feature!.apply();
  expect(page.feature).toHaveBeenLastCalledWith(entry.id);
  const featured = workEntry(
    { ...entry, isFeatured: true },
    page,
    editor,
    true,
    ['00000000-0000-4000-8000-000000000028'],
    0,
  );
  expect(featured.badge).toBe('Featured');
  expect(featured.actions!.feature!.label).toBe('Remove feature');
  featured.actions!.feature!.apply();
  expect(page.feature).toHaveBeenLastCalledWith(null);
  const imageless = workEntry(
    { ...entry, image: null, publishedAt: '2026-11-15T23:30:00-05:00' },
    page,
    editor,
    true,
    ['00000000-0000-4000-8000-000000000028'],
    0,
  );
  expect(imageless).toMatchObject({
    image: null,
    publication: 'November 16, 2026',
    actions: { feature: null },
  });
  expect(
    workEntry(
      { ...entry, image: null, isFeatured: true },
      page,
      editor,
      true,
      ['00000000-0000-4000-8000-000000000028'],
      0,
    ).actions!.feature,
  ).not.toBeNull();
});
