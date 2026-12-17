import type {
  ContentEntry,
  EntryMetadata,
  FeaturedItem,
} from '../../domain/models/ContentEntry';
import type {
  ContentEntryDTO,
  EntryMetadataDTO,
  FeaturedItemDTO,
} from '../dto/ContentEntryDTO';
import { toOptionalLink } from './contentLinks';
import { toImageUse } from './contentMedia';
import { toOrderedPageRecord } from './contentPage';

// Django emits UTC timestamps with up to six fractional digits.
const utcTimestamp =
  /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

function publicationTime(value: string | null): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !utcTimestamp.test(value))
    throw new Error('Invalid publication timestamp');
  // Date can roll impossible dates into the next month. Compare whole seconds
  // and keep the original string so editing preserves sub-millisecond precision.
  const date = new Date(value);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 19) !== value.slice(0, 19)
  )
    throw new Error('Invalid publication timestamp');
  return value;
}

export function toEntryMetadata(dto: EntryMetadataDTO): EntryMetadata {
  return {
    id: dto.id,
    entryId: dto.entry_id,
    key: dto.key,
    label: dto.label,
    value: dto.value,
    sortOrder: dto.sort_order,
  };
}
export function toContentEntry(dto: ContentEntryDTO): ContentEntry {
  return {
    ...toOrderedPageRecord(dto),
    revision: dto.revision,
    title: dto.title,
    eyebrow: dto.eyebrow,
    description: dto.description,
    image: dto.image === null ? null : toImageUse(dto.image),
    action: toOptionalLink(dto.action),
    category: dto.category,
    publishedAt: publicationTime(dto.published_at),
    metadata: dto.metadata.map((fact) => {
      if (!fact.entry_id || fact.entry_id !== dto.id)
        throw new Error('Entry ownership mismatch');
      return toEntryMetadata(fact);
    }),
    isFeatured: dto.is_featured,
  };
}
export function toFeaturedItem(dto: FeaturedItemDTO): FeaturedItem {
  return { pageId: dto.page_id, itemId: dto.item_id };
}
