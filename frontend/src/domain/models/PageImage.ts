import type { ImageUse, ImageUseInput } from './MediaAsset';
import type { KeyedPageScope } from './Page';

export interface PageImage extends KeyedPageScope {
  readonly revision: string;
  readonly image: ImageUse;
}
export interface PageImageInput extends KeyedPageScope {
  readonly expectedRevision: string;
  readonly image: ImageUseInput;
}
