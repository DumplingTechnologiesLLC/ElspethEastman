import { expect, it } from 'vitest';
import {
  cases,
  action,
  image,
  imageDTO,
  eyebrow,
  trivia,
  entry,
  release,
  clip,
  appearance,
  chapter,
  current,
} from '../../../../../test/contentWriteCases';
import { CopyKind } from '../../../domain/models/PageCopy';
import { PageCollection } from '../../../domain/models/PageCollection';
import { writeContentEntry } from '../writeContentEntry';
import { writePractice, writeRelease } from '../writeMusic';
import {
  writeAppearance,
  writeChapter,
  writeClip,
  writeCurrentItem,
} from '../writePageCollections';
import {
  writeCopy,
  writeCopyChanges,
  writeEyebrow,
  writeFeature,
  writeMetadata,
  writeOrder,
  writePageImage,
  writeTrivia,
} from '../writeSharedContent';

const writers = {
  eyebrows: {
    full: () => writeEyebrow(eyebrow),
    empty: () => writeEyebrow({}),
  },
  trivia: { full: () => writeTrivia(trivia), empty: () => writeTrivia({}) },
  entries: {
    full: () => writeContentEntry(entry),
    empty: () => writeContentEntry({}),
  },
  releases: {
    full: () => writeRelease(release),
    empty: () => writeRelease({}),
  },
  clips: { full: () => writeClip(clip), empty: () => writeClip({}) },
  appearances: {
    full: () => writeAppearance(appearance),
    empty: () => writeAppearance({}),
  },
  chapters: {
    full: () => writeChapter(chapter),
    empty: () => writeChapter({}),
  },
  'current items': {
    full: () => writeCurrentItem(current),
    empty: () => writeCurrentItem({}),
  },
};

it.each(cases)(
  'whitelists the $name write shape and omits unchanged fields',
  (testCase) => {
    const writer = writers[testCase.name];
    expect(writer.full()).toEqual(testCase.body);
    expect(writer.empty()).toEqual({});
  },
);

it('includes the original row revision in each page collection edit', () => {
  const edit = { expectedRevision: 'original' };
  expect(writeClip(edit)).toEqual({ revision: 'original' });
  expect(writeAppearance({ ...edit, url: null })).toEqual({
    revision: 'original',
    url: null,
  });
  expect(writeChapter(edit)).toEqual({ revision: 'original' });
  expect(writeCurrentItem({ ...edit, link: null })).toEqual({
    revision: 'original',
    link: null,
  });
});

it('keeps page identity out of metadata edits and distinguishes omission from clearing', () => {
  const input = {
    title: 'Characters',
    slug: 'characters',
    primaryAction: action,
    id: '00000000-0000-4000-8000-000000000002',
    kind: 'voiceover',
  };
  expect(writeMetadata(input)).toEqual({
    title: 'Characters',
    slug: 'characters',
    primary_action: action,
  });
  expect(writeMetadata({ primaryAction: null })).toEqual({
    primary_action: null,
  });
  expect(writeMetadata({})).toEqual({});
});

it('keeps copy addresses required without allowing an update to move sections', () => {
  const input = {
    pageId: '00000000-0000-4000-8000-000000000001',
    key: 'intro',
    section: 'intro',
    kind: CopyKind.Body,
    value: 'Text',
    id: '00000000-0000-4000-8000-00000000001e',
    sortOrder: 4,
  };
  expect(writeCopy(input)).toEqual({
    page_id: '00000000-0000-4000-8000-000000000001',
    key: 'intro',
    section: 'intro',
    kind: 'body',
    value: 'Text',
  });
  expect(writeCopyChanges(input)).toEqual({
    page_id: '00000000-0000-4000-8000-000000000001',
    key: 'intro',
    kind: 'body',
    value: 'Text',
  });
  expect(
    writeCopyChanges({
      pageId: '00000000-0000-4000-8000-000000000001',
      key: 'intro',
    }),
  ).toEqual({
    page_id: '00000000-0000-4000-8000-000000000001',
    key: 'intro',
  });
  expect(
    writePageImage({
      pageId: '00000000-0000-4000-8000-000000000001',
      key: 'hero',
      expectedRevision: 'hero-revision',
      image,
    }),
  ).toEqual({
    page_id: '00000000-0000-4000-8000-000000000001',
    key: 'hero',
    revision: 'hero-revision',
    image: imageDTO,
  });
});

