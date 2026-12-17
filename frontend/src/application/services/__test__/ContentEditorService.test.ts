import { expect, it, vi } from 'vitest';
import { mockServices } from '../../../../../test/mockServices';
import { aMediaAssetDTO } from '../../../../../test/contentFixtures';
import { toMediaAsset } from '../../mappers/contentMedia';
import { EditorFieldKey as Key } from '../../../domain/models/ContentEditor';
import type {
  ContentDraft,
  EditorTarget,
} from '../../../domain/models/ContentEditor';
import type { ContentResult } from '../../../domain/models/ContentResult';
import type { MediaAsset } from '../../../domain/models/MediaAsset';
import type { ContentRepository } from '../../../domain/ports/ContentRepository';
import { MediaService } from '../MediaService';
import { rejectContent } from '../../../domain/models/ContentResult';
import { emptyDraft, field, imageFields, value } from '../editing/draft';
import type { EditorPlan } from '../editing/EditorPlan';
import { ContentEditorService } from '../ContentEditorService';

const file = new File(['image'], 'image.png', { type: 'image/png' });
const asset = toMediaAsset(aMediaAssetDTO());
function fixture(
  draft: ContentDraft = emptyDraft(
    'Edit',
    [field(Key.Title, 'Title', 'Original')],
    true,
  ),
) {
  const { notifications, session } = mockServices();
  const save = vi
    .fn<EditorPlan['save']>()
    .mockResolvedValue({ ok: true, value: {} });
  const remove = vi
    .fn<NonNullable<EditorPlan['remove']>>()
    .mockResolvedValue({ ok: true, value: undefined });
  const upload = vi
    .fn<ContentRepository['upload']>()
    .mockResolvedValue({ ok: true, value: asset });
  const planFor = vi.fn<(target: EditorTarget) => EditorPlan | null>(() => ({
    draft,
    save,
    remove,
  }));
  let sequence = 0;
  const digest = vi.fn((input: File) => input.text());
  const media = new MediaService(
    { upload },
    notifications,
    session,
    digest,
    10,
  );
  const service = new ContentEditorService(planFor, media, notifications, {
    next: () => String(++sequence),
  });
  return {
    service,
    save,
    remove,
    upload,
    planFor,
    notifications,
    digest,
    media,
  };
}
it('passes the responsive image preference to the upload', async () => {
  const { service, upload, planFor, save } = fixture();
  planFor.mockReturnValue({ draft: rich, save, responsiveImage: true });
  service.open({ type: 'image', key: 'hero' });
  service.selectImage(file);
  service.change(Key.AltText, 'Home portrait');
  await service.save();
  expect(upload).toHaveBeenCalledWith(
    expect.objectContaining({ file, responsive: true }),
  );
});

const rich = {
  ...emptyDraft(
    'Edit',
    [field(Key.Title, 'Title', 'Original'), ...imageFields(null)],
    true,
  ),
  image: { asset: null, required: false },
  rows: {
    title: 'Details',
    max: 3,
    requiredKeys: ['outlet'],
    items: [
      { key: 'outlet', label: 'Outlet', value: 'Press' },
      { key: 'detail-1', label: 'One', value: 'First' },
    ],
  },
} satisfies ContentDraft;

async function attemptEdits(service: ContentEditorService) {
  service.change(Key.Title, 'Blocked');
  service.addRow();
  service.changeRow('outlet', 'value', 'Blocked');
  service.removeRow('detail-1');
  service.moveRow('outlet', 1);
  service.removeImage();
  service.confirmDelete(true);
  service.selectImage(file);
  await service.save();
  await service.remove();
}

it('contains actions while closed and rejects unavailable targets', async () => {
  const { service, planFor, notifications, save } = fixture();
  await attemptEdits(service);
  expect(service.getSnapshot().draft).toBeNull();
  expect(save).not.toHaveBeenCalled();
  planFor.mockReturnValueOnce(null);
  service.open({ type: 'settings' });
  expect(notifications.show).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Item unavailable' }),
  );
});

