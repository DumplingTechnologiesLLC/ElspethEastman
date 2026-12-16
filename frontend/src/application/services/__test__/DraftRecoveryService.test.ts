import { createServiceContainer } from '../../../composition/createServiceContainer';
import { aHomeDTO } from '../../../../../test/contentFixtures';
import { fixturePorts } from '../../../../../test/fakes';
import { expect, it, vi } from 'vitest';
import { DraftRecoveryService } from '../DraftRecoveryService';
import { EditorFieldKey as Key } from '../../../domain/models/ContentEditor';
import { emptyDraft, field } from '../editing/draft';
const draft = emptyDraft(
  'Edit entry',
  [field(Key.Title, 'Title', 'Unpublished')],
  true,
);
it('offers tab text after a reload without saving image data or replaying a write', () => {
  sessionStorage.clear();
  const backup = new DraftRecoveryService(sessionStorage);
  backup.record({
    ...draft,
    rows: {
      title: 'Facts',
      max: 1,
      requiredKeys: [],
      items: [{ key: 'key', label: 'Publisher', value: 'Example' }],
    },
    image: {
      asset: null,
      required: false,
      pending: {
        file: new File(['private'], 'private.jpg'),
        previousAlt: '',
        previousCaption: '',
      },
    },
  });
  expect(backup.getSnapshot()).toBeNull();
  const next = new DraftRecoveryService(sessionStorage);
  next.record(null);
  expect(next.getSnapshot()).toBe(
    'Edit entry\n\nTitle\nUnpublished\n\nPublisher\nExample',
  );
  next.record(draft);
  next.record(draft);
  expect(next.getSnapshot()).toBeNull();
  next.record(null);
  expect(new DraftRecoveryService(sessionStorage).getSnapshot()).toBeNull();
});
it('drops an obsolete backup when the browser cannot store further changes', () => {
  const storage = {
    getItem: vi.fn(() => null),
    setItem: vi.fn(() => {
      throw new Error('full');
    }),
    removeItem: vi.fn(),
  };
  const backup = new DraftRecoveryService(storage);
  backup.record(draft);
  expect(storage.removeItem).toHaveBeenCalledTimes(2);
  expect(backup.getSnapshot()).toBeNull();
});

it('clears the tab backup on discard and credential expiry', async () => {
  const ports = fixturePorts();
  const page = aHomeDTO();
  ports.tokens.write('editor');
  vi.mocked(ports.http.request).mockResolvedValue({ status: 200, data: page });
  const services = createServiceContainer({
    ...ports,
    draftStorage: sessionStorage,
    digestFile: (file) => file.text(),
  });
  await services.page(page.page.id).load();
  const editor = services.editor(page.page.id);
  const nextLoad = () => new DraftRecoveryService(sessionStorage).getSnapshot();
  editor.open({ type: 'settings' });
  editor.change(Key.Title, 'Unpublished text');
  expect(nextLoad()).toContain('Unpublished text');
  editor.cancel();
  expect(nextLoad()).toBeNull();
  editor.open({ type: 'settings' });
  editor.change(Key.Title, 'Another draft');
  expect(nextLoad()).toContain('Another draft');
  services.session.expire('/cms');
  expect(nextLoad()).toBeNull();
});
