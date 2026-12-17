import type { ImageUseDTO, ImageUseInputDTO } from './MediaAssetDTO';
import type { KeyedPageScopeDTO } from './PageDTO';

export interface PageImageDTO extends KeyedPageScopeDTO {
  revision: string;
  image: ImageUseDTO;
}
export interface PageImageInputDTO extends KeyedPageScopeDTO {
  revision: string;
  image: ImageUseInputDTO;
}