it('edits an isolated draft, validates before saving, retains failed values, and closes on canonical success', async () => {
  const { service, save } = fixture();
  service.open({ type: 'settings' });
  service.change(Key.Title, '');
  await service.save();
  expect(service.getSnapshot().error?.fields).toHaveProperty('title');
  expect(save).not.toHaveBeenCalled();
  service.change(Key.Title, 'Changed');
  service.change(Key.Url, 'Ignored');
  save.mockResolvedValueOnce(rejectContent('Offline'));
  await service.save();
  expect(value(service.getSnapshot().draft!, Key.Title)).toBe('Changed');
  expect(service.getSnapshot()).toMatchObject({
    saving: false,
    error: { detail: 'Offline' },
  });
  save.mockRejectedValueOnce(new Error('Unexpected rejection'));
  await service.save();
  expect(service.getSnapshot().error?.detail).toContain('Could not save');
  await service.save();
  expect(service.getSnapshot().draft).toBeNull();
});

it('keeps ordered metadata keys stable, protects required rows, and enforces the row limit', () => {
  const { service } = fixture(rich);
  service.open({ type: 'settings' });
  service.addRow();
  service.addRow();
  expect(
    service.getSnapshot().draft!.rows!.items.map((row) => row.key),
  ).toEqual(['outlet', 'detail-1', 'detail-2']);
  service.changeRow('detail-2', 'label', 'Two');
  service.changeRow('detail-2', 'value', 'Second');
  service.removeRow('outlet');
  service.removeRow('detail-1');
  expect(service.getSnapshot().draft!.rows!.items).toEqual([
    { key: 'outlet', label: 'Outlet', value: 'Press' },
    { key: 'detail-2', label: 'Two', value: 'Second' },
  ]);
  expect(rich.rows.items).toHaveLength(2);
  service.moveRow('missing', 1);
  service.moveRow('outlet', -1);
  service.moveRow('detail-2', 1);
  service.moveRow('outlet', 1);
  service.moveRow('outlet', -1);
  expect(
    service.getSnapshot().draft!.rows!.items.map((row) => row.key),
  ).toEqual(['outlet', 'detail-2']);
  service.cancel();
  service.open({ type: 'practice' });
  expect(service.getSnapshot().draft).toBe(rich);
});

it('reserves deleted original and new fact keys until the draft closes', () => {
  const { service } = fixture(rich);
  service.open({ type: 'settings' });
  service.removeRow('detail-1');
  service.addRow();
  expect(service.getSnapshot().draft!.rows!.items.at(-1)!.key).toBe('detail-2');
  service.removeRow('detail-2');
  service.addRow();
  expect(service.getSnapshot().draft!.rows!.items.at(-1)!.key).toBe('detail-3');
  service.cancel();
  service.open({ type: 'settings' });
  service.addRow();
  expect(service.getSnapshot().draft!.rows!.items.at(-1)!.key).toBe('detail-2');
});

it('contains image/row/delete actions when their resource does not support them', async () => {
  const draft = emptyDraft('Add', [], false);
  const { service, planFor, remove } = fixture(draft);
  planFor.mockReturnValue({ draft, save: vi.fn() });
  service.open({ type: 'settings' });
  service.addRow();
  service.changeRow('none', 'label', 'Label');
  service.removeRow('none');
  service.removeImage();
  service.confirmDelete(true);
  service.selectImage(file);
  await service.remove();
  expect(service.getSnapshot().draft).toBe(draft);
  expect(remove).not.toHaveBeenCalled();
});

it('prevents cancellation or replacement while publishing or deleting, then releases the draft on failure', async () => {
  const { service, save, remove } = fixture(rich);
  service.open({ type: 'settings' });
  service.change(Key.Title, 'Keep this');
  save.mockResolvedValueOnce(rejectContent('Publish failed'));
  const publishing = service.save();
  service.cancel();
  service.open({ type: 'practice' });
  expect(service.getSnapshot().saving).toBe(true);
  await publishing;
  expect(service.getSnapshot().error?.detail).toBe('Publish failed');
  expect(value(service.getSnapshot().draft!, Key.Title)).toBe('Keep this');
  service.confirmDelete(true);
  remove.mockResolvedValueOnce(rejectContent('Delete failed'));
  const deleting = service.remove();
  service.cancel();
  expect(service.getSnapshot().confirmingDelete).toBe(true);
  await deleting;
  expect(service.getSnapshot().error?.detail).toBe('Delete failed');
  service.cancel();
  expect(service.getSnapshot().draft).toBeNull();
});

it('keeps the saved delete label and refuses to publish from confirmation', async () => {
  const { service, save } = fixture(rich);
  service.open({ type: 'settings' });
  service.change(Key.Title, 'Unsaved rename');
  service.confirmDelete(true);
  expect(service.getSnapshot().draft!.deleteLabel).toBe('Original');
  await service.save();
  expect(save).not.toHaveBeenCalled();
});

