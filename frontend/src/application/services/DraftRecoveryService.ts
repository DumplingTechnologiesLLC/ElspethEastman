import type {
  DraftRecovery,
  DraftStorage,
} from '../../domain/ports/DraftRecovery';
import type { SessionLifecycle } from '../../domain/ports/Session';
import type { ContentDraft } from '../../domain/models/ContentEditor';
import { Store } from './Store';

const key = 'portfolio.editor.text.v2';

// Keep one reviewable text copy in this tab. Only a server-verified editor
// can recover it. A fresh editor plan always starts with fresh revisions.
export class DraftRecoveryService
  extends Store<string | null>
  implements DraftRecovery, SessionLifecycle
{
  private owner: string | null = null;
  private editing: string | null = null;

  constructor(private storage?: DraftStorage) {
    super(null);
    // Previous backups carried no account identity.
    storage?.removeItem('portfolio.editor.text.v1');
  }

  verified(editorId: string) {
    if (this.owner === editorId) return;
    if (this.owner !== null) this.discard();
    this.owner = editorId;
    if (this.editing !== null) {
      // Typing can begin while the first session check is still pending.
      this.save(this.editing);
      return;
    }
    const stored = this.storage?.getItem(key);
    if (!stored) return;
    try {
      const copy = JSON.parse(stored);
      if (copy?.owner === editorId && typeof copy.text === 'string') {
        this.set(copy.text);
        return;
      }
    } catch {
      // A corrupt copy is unusable.
    }
    this.discard();
  }

  expired() {
    // Detach before the editor unmounts so its cleanup cannot erase the copy.
    this.owner = null;
    this.editing = null;
    this.set(null);
  }

  signedOut() {
    this.owner = null;
    this.discard();
  }

  record(draft: ContentDraft | null) {
    if (!draft) {
      if (this.editing !== null) this.discard();
      return;
    }
    if (this.editing === null) this.discard();
    this.editing = [
      draft.title,
      ...draft.fields.map((field) => [field.label, field.value].join('\n')),
      ...(draft.rows?.items.map((row) => [row.label, row.value].join('\n')) ??
        []),
    ].join('\n\n');
    if (this.owner !== null) this.save(this.editing);
  }

  private save(text: string) {
    try {
      this.storage?.setItem(key, JSON.stringify({ owner: this.owner, text }));
    } catch {
      // A full tab store must never block typing or leave an older copy
      // presented as the most recent edit.
      this.storage!.removeItem(key);
    }
  }

  discard = () => {
    this.editing = null;
    this.storage?.removeItem(key);
    this.set(null);
  };
}
