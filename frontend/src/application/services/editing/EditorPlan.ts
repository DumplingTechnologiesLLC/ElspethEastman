import type { ContentDraft } from '../../../domain/models/ContentEditor';
import type { ContentResult } from '../../../domain/models/ContentResult';
import type { CreateIntent } from '../../../domain/ports/ContentRepository';
export interface EditorPlan {
  readonly responsiveImage?: boolean;
  readonly draft: ContentDraft;
  readonly save: (
    draft: ContentDraft,
    intent?: CreateIntent,
  ) => Promise<ContentResult<unknown>>;
  readonly remove?: () => Promise<ContentResult<void>>;
}
