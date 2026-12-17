import type { Unsubscribe } from './Unsubscribe';

export type PendingEdit = 'dirty' | 'saving' | null;

export interface Navigation {
  setPendingEdit: (state: PendingEdit) => void;
  location: () => string;
  go: (path: string) => void;
  replace: (path: string) => void;
  listen: (callback: () => void) => Unsubscribe;
}
