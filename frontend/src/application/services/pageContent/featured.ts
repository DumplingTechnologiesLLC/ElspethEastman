import type {
  ContentEntry,
  FeaturedItem,
} from '../../../domain/models/ContentEntry';
import type { MusicFeature } from '../../../domain/models/MusicFeature';
import { PageKind } from '../../../domain/models/Page';
import type {
  PageContent,
  PressContent,
  StreamingContent,
  VoiceoverContent,
} from '../../../domain/models/PageContent';
import { upsertRecord, withoutRecord } from './shared';

export function isFeaturedPage(
  content: PageContent,
): content is VoiceoverContent | StreamingContent | PressContent {
  return (
    content.kind === PageKind.Voiceover ||
    content.kind === PageKind.Streaming ||
    content.kind === PageKind.Press
  );
}

export function withEntry(
  content: PageContent,
  entry: ContentEntry,
): PageContent | null {
  if (
    !isFeaturedPage(content) ||
    entry.pageId !== content.page.id ||
    (entry.isFeatured && entry.image === null)
  )
    return content;
  const rows =
    content.kind === PageKind.Voiceover ? content.roles : content.entries;
  const updated = upsertRecord(rows, entry);
  if (updated === null) return null;
  const next =
    content.kind === PageKind.Voiceover
      ? { ...content, roles: updated }
      : { ...content, entries: updated };
  if (entry.isFeatured)
    return withFeaturedItem(next, {
      pageId: content.page.id,
      itemId: entry.id,
    });
  // The entry response tells us it was demoted, but omits the new selection.
  return next.feature.itemId === entry.id ? null : next;
}

export function withFeaturedItem(
  content: PageContent,
  feature: FeaturedItem,
): PageContent {
  if (!isFeaturedPage(content) || feature.pageId !== content.page.id)
    return content;
  const rows =
    content.kind === PageKind.Voiceover ? content.roles : content.entries;
  if (
    feature.itemId !== null &&
    !rows.some((entry) => entry.id === feature.itemId && entry.image !== null)
  )
    return content;
  const entries = rows.map((entry): ContentEntry => ({
    ...entry,
    isFeatured: entry.id === feature.itemId,
  }));
  return content.kind === PageKind.Voiceover
    ? { ...content, roles: entries, feature }
    : { ...content, entries, feature };
}

// Deleting the cached feature cannot tell us whether another editor selected a replacement.
export function withoutEntry(
  content: PageContent,
  id: string,
): PageContent | null {
  if (!isFeaturedPage(content)) return content;
  const rows =
    content.kind === PageKind.Voiceover ? content.roles : content.entries;
  if (!rows.some((row) => row.id === id)) return content;
  if (content.feature.itemId === id) return null;
  const remaining = withoutRecord(rows, id);
  return content.kind === PageKind.Voiceover
    ? { ...content, roles: remaining }
    : { ...content, entries: remaining };
}

export function withPractice(
  content: PageContent,
  feature: MusicFeature,
): PageContent {
  return content.kind === PageKind.Music && feature.pageId === content.page.id
    ? { ...content, feature }
    : content;
}
