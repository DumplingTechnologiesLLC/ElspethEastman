import type { OrderedPageRecord, PageScope } from './Page';

export interface BioChapterInput extends PageScope {
  readonly expectedRevision?: string;
  readonly eyebrow: string;
  readonly heading: string;
  readonly body: string;
}
export interface BioChapter
  extends Omit<BioChapterInput, 'expectedRevision'>, OrderedPageRecord {
  readonly revision: string;
}
