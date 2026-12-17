import type { LinkInput } from '../../domain/models/Link';
import type { ImageUseInput } from '../../domain/models/MediaAsset';
import type { PageMetadataInput } from '../../domain/models/Page';
import type { CopyChanges, CopyInput } from '../../domain/models/PageCopy';
import type { PageImageInput } from '../../domain/models/PageImage';
import type { EyebrowInput } from '../../domain/models/Eyebrow';
import type { TriviaInput } from '../../domain/models/Trivia';
import type { FeaturedItemInput } from '../../domain/models/ContentEntry';
import type { CollectionOrderInput } from '../../domain/models/PageCollection';
import type { LinkInputDTO } from '../dto/LinkDTO';
import type { ImageUseInputDTO } from '../dto/MediaAssetDTO';
import type { PageMetadataInputDTO } from '../dto/PageDTO';
import type { CopyChangesDTO, CopyInputDTO } from '../dto/PageCopyDTO';
import type { PageImageInputDTO } from '../dto/PageImageDTO';
import type { EyebrowInputDTO } from '../dto/EyebrowDTO';
import type { TriviaInputDTO } from '../dto/TriviaDTO';
import type { FeaturedItemInputDTO } from '../dto/ContentEntryDTO';
import type { CollectionOrderInputDTO } from '../dto/PageCollectionDTO';
import { mapNullable, suppliedField } from './writeFields';

export function writeLink(input: LinkInput): LinkInputDTO {
  return { label: input.label, url: input.url };
}
export function writeImage(input: ImageUseInput): ImageUseInputDTO {
  return {
    asset_id: input.assetId,
    alt_text: input.altText,
    caption: input.caption,
  };
}

export function writeMetadata(input: PageMetadataInput): PageMetadataInputDTO {
  const { title, slug, primaryAction } = input;
  return {
    ...(title && { title: title.value, expected_title: title.expected }),
    ...(slug && { slug: slug.value, expected_slug: slug.expected }),
    ...(primaryAction && {
      primary_action: mapNullable(primaryAction.value, writeLink),
      expected_primary_action: mapNullable(primaryAction.expected, writeLink),
    }),
  };
}
export function writeCopy(input: CopyInput): CopyInputDTO {
  return {
    page_id: input.pageId,
    key: input.key,
    section: input.section,
    kind: input.kind,
    value: input.value,
  };
}
const copyField = suppliedField<Pick<CopyChangesDTO, 'kind' | 'value'>>();
export function writeCopyChanges(input: CopyChanges): CopyChangesDTO {
  return {
    page_id: input.pageId,
    key: input.key,
    revision: input.expectedRevision,
    ...copyField('kind', input.kind),
    ...copyField('value', input.value),
  };
}
export function writePageImage(input: PageImageInput): PageImageInputDTO {
  return {
    page_id: input.pageId,
    key: input.key,
    revision: input.expectedRevision,
    image: writeImage(input.image),
  };
}
const eyebrowField = suppliedField<Omit<EyebrowInputDTO, 'page_id'>>();
export function writeEyebrow(
  input: Partial<Omit<EyebrowInput, 'pageId'>>,
): Partial<Omit<EyebrowInputDTO, 'page_id'>> {
  return {
    ...eyebrowField('label', input.label),
  };
}
const triviaField = suppliedField<Omit<TriviaInputDTO, 'page_id'>>();
export function writeTrivia(
  input: Partial<Omit<TriviaInput, 'pageId'>>,
): Partial<Omit<TriviaInputDTO, 'page_id'>> {
  return {
    ...triviaField('label', input.label),
    ...triviaField('value', input.value),
  };
}
export function writeFeature(input: FeaturedItemInput): FeaturedItemInputDTO {
  return {
    page_id: input.pageId,
    item_id: input.itemId,
    target_revision: input.targetRevision,
    expected_item_id: input.expectedItemId,
  };
}
export function writeOrder(
  input: CollectionOrderInput,
): CollectionOrderInputDTO {
  return {
    page_id: input.pageId,
    collection: input.collection,
    section: input.section,
    expected_ids: [...input.expectedIds],
    ordered_ids: [...input.orderedIds],
  };
}
