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
  await service.upload(file);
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
  await service.upload(file);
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

it('retains unsaved attribution after a failed upload until retried or cleared', async () => {
  const { service, save, upload } = fixture({
    ...rich,
    image: { asset, required: true },
  });
  service.open({ type: 'settings' });
  service.change(Key.AltText, 'Portrait');
  service.change(Key.Credit, 'New credit');
  await service.save();
  expect(service.getSnapshot().error?.fields[Key.Credit]).toBeDefined();
  service.change(Key.Credit, '');
  service.change(Key.SourceUrl, 'https://example.invalid/source');
  upload.mockResolvedValueOnce(rejectContent('Upload failed'));
  await service.upload(file);
  service.change(Key.Title, 'Unrelated change');
  await service.save();
  expect(save).not.toHaveBeenCalled();
  expect(service.getSnapshot().error?.fields[Key.SourceUrl]).toBeDefined();
  expect(value(service.getSnapshot().draft!, Key.SourceUrl)).toBe(
    'https://example.invalid/source',
  );
  service.change(Key.SourceUrl, '');
  await service.save();
  expect(save).toHaveBeenCalledOnce();
  service.open({ type: 'settings' });
  service.change(Key.Credit, 'Photographer');
  await service.upload(file);
  service.change(Key.AltText, 'New portrait');
  await service.save();
  expect(save).toHaveBeenCalledTimes(2);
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

it('uploads an unattached asset while retaining concurrent field edits and contains failures', async () => {
  const { service, upload, save } = fixture(rich);
  service.open({ type: 'settings' });
  let resolve!: (result: ContentResult<MediaAsset>) => void;
  upload.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = service.upload(file);
  service.change(Key.AltText, 'New description');
  service.removeImage();
  service.confirmDelete(true);
  await service.upload(file);
  await service.save();
  await service.remove();
  expect(save).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  resolve({ ok: true, value: asset });
  await pending;
  expect(service.getSnapshot().draft!.image!.asset).toBe(asset);
  expect(value(service.getSnapshot().draft!, Key.AltText)).toBe(
    'New description',
  );
  expect(upload).toHaveBeenCalledExactlyOnceWith({
    idempotencyKey: expect.any(String),
    file,
    credit: '',
    sourceUrl: '',
  });
  await service.upload(file);
  expect(upload).toHaveBeenCalledOnce();
  service.removeImage();
  upload.mockResolvedValueOnce(rejectContent('Upload failed'));
  await service.upload(file);
  expect(service.getSnapshot().draft!.image!.asset).toBeNull();
  upload.mockRejectedValueOnce(new Error('Offline'));
  await service.upload(file);
  expect(service.getSnapshot().error?.detail).toContain('Could not upload');
  service.removeImage();
  expect(service.getSnapshot().draft!.image!.asset).toBeNull();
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
  const uploading = service.upload(file);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  service.cancel();
  service.open({ type: 'settings' });
  finishUpload({ ok: true, value: asset });
  await uploading;
  expect(service.getSnapshot().draft!.image!.asset).toBeNull();
  expect(service.getSnapshot().uploading).toBe(false);
});

it('keeps committed attribution immutable until the image is removed for replacement', async () => {
  const { service, upload } = fixture(rich);
  service.open({ type: 'image', key: 'portrait' });
  service.change(Key.Credit, 'Chosen credit');
  service.change(Key.SourceUrl, 'https://example.invalid/chosen');
  let release!: () => void;
  upload.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true, value: asset });
      }),
  );
  const pending = service.upload(file);
  service.change(Key.Credit, 'Lost during upload');
  service.change(Key.SourceUrl, 'https://example.invalid/lost');
  service.change(Key.AltText, 'Concurrent alt text');
  expect(value(service.getSnapshot().draft!, Key.Credit)).toBe('Chosen credit');
  expect(value(service.getSnapshot().draft!, Key.SourceUrl)).toBe(
    'https://example.invalid/chosen',
  );
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  release();
  await pending;
  expect(service.getSnapshot().attributionLocked).toBe(true);
  expect(value(service.getSnapshot().draft!, Key.Credit)).toBe(asset.credit);
  expect(value(service.getSnapshot().draft!, Key.SourceUrl)).toBe(
    asset.sourceUrl,
  );
  expect(value(service.getSnapshot().draft!, Key.AltText)).toBe(
    'Concurrent alt text',
  );
  service.change(Key.Credit, 'Lost after upload');
  service.change(Key.SourceUrl, 'https://example.invalid/also-lost');
  expect(value(service.getSnapshot().draft!, Key.Credit)).toBe(asset.credit);
  expect(value(service.getSnapshot().draft!, Key.SourceUrl)).toBe(
    asset.sourceUrl,
  );
  service.removeImage();
  expect(service.getSnapshot().attributionLocked).toBe(false);
  expect(value(service.getSnapshot().draft!, Key.Credit)).toBe('');
  expect(value(service.getSnapshot().draft!, Key.SourceUrl)).toBe('');
  service.change(Key.Credit, 'Replacement credit');
  service.change(Key.SourceUrl, 'https://example.invalid/replacement');
  await service.upload(file);
  expect(upload).toHaveBeenLastCalledWith({
    idempotencyKey: expect.any(String),
    file,
    credit: 'Replacement credit',
    sourceUrl: 'https://example.invalid/replacement',
  });
});

