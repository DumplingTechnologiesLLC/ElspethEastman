import type { Method } from '../models/Method';

import type { Reply } from '../models/Reply';

export type WriteCondition =
  { readonly idempotencyKey: string } | { readonly expectedRevision: string };

export interface Http {
  request: <T>(
    path: string,
    method?: Method,
    body?: unknown,
    authenticated?: boolean,
    responseType?: 'json' | 'status' | 'content',
    condition?: WriteCondition,
  ) => Promise<Reply<T | null>>;
}
