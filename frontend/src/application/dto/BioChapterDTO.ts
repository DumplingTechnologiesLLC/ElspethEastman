import type { OrderedPageRecordDTO, PageScopeDTO } from './PageDTO';

export interface BioChapterDTO extends OrderedPageRecordDTO {
  revision: string;
  eyebrow: string;
  heading: string;
  body: string;
}
export interface BioChapterInputDTO extends PageScopeDTO {
  revision?: string;
  eyebrow: string;
  heading: string;
  body: string;
}