it('keeps separate creation and upload keys through ambiguous failures and rotates them for new work', async () => {
  const { service, save, upload } = fixture({
    ...rich,
    image: { asset: null, required: false },
  });
  service.open({ type: 'settings' });
  upload.mockRejectedValueOnce(new Error('Connection lost'));
  await service.upload(file);
  await service.upload(file);
  const uploaded = upload.mock.calls.map(([input]) => input.idempotencyKey);
  expect(uploaded).toEqual(['1', '1']);
  service.removeImage();
  await service.upload(file);
  expect(upload.mock.lastCall![0].idempotencyKey).toBe('2');
  service.change(Key.AltText, 'Artwork');
  save.mockResolvedValueOnce(rejectContent('Response lost'));
  await service.save();
  await service.save();
  expect(save.mock.calls.map(([, intent]) => intent?.idempotencyKey)).toEqual([
    '3',
    '3',
  ]);
  service.open({ type: 'settings' });
  await service.save();
  expect(save.mock.lastCall![1]?.idempotencyKey).toBe('4');
});

it('reuses a receipt only for the same image bytes, type and attribution', async () => {
  const { service, upload } = fixture(rich);
  service.open({ type: 'settings' });
  upload.mockResolvedValue(rejectContent('Connection lost'));
  const select = (bytes: string, type = 'image/png', name = 'image.png') =>
    service.upload(new File([bytes], name, { type, lastModified: 1 }));
  await select('image');
  await select('image', 'image/png', 'renamed.png');
  await select('IMAGE');
  await select('longer');
  await select('longer', 'image/jpeg');
  service.change(Key.Credit, 'Other photographer');
  await select('longer', 'image/jpeg');
  service.change(Key.SourceUrl, 'https://example.invalid/new');
  await select('longer', 'image/jpeg');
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
  await service.upload(file);
  const pending = service.upload(
    new File(['image'], 'copy.png', { type: 'image/png' }),
  );
  service.cancel();
  service.open({ type: 'settings' });
  await pending;
  expect(upload).toHaveBeenCalledOnce();
  expect(service.getSnapshot().uploading).toBe(false);
});

it('keeps the original description on failure and requires new alt text after replacement or removal', async () => {
  const { service, save, upload } = fixture({
    ...rich,
    image: { asset: { ...asset, id: 'original' }, required: true },
  });
  service.open({ type: 'settings' });
  service.change(Key.AltText, 'Original portrait');
  service.change(Key.Caption, 'Photo by Jordan');
  upload.mockResolvedValueOnce(rejectContent('Failed'));
  const pending = service.upload(file);
  service.change(Key.Caption, 'During replacement');
  service.change(Key.Title, 'Keep this title');
  await pending;
  const read = (key: Key) => value(service.getSnapshot().draft!, key);
  expect(read(Key.AltText)).toBe('Original portrait');
  expect(read(Key.Caption)).toBe('Photo by Jordan');
  await service.upload(file);
  expect(read(Key.Title)).toBe('Keep this title');
  expect(read(Key.AltText)).toBe('');
  expect(read(Key.Caption)).toBe('');
  await service.save();
  expect(save).not.toHaveBeenCalled();
  expect(service.getSnapshot().error?.fields[Key.AltText]).toBeDefined();
  service.change(Key.AltText, 'Second portrait');
  service.change(Key.Caption, 'Photo by Jesse');
  service.removeImage();
  await service.upload(file);
  expect(read(Key.AltText)).toBe('');
  expect(read(Key.Caption)).toBe('');
});

it('retains only the last validated receipt through invalid selections and a moved original', async () => {
  const { service, upload, digest } = fixture(rich);
  service.open({ type: 'settings' });
  const original = new File(['image'], 'original.png', { type: 'image/png' });
  upload.mockResolvedValueOnce(rejectContent('Lost reply'));
  await service.upload(original);
  vi.spyOn(original, 'text').mockRejectedValue(new Error('Gone'));
  vi.spyOn(original, 'slice').mockImplementation(() => {
    throw new Error('Gone');
  });
  const large = new File(['elevenbytes'], 'large.png', { type: 'image/png' });
  await service.upload(large);
  await service.upload(large);
  expect(service.getSnapshot().error?.detail).toContain('10 bytes');
  await service.upload(new File([], 'empty.png', { type: 'image/png' }));
  await service.upload(new File(['x'], 'x.svg', { type: 'image/svg+xml' }));
  expect(digest).toHaveBeenCalledOnce();
  expect(upload).toHaveBeenCalledOnce();
  await service.upload(file);
  expect(digest).toHaveBeenCalledTimes(2);
  expect(digest.mock.calls[1]![0]).toBe(file);
  expect(upload.mock.calls.map(([input]) => input.idempotencyKey)).toEqual([
    '1',
    '1',
  ]);
  expect(service.getSnapshot().draft!.image!.asset).toBe(asset);
});

it('releases the editor when a media controller rejects unexpectedly', async () => {
  const { service, media } = fixture(rich);
  service.open({ type: 'settings' });
  vi.spyOn(media, 'upload').mockRejectedValueOnce(new Error('Offline'));
  await service.upload(file);
  expect(service.getSnapshot().uploading).toBe(false);
  expect(service.getSnapshot().error?.detail).toContain('Could not upload');
});
