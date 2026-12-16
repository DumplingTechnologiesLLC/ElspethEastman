import type { ContentEditorController } from '../../domain/ports/ContentEditorController';
import type { ContentEditorState } from '../../domain/models/ContentEditor';
import {
  EditorFieldKey as Key,
  isImageDescription,
} from '../../domain/models/ContentEditor';
import type { MediaController } from '../../domain/ports/MediaController';
import type { UIAlerts } from '../../domain/ports/UIAlerts';
import { rejectContent } from '../../domain/models/ContentResult';
import type { ContentResult } from '../../domain/models/ContentResult';
import type { MediaAsset } from '../../domain/models/MediaAsset';
import type { IdentifierSource } from '../../domain/ports/IdentifierSource';
import type { EditorPlan } from './editing/EditorPlan';
import { validateDraft, value } from './editing/draft';
import { Store } from './Store';

const closed: ContentEditorState = {
  draft: null,
  saving: false,
  uploading: false,
  attributionLocked: false,
  confirmingDelete: false,
  error: null,
};

export class ContentEditorService
  extends Store<ContentEditorState>
  implements ContentEditorController
{
  private nextDetail = 1;
  private plan: EditorPlan | null = null;
  private version = 0;
  // A lost response leaves the draft open. Retry the same operation until it
  // succeeds or the editor opens a new draft.
  private createKey: string | undefined;
  private lastUpload: { identity: string; idempotencyKey: string } | undefined;
  constructor(
    private planFor: (
      target: Parameters<ContentEditorController['open']>[0],
    ) => EditorPlan | null,
    private media: Pick<MediaController, 'upload'>,
    private alerts: UIAlerts,
    private identifiers: IdentifierSource,
  ) {
    super(closed);
  }
  open: ContentEditorController['open'] = (target) => {
    if (this.getSnapshot().saving) return;
    const plan = this.planFor(target);
    if (plan === null) {
      this.alerts.show({
        title: 'Item unavailable',
        content:
          'This item is no longer available. Refresh the page and try again.',
        flavor: 'error',
      });
      return;
    }
    this.nextDetail = 1;
    this.version++;
    this.plan = plan;
    this.createKey = undefined;
    this.lastUpload = undefined;
    this.patch({ ...closed, draft: plan.draft });
  };
  cancel: ContentEditorController['cancel'] = (reason = 'dismiss') => {
    if (this.getSnapshot().saving && reason !== 'unmount') return;
    this.close();
  };
  private close() {
    this.version++;
    this.plan = null;
    this.lastUpload = undefined;
    this.patch(closed);
  }
  change: ContentEditorController['change'] = (key, next) => {
    const { draft, saving, uploading, attributionLocked } = this.getSnapshot();
    if (draft === null || saving) return;
    const attribution = key === Key.Credit || key === Key.SourceUrl;
    if (attribution && (uploading || attributionLocked)) return;
    if (uploading && draft.image?.asset && isImageDescription(key)) return;
    this.patch({
      draft: {
        ...draft,
        fields: draft.fields.map((item) =>
          item.key === key ? { ...item, value: next } : item,
        ),
      },
      error: null,
    });
  };
  addRow = () => {
    const { draft, saving } = this.getSnapshot();
    if (
      draft?.rows == null ||
      saving ||
      draft.rows.items.length >= draft.rows.max
    )
      return;
    // The server updates existing facts by key. Reserve original keys even
    // after removal and issue each new key only once during this draft.
    const original = this.plan!.draft.rows!;
    let key: string;
    do {
      key = `detail-${this.nextDetail++}`;
    } while (original.items.some((item) => item.key === key));
    this.patch({
      draft: {
        ...draft,
        rows: {
          ...draft.rows,
          items: [...draft.rows.items, { key, label: '', value: '' }],
        },
      },
      error: null,
    });
  };
  changeRow: ContentEditorController['changeRow'] = (key, field, next) => {
    const { draft, saving } = this.getSnapshot();
    if (draft?.rows == null || saving) return;
    this.patch({
      draft: {
        ...draft,
        rows: {
          ...draft.rows,
          items: draft.rows.items.map((item) =>
            item.key === key ? { ...item, [field]: next } : item,
          ),
        },
      },
      error: null,
    });
  };
  removeRow: ContentEditorController['removeRow'] = (key) => {
    const { draft, saving } = this.getSnapshot();
    if (draft?.rows == null || saving || draft.rows.requiredKeys.includes(key))
      return;
    this.patch({
      draft: {
        ...draft,
        rows: {
          ...draft.rows,
          items: draft.rows.items.filter((item) => item.key !== key),
        },
      },
      error: null,
    });
  };
  removeImage = () => {
    const { draft, saving, uploading } = this.getSnapshot();
    if (draft?.image == null || saving || uploading) return;
    this.lastUpload = undefined;
    this.patch({
      draft: {
        ...draft,
        fields: draft.fields.map((item) =>
          item.key === Key.Credit ||
          item.key === Key.SourceUrl ||
          isImageDescription(item.key)
            ? { ...item, value: '' }
            : item,
        ),
        image: { ...draft.image, asset: null },
      },
      attributionLocked: false,
      error: null,
    });
  };
  moveRow: ContentEditorController['moveRow'] = (key, direction) => {
    const { draft, saving } = this.getSnapshot();
    if (draft?.rows == null || saving) return;
    const from = draft.rows.items.findIndex((item) => item.key === key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= draft.rows.items.length) return;
    const items = [...draft.rows.items];
    [items[from], items[to]] = [items[to]!, items[from]!];
    this.patch({
      draft: { ...draft, rows: { ...draft.rows, items } },
      error: null,
    });
  };
  upload: ContentEditorController['upload'] = async (file) => {
    const { draft, saving, uploading, attributionLocked } = this.getSnapshot();
    if (draft?.image == null || saving || uploading || attributionLocked)
      return;
    const version = this.version;
    this.patch({ uploading: true, error: null });
    let result: ContentResult<MediaAsset>;
    try {
      const input = {
        file,
        credit: value(draft, Key.Credit),
        sourceUrl: value(draft, Key.SourceUrl),
      };
      result = await this.media.upload(input, (digest) => {
        if (version !== this.version) return null;
        // Reselection creates a new File. Keep only the receipt identity, never
        // a handle to a file that may have moved or disappeared on disk.
        const identity = JSON.stringify([
          digest,
          file.type,
          input.credit,
          input.sourceUrl,
        ]);
        if (this.lastUpload?.identity !== identity)
          this.lastUpload = {
            identity,
            idempotencyKey: this.identifiers.next(),
          };
        return this.lastUpload.idempotencyKey;
      });
    } catch {
      result = rejectContent('Could not upload this image. Please try again.');
    }
    if (version !== this.version) return;
    if (result.ok) this.lastUpload = undefined;
    const current = this.getSnapshot().draft!;
    this.patch(
      result.ok
        ? {
            uploading: false,
            attributionLocked: true,
            draft: {
              ...current,
              fields: current.fields.map((item) => {
                if (
                  current.image!.asset !== null &&
                  isImageDescription(item.key)
                )
                  return { ...item, value: '' };
                if (item.key === Key.Credit)
                  return { ...item, value: result.value.credit };
                if (item.key === Key.SourceUrl)
                  return { ...item, value: result.value.sourceUrl };
                return item;
              }),
              image: { ...current.image!, asset: result.value },
            },
          }
        : { uploading: false, error: result.error },
    );
  };
  save = async () => {
    const { draft, saving, uploading, attributionLocked } = this.getSnapshot();
    if (draft === null || saving || uploading) return;
    const error = validateDraft(draft, attributionLocked);
    if (error !== null) {
      this.patch({ error });
      return;
    }
    await this.commit(() => {
      this.createKey ??= this.identifiers.next();
      return this.plan!.save(draft, { idempotencyKey: this.createKey });
    });
  };
  confirmDelete = (confirm: boolean) => {
    const { draft, saving, uploading } = this.getSnapshot();
    if (draft === null || saving || uploading || !draft.canDelete) return;
    this.patch({ confirmingDelete: confirm, error: null });
  };
  remove = async () => {
    const { confirmingDelete, saving, uploading } = this.getSnapshot();
    const remove = this.plan?.remove;
    if (!confirmingDelete || saving || uploading || remove === undefined)
      return;
    await this.commit(remove);
  };
  private async commit(request: () => Promise<ContentResult<unknown>>) {
    const version = this.version;
    this.patch({ saving: true, error: null });
    let result: ContentResult<unknown>;
    try {
      result = await request();
    } catch {
      result = rejectContent('Could not save changes. Please try again.');
    }
    if (version !== this.version) return;
    if (result.ok) this.close();
    else this.patch({ saving: false, error: result.error });
  }
}