it('keeps previews local through validation, removal and cancellation', async () => {
  const { service, upload, save, digest } = fixture(rich);
  service.open({ type: 'settings' });
  service.change(Key.Credit, 'New credit');
  await service.save();
  expect(service.getSnapshot().error?.fields[Key.Credit]).toBeDefined();
  service.selectImage(file);
  expect(service.getSnapshot().draft!.image!.pending!.file).toBe(file);
  await service.save();
  expect(service.getSnapshot().error?.fields[Key.AltText]).toBeDefined();
  service.change(Key.AltText, 'A photo');
  service.change(Key.Caption, 'My caption');
  service.change(Key.SourceUrl, 'https://example.invalid/photo');
  service.selectImage(new File(['two'], 'second.jpg', { type: 'image/jpeg' }));
  for (const key of [Key.AltText, Key.Caption, Key.Credit, Key.SourceUrl])
    expect(value(service.getSnapshot().draft!, key)).toBe('');
  service.removeImage();
  expect(service.getSnapshot().draft!.image!.pending).toBeUndefined();
  service.selectImage(file);
  service.cancel();
  expect(service.getSnapshot().draft).toBeNull();
  expect(upload).not.toHaveBeenCalled();
  expect(digest).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('guards duplicate writes and requires explicit deletion confirmation', async () => {
  const { service, save, remove } = fixture(rich);
  service.open({ type: 'settings' });
  let resolve!: (result: ContentResult<unknown>) => void;
  save.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = service.save();
  await attemptEdits(service);
  expect(service.getSnapshot().saving).toBe(true);
  expect(save).toHaveBeenCalledOnce();
  resolve(rejectContent('Failed'));
  await pending;
  service.confirmDelete(true);
  service.confirmDelete(false);
  await service.remove();
  expect(remove).not.toHaveBeenCalled();
  service.confirmDelete(true);
  remove.mockResolvedValueOnce(rejectContent('Keep draft'));
  await service.remove();
  expect(service.getSnapshot().confirmingDelete).toBe(true);
  await service.remove();
  expect(service.getSnapshot().draft).toBeNull();
});

it('locks the entire publish and reuses an uploaded asset when the page save fails', async () => {
  const { service, upload, save } = fixture(rich);
  service.open({ type: 'settings' });
  service.selectImage(file);
  service.change(Key.AltText, 'New artwork');
  service.change(Key.Credit, 'Chosen credit');
  service.change(Key.SourceUrl, 'https://example.invalid/chosen');
  let finish!: () => void;
  upload.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, value: asset });
      }),
  );
  save.mockResolvedValueOnce(rejectContent('Save failed'));
  const pending = service.save();
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  expect(service.getSnapshot()).toMatchObject({
    saving: true,
    uploading: true,
  });
  await attemptEdits(service);
  service.cancel();
  expect(save).not.toHaveBeenCalled();
  expect(upload).toHaveBeenCalledExactlyOnceWith({
    file,
    credit: 'Chosen credit',
    sourceUrl: 'https://example.invalid/chosen',
    idempotencyKey: '1',
  });
  finish();
  await pending;
  expect(service.getSnapshot()).toMatchObject({
    saving: false,
    uploading: false,
    attributionLocked: true,
  });
  const draft = service.getSnapshot().draft!;
  expect(draft.image!.asset).toBe(asset);
  expect(draft.image!.pending).toBeUndefined();
  expect(value(draft, Key.Title)).toBe('Original');
  expect(value(draft, Key.AltText)).toBe('New artwork');
  service.selectImage(file);
  service.change(Key.Credit, 'Locked');
  service.change(Key.SourceUrl, 'https://example.invalid/locked');
  expect(value(service.getSnapshot().draft!, Key.Credit)).toBe(asset.credit);
  expect(value(service.getSnapshot().draft!, Key.SourceUrl)).toBe(
    asset.sourceUrl,
  );
  await service.save();
  expect(save).toHaveBeenCalledTimes(2);
  expect(upload).toHaveBeenCalledOnce();
  expect(service.getSnapshot().draft).toBeNull();
});

