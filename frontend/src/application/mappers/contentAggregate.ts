import { PageKind } from '../../domain/models/Page';
import type {
  PageContent,
  SharedPageContent,
} from '../../domain/models/PageContent';
import type {
  PageContentDTO,
  SharedPageContentDTO,
} from '../dto/PageContentDTO';
import type { PageDTO, PageKindDTO, PageScopeDTO } from '../dto/PageDTO';
import { toContentEntry, toFeaturedItem } from './contentEntry';
import {
  toAppearance,
  toBioChapter,
  toCurrentItem,
  toStreamClip,
} from './contentCollections';
import { toMusicFeature, toMusicRelease } from './contentMusic';
import { toPage } from './contentPage';
import type { DomainPageKind } from './contentPage';
import { toEyebrow, toPageCopy, toPageImage, toTrivia } from './contentShared';

function ownedRecord<T extends PageScopeDTO>(page: PageDTO, record: T): T {
  if (!record.page_id || record.page_id !== page.id)
    throw new Error('Page ownership mismatch');
  return record;
}

function pageRows<T extends PageScopeDTO, R>(
  page: PageDTO,
  rows: readonly T[],
  map: (row: T) => R,
): R[] {
  return rows.map((row) => map(ownedRecord(page, row)));
}

function shared<Kind extends PageKindDTO>(
  dto: SharedPageContentDTO<Kind>,
): SharedPageContent<DomainPageKind<Kind>> {
  return {
    page: toPage(dto.page),
    copy: pageRows(dto.page, dto.copy, toPageCopy),
    images: pageRows(dto.page, dto.images, toPageImage),
    eyebrows: pageRows(dto.page, dto.eyebrows, toEyebrow),
    trivia: pageRows(dto.page, dto.trivia, toTrivia),
  };
}

function hasKind<Kind extends PageKindDTO>(
  dto: PageContentDTO,
  kind: Kind,
): dto is Extract<PageContentDTO, { page: PageDTO<Kind> }> {
  return dto.page.kind === kind;
}

export function toPageContent(dto: PageContentDTO): PageContent {
  if (hasKind(dto, 'home')) return { ...shared(dto), kind: PageKind.Home };
  if (hasKind(dto, 'voiceover'))
    return {
      ...shared(dto),
      kind: PageKind.Voiceover,
      roles: pageRows(dto.page, dto.roles, toContentEntry),
      feature: toFeaturedItem(ownedRecord(dto.page, dto.feature)),
    };
  if (hasKind(dto, 'music'))
    return {
      ...shared(dto),
      kind: PageKind.Music,
      feature: toMusicFeature(ownedRecord(dto.page, dto.feature)),
      releases: pageRows(dto.page, dto.releases, toMusicRelease),
    };
  if (hasKind(dto, 'streaming'))
    return {
      ...shared(dto),
      kind: PageKind.Streaming,
      entries: pageRows(dto.page, dto.entries, toContentEntry),
      clips: pageRows(dto.page, dto.clips, toStreamClip),
      feature: toFeaturedItem(ownedRecord(dto.page, dto.feature)),
    };
  if (hasKind(dto, 'press'))
    return {
      ...shared(dto),
      kind: PageKind.Press,
      entries: pageRows(dto.page, dto.entries, toContentEntry),
      appearances: pageRows(dto.page, dto.appearances, toAppearance),
      feature: toFeaturedItem(ownedRecord(dto.page, dto.feature)),
    };
  if (hasKind(dto, 'bio'))
    return {
      ...shared(dto),
      kind: PageKind.Bio,
      chapters: pageRows(dto.page, dto.chapters, toBioChapter),
      currentItems: pageRows(dto.page, dto.current_items, toCurrentItem),
    };
  throw new Error('Unsupported page aggregate');
}
