import type { Readable } from './Readable';

export interface DraftRecovery extends Readable<string | null> {
  discard: () => void;
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