it('ignores a late save after unmount and a late upload after cancellation', async () => {
  const { service, save, upload } = fixture(rich);
  service.open({ type: 'settings' });
  let finishSave!: (result: ContentResult<unknown>) => void;
  save.mockImplementationOnce(
    () =>
      new Promise((done) => {
        finishSave = done;
      }),
  );
  const pending = service.save();
  service.cancel('unmount');
  service.open({ type: 'practice' });
  service.change(Key.Title, 'New editor');
  finishSave({ ok: true, value: {} });
  await pending;
  expect(value(service.getSnapshot().draft!, Key.Title)).toBe('New editor');
  let finishUpload!: (result: ContentResult<MediaAsset>) => void;
  upload.mockImplementationOnce(
    () =>
      new Promise((done) => {
        finishUpload = done;
      }),
  );
  service.selectImage(file);
  service.change(Key.AltText, 'Replacement');
  const uploading = service.save();
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  service.cancel('unmount');
  service.open({ type: 'settings' });
  finishUpload({ ok: true, value: asset });
  await uploading;
  expect(save).toHaveBeenCalledOnce();
  expect(service.getSnapshot().draft!.image!.asset).toBeNull();
  expect(service.getSnapshot().uploading).toBe(false);
});

it('restores the previous image and description when the server rejects the file', async () => {
  const { service, save, upload } = fixture({
    ...rich,
    image: { asset, required: true },
  });
  service.open({ type: 'settings' });
  service.change(Key.AltText, 'Original portrait');
  service.change(Key.Caption, 'Photo by Jordan');
  service.selectImage(file);
  const read = (key: Key) => value(service.getSnapshot().draft!, key);
  expect(read(Key.AltText)).toBe('');
  expect(read(Key.Caption)).toBe('');
  service.change(Key.AltText, 'New portrait');
  service.change(Key.Title, 'Keep this');
  service.change(Key.Credit, 'New photographer');
  upload.mockResolvedValueOnce({
    ok: false,
    error: {
      status: 400,
      detail: 'Invalid',
      fields: { file: ['Invalid bytes'] },
    },
  });
  await service.save();
  expect(save).not.toHaveBeenCalled();
  expect(service.getSnapshot().draft!.image).toEqual({ asset, required: true });
  expect(read(Key.AltText)).toBe('Original portrait');
  expect(read(Key.Caption)).toBe('Photo by Jordan');
  expect(read(Key.Title)).toBe('Keep this');
  expect(read(Key.Credit)).toBe('New photographer');
  await service.save();
  expect(service.getSnapshot().error?.fields[Key.Credit]).toBeDefined();
  expect(save).not.toHaveBeenCalled();
  service.change(Key.Credit, '');
  await service.save();
  expect(save).toHaveBeenCalledOnce();
});

it('keeps separate creation and upload keys through ambiguous failures and rotates them for new work', async () => {
  const { service, save, upload } = fixture({
    ...rich,
    image: { asset: null, required: false },
  });
  service.open({ type: 'settings' });
  upload.mockRejectedValueOnce(new Error('Connection lost'));
  service.selectImage(file);
  service.change(Key.AltText, 'Artwork');
  await service.save();
  expect(save).not.toHaveBeenCalled();
  save.mockResolvedValueOnce(rejectContent('Page rejected'));
  await service.save();
  expect(upload.mock.calls.map(([input]) => input.idempotencyKey)).toEqual([
    '1',
    '1',
  ]);
  service.removeImage();
  expect(service.getSnapshot().attributionLocked).toBe(false);
  service.selectImage(file);
  service.change(Key.AltText, 'Artwork');
  save.mockResolvedValueOnce(rejectContent('Response lost'));
  await service.save();
  expect(upload.mock.lastCall![0].idempotencyKey).toBe('3');
  await service.save();
  expect(save.mock.calls.map(([, intent]) => intent?.idempotencyKey)).toEqual([
    '2',
    '2',
    '2',
  ]);
  service.open({ type: 'settings' });
  await service.save();
  expect(save.mock.lastCall![1]?.idempotencyKey).toBe('4');
});

it('reuses a receipt only for the same image bytes, type and attribution', async () => {
  const { service, upload } = fixture(rich);
  service.open({ type: 'settings' });
  upload.mockResolvedValue(rejectContent('Connection lost'));
  const select = (bytes: string, type = 'image/png', name = 'image.png') => {
    service.selectImage(new File([bytes], name, { type, lastModified: 1 }));
    service.change(Key.AltText, 'Portrait');
    return service.save();
  };
  await select('image');
  await select('image', 'image/png', 'renamed.png');
  await select('IMAGE');
  await select('longer');
  await select('longer', 'image/jpeg');
  service.change(Key.Credit, 'Other photographer');
  await service.save();
  service.change(Key.SourceUrl, 'https://example.invalid/new');
  await service.save();
  expect(upload.mock.calls.map(([input]) => input.idempotencyKey)).toEqual([
    '1',
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
  ]);
});