it('preserves explicit nulls and empty fact replacement without leaking nested record identity', () => {
  expect(
    writeContentEntry({
      image: null,
      action: null,
      metadata: [],
      category: 'Interview',
      publishedAt: '2026-10-01T14:30:00Z',
    }),
  ).toEqual({
    image: null,
    action: null,
    metadata: [],
    category: 'Interview',
    published_at: '2026-10-01T14:30:00Z',
  });
  expect(writeCurrentItem({ link: null })).toEqual({ link: null });
  expect(writeContentEntry(entry).metadata).toEqual([
    { key: 'details', label: 'Detail', value: 'Text' },
  ]);
});

it('maps complete practice values and copies collection order while preserving hero identity', () => {
  expect(
    writePractice({
      pageId: '00000000-0000-4000-8000-000000000003',
      expectedRevision: 'original-practice-revision',
      eyebrow: 'Practice',
      title: 'Cello',
      description: 'Notes',
      image,
      facts: [{ label: 'Focus', value: 'Bowing' }],
      action,
    }),
  ).toEqual({
    page_id: '00000000-0000-4000-8000-000000000003',
    revision: 'original-practice-revision',
    eyebrow: 'Practice',
    title: 'Cello',
    description: 'Notes',
    image: imageDTO,
    facts: [{ label: 'Focus', value: 'Bowing' }],
    action,
  });
  const ids = [
    '00000000-0000-4000-8000-000000000029',
    '00000000-0000-4000-8000-000000000028',
  ];
  const order = writeOrder({
    pageId: '00000000-0000-4000-8000-000000000002',
    collection: PageCollection.ContentEntries,
    section: null,
    expectedIds: [ids[1]!, ids[0]!],
    orderedIds: ids,
  });
  ids.reverse();
  expect(order).toEqual({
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
  });
  expect(
    writeFeature({
      pageId: '00000000-0000-4000-8000-000000000002',
      itemId: '00000000-0000-4000-8000-000000000028',
      targetRevision: 'original-entry-revision',
      expectedItemId: null,
    }),
  ).toEqual({
    page_id: '00000000-0000-4000-8000-000000000002',
    item_id: '00000000-0000-4000-8000-000000000028',
    target_revision: 'original-entry-revision',
    expected_item_id: null,
  });
  expect(
    writeFeature({
      pageId: '00000000-0000-4000-8000-000000000002',
      itemId: null,
      targetRevision: null,
      expectedItemId: '00000000-0000-4000-8000-000000000028',
    }),
  ).toEqual({
    page_id: '00000000-0000-4000-8000-000000000002',
    item_id: null,
    target_revision: null,
    expected_item_id: '00000000-0000-4000-8000-000000000028',
  });
});

it('carries the original shared record and action snapshots only on guarded writes', () => {
  const expectedRevision = 'original';
  expect(writeEyebrow({ label: 'Label', expectedRevision })).toEqual({
    label: 'Label',
    revision: expectedRevision,
  });
  expect(writeTrivia({ value: 'Value', expectedRevision })).toEqual({
    value: 'Value',
    revision: expectedRevision,
  });
  expect(
    writeCopyChanges({ pageId: 'page', key: 'intro', expectedRevision }),
  ).toEqual({ page_id: 'page', key: 'intro', revision: expectedRevision });
  expect(
    writeMetadata({ primaryAction: null, expectedPrimaryAction: action }),
  ).toEqual({ primary_action: null, expected_primary_action: action });
  expect(
    writeMetadata({ primaryAction: action, expectedPrimaryAction: null }),
  ).toEqual({ primary_action: action, expected_primary_action: null });
});
