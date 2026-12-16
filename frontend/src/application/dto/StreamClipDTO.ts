import type { LinkDTO, LinkInputDTO } from './LinkDTO';
import type { OrderedPageRecordDTO, PageScopeDTO } from './PageDTO';

export interface StreamClipDTO extends OrderedPageRecordDTO {
  revision: string;
  eyebrow: string;
  title: string;
  category: string;
  action: LinkDTO;
}
export interface StreamClipInputDTO extends PageScopeDTO {
  revision?: string;
  eyebrow: string;
  title: string;
  category: string;
  action: LinkInputDTO;
}
