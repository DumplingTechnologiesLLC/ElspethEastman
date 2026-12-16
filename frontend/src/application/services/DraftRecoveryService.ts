import type {
  DraftRecovery,
  DraftStorage,
} from '../../domain/ports/DraftRecovery';
import type { ContentDraft } from '../../domain/models/ContentEditor';
import { Store } from './Store';

const key = 'portfolio.editor.text.v1';

// Keep one reviewable copy in this tab. A reload creates a fresh editor plan
// with fresh revisions. Never apply an earlier draft to that plan implicitly.
export class DraftRecoveryService
  extends Store<string | null>
  implements DraftRecovery
{
  private editing = false;
  constructor(private storage?: DraftStorage) {
    super(storage?.getItem(key) ?? null);
  }

  record(draft: ContentDraft | null) {
    if (!draft) {
      if (this.editing) this.discard();
      return;
    }
    if (!this.editing) {
      this.discard();
      this.editing = true;
    }
    const text = [
      draft.title,
      ...draft.fields.map((field) => [field.label, field.value].join('\n')),
      ...(draft.rows?.items.map((row) => [row.label, row.value].join('\n')) ??
        []),
    ].join('\n\n');
    try {
      this.storage?.setItem(key, text);
    } catch {
      // A full tab store must never block typing or leave an older copy
      // presented as the most recent edit.
      this.storage!.removeItem(key);
    }
  }

  discard = () => {
    this.editing = false;
    this.storage?.removeItem(key);
    this.set(null);
  };
}