it('does not send a retry if the draft closes while hashing the selection', async () => {
  const { service, upload } = fixture(rich);
  service.open({ type: 'settings' });
  upload.mockResolvedValue(rejectContent('Connection lost'));
  service.selectImage(file);
  service.change(Key.AltText, 'Photo');
  await service.save();
  service.selectImage(new File(['image'], 'copy.png', { type: 'image/png' }));
  service.change(Key.AltText, 'Photo');
  const pending = service.save();
  service.cancel('unmount');
  service.open({ type: 'settings' });
  await pending;
  expect(upload).toHaveBeenCalledOnce();
  expect(service.getSnapshot().uploading).toBe(false);
});

it('retains only the last validated receipt through invalid selections and a moved original', async () => {
  const { service, upload, digest } = fixture(rich);
  service.open({ type: 'settings' });
  const original = new File(['image'], 'original.png', { type: 'image/png' });
  upload.mockResolvedValueOnce(rejectContent('Lost reply'));
  service.selectImage(original);
  service.change(Key.AltText, 'First');
  await service.save();
  vi.spyOn(original, 'text').mockRejectedValue(new Error('Gone'));
  vi.spyOn(original, 'slice').mockImplementation(() => {
    throw new Error('Gone');
  });
  const large = new File(['elevenbytes'], 'large.png', { type: 'image/png' });
  service.selectImage(large);
  expect(service.getSnapshot().error?.detail).toContain('10 bytes');
  expect(service.getSnapshot().draft!.image!.pending).toBeUndefined();
  service.selectImage(new File([], 'empty.png', { type: 'image/png' }));
  service.selectImage(new File(['x'], 'x.svg', { type: 'image/svg+xml' }));
  expect(digest).toHaveBeenCalledOnce();
  expect(upload).toHaveBeenCalledOnce();
  service.selectImage(file);
  service.change(Key.AltText, 'Retry');
  await service.save();
  expect(digest).toHaveBeenCalledTimes(2);
  expect(digest.mock.calls[1]![0]).toBe(file);
  expect(upload.mock.calls.map(([input]) => input.idempotencyKey)).toEqual([
    '1',
    '1',
  ]);
  expect(service.getSnapshot().draft).toBeNull();
});

it('releases the editor when a media controller rejects unexpectedly', async () => {
  const { service, media } = fixture(rich);
  service.open({ type: 'settings' });
  vi.spyOn(media, 'upload').mockRejectedValueOnce(new Error('Offline'));
  service.selectImage(file);
  service.change(Key.AltText, 'Photo');
  await service.save();
  expect(service.getSnapshot().uploading).toBe(false);
  expect(service.getSnapshot().error?.detail).toContain('Could not upload');
});

it('protects changed fields, rows, images and pending saves until discarded or published', async () => {
  const { service } = fixture(rich);
  expect(service.pendingEdit).toBeNull();
  service.open({ type: 'settings' });
  expect(service.pendingEdit).toBeNull();
  service.change(Key.Title, 'Edited');
  expect(service.pendingEdit).toBe('dirty');
  service.change(Key.Title, 'Original');
  expect(service.pendingEdit).toBeNull();
  service.moveRow('outlet', 1);
  expect(service.pendingEdit).toBe('dirty');
  service.moveRow('outlet', -1);
  expect(service.pendingEdit).toBeNull();
  service.selectImage(file);
  expect(service.pendingEdit).toBe('dirty');
  service.cancel();
  expect(service.pendingEdit).toBeNull();
  const existing = fixture({
    ...rich,
    image: { asset, required: false },
  }).service;
  existing.open({ type: 'settings' });
  existing.removeImage();
  expect(existing.pendingEdit).toBe('dirty');
  const simple = fixture().service;
  simple.open({ type: 'settings' });
  expect(simple.pendingEdit).toBeNull();
  simple.change(Key.Title, 'Edited');
  const saving = simple.save();
  expect(simple.pendingEdit).toBe('saving');
  await saving;
  expect(simple.pendingEdit).toBeNull();
});
