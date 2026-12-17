import type { Link, LinkInput } from './Link';

export enum PageKind {
  Home = 'home',
  Voiceover = 'voiceover',
  Music = 'music',
  Streaming = 'streaming',
  Press = 'press',
  Bio = 'bio',
}

export type PageId = string;

export interface Page<Kind extends PageKind = PageKind> {
  readonly id: PageId;
  readonly kind: Kind;
  readonly title: string;
  readonly slug: string;
  readonly primaryAction: Link | null;
}

export interface PageScope {
  readonly pageId: PageId;
}
export interface KeyedPageScope extends PageScope {
  readonly key: string;
}
export interface OrderedPageRecord extends PageScope {
  readonly revision: string;
  readonly id: string;
  readonly sortOrder: number;
}

/** A draft always retains the original value of each field it replaces. */
export interface Change<T> {
  readonly expected: T;
  readonly value: T;
}

export interface PageMetadataInput {
  readonly title?: Change<string>;
  readonly slug?: Change<string>;
  readonly primaryAction?: Change<LinkInput | null>;
}

export type RecordChanges<T> = Partial<Omit<T, 'pageId'>> & {
  readonly expectedRevision: string;
};

export const NAVIGATION_KINDS = [
  PageKind.Voiceover,
  PageKind.Music,
  PageKind.Streaming,
  PageKind.Press,
  PageKind.Bio,
] as const;
export const EXPLORE_KINDS = [
  PageKind.Voiceover,
  PageKind.Music,
  PageKind.Streaming,
  PageKind.Press,
] as const;
