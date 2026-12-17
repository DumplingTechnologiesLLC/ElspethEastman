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
  backup.verified('editor');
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
  expect(next.getSnapshot()).toBeNull();
  next.verified('editor');
  next.record(null);
  expect(next.getSnapshot()).toBe(
    'Edit entry\n\nTitle\nUnpublished\n\nPublisher\nExample',
  );
  next.record(draft);
  next.record(draft);
  expect(next.getSnapshot()).toBeNull();
  next.record(null);
  expect(nextLoad()).toBeNull();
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
  backup.verified('editor');
  backup.record(draft);
  expect(storage.setItem).toHaveBeenCalledOnce();
  expect(storage.removeItem).toHaveBeenLastCalledWith(
    'portfolio.editor.text.v2',
  );
  expect(backup.getSnapshot()).toBeNull();
});

function nextLoad(owner = 'editor') {
  const backup = new DraftRecoveryService(sessionStorage);
  backup.verified(owner);
  return backup.getSnapshot();
}

it('waits for the first verified identity before associating new text with an account', () => {
  sessionStorage.clear();
  const backup = new DraftRecoveryService(sessionStorage);
  backup.record(draft);
  expect(nextLoad()).toBeNull();
  backup.verified('editor');
  backup.verified('editor');
  expect(backup.getSnapshot()).toBeNull();
  expect(nextLoad()).toContain('Unpublished');
  backup.verified('another');
  expect(backup.getSnapshot()).toBeNull();
  expect(nextLoad()).toBeNull();
});

it.each(['broken', 'null', '{"owner":"editor","text":7}'])(
  'drops unreadable or unowned backups (%s)',
  (stored) => {
    sessionStorage.setItem('portfolio.editor.text.v1', 'Legacy text');
    sessionStorage.setItem('portfolio.editor.text.v2', stored);
    expect(nextLoad()).toBeNull();
    expect(sessionStorage.getItem('portfolio.editor.text.v1')).toBeNull();
    expect(sessionStorage.getItem('portfolio.editor.text.v2')).toBeNull();
  },
);

const check = (editorId: string) => ({
  status: 200,
  data: { isAuthenticated: true, editorId },
});

it.each(['editor', 'another'])(
  'limits the expired draft to a verified return by its owner (next login %s)',
  async (owner) => {
    sessionStorage.clear();
    const ports = fixturePorts();
    const page = aHomeDTO();
    ports.navigation.go('/cms');
    ports.tokens.write('first-token');
    vi.mocked(ports.http.request)
      .mockResolvedValueOnce(check('editor'))
      .mockResolvedValueOnce({ status: 200, data: page })
      .mockResolvedValueOnce({ status: 200, data: { token: 'second-token' } })
      .mockResolvedValueOnce(check(owner))
      .mockResolvedValueOnce({ status: 200, data: null });
    const services = createServiceContainer({
      ...ports,
      draftStorage: sessionStorage,
      digestFile: (file) => file.text(),
    });
    const stop = services.session.start();
    await services.page(page.page.id).load();
    const editor = services.editor(page.page.id);
    editor.open({ type: 'settings' });
    editor.change(Key.Title, 'Unpublished text');
    expect(nextLoad()).toContain('Unpublished text');
    editor.cancel();
    expect(nextLoad()).toBeNull();
    editor.open({ type: 'settings' });
    editor.change(Key.Title, 'Another draft');
    services.session.expire('/cms');
    editor.cancel('unmount');
    expect(services.recovery.getSnapshot()).toBeNull();
    expect(nextLoad()).toContain('Another draft');
    services.session.change('username', 'editor');
    services.session.change('password', 'password');
    await services.session.login();
    expect(services.session.getSnapshot().verification).toBe('verified');
    if (owner === 'editor')
      expect(services.recovery.getSnapshot()).toContain('Another draft');
    else {
      expect(services.recovery.getSnapshot()).toBeNull();
      expect(nextLoad()).toBeNull();
    }
    await services.session.logout();
    expect(nextLoad()).toBeNull();
    stop();
    services.dispose();
  },
);
