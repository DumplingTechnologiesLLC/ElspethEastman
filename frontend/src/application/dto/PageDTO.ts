import type { LinkDTO, LinkInputDTO } from './LinkDTO';

export type PageKindDTO =
  'home' | 'voiceover' | 'music' | 'streaming' | 'press' | 'bio';
export interface PageDTO<Kind extends PageKindDTO = PageKindDTO> {
  id: string;
  kind: Kind;
  title: string;
  slug: string;
  primary_action: LinkDTO | null;
}
export interface PageScopeDTO {
  page_id: string;
}
export interface KeyedPageScopeDTO extends PageScopeDTO {
  key: string;
}
export interface OrderedPageRecordDTO extends PageScopeDTO {
  revision: string;
  id: string;
  sort_order: number;
}
export interface SiteDTO {
  pages: PageDTO[];
}
export interface PageMetadataInputDTO {
  title?: string;
  slug?: string;
  primary_action?: LinkInputDTO | null;
  expected_title?: string;
  expected_slug?: string;
  expected_primary_action?: LinkInputDTO | null;
}
