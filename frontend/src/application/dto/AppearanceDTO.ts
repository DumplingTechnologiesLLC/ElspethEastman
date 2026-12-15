import type { OrderedPageRecordDTO, PageScopeDTO } from './PageDTO';

export interface AppearanceDTO extends OrderedPageRecordDTO {
  revision: string;
  year: string;
  title: string;
  format: string;
  url: string | null;
}
export interface AppearanceInputDTO extends PageScopeDTO {
  revision?: string;
  year: string;
  title: string;
  format: string;
  url: string | null;
}
