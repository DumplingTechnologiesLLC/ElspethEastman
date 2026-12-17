import { expect, it } from 'vitest';
import { aHomeDTO, aVoiceoverDTO } from '../../../../../test/contentFixtures';
import { fakeNotifications } from '../../../../../test/fakes';
import { mockContentRepository } from '../../../../../test/mockContentRepository';
import { mockServices } from '../../../../../test/mockServices';
import type { ContentResult } from '../../../domain/models/ContentResult';
import type { PageContent } from '../../../domain/models/PageContent';
import { toPageContent } from '../../mappers/contentAggregate';
import { PageService } from '../PageService';

const home = toPageContent(aHomeDTO());
const voiceover = toPageContent(aVoiceoverDTO());
const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
function fixture() {
  const repository = mockContentRepository();
  repository.page.mockResolvedValue({ ok: true, value: home });
  const { site, session } = mockServices();
  const alerts = fakeNotifications();
  return {
    repository,
    session,
    site,
    alerts,
    service: new PageService(
      '00000000-0000-4000-8000-000000000001',
      repository,
      alerts,
      site,
      session,
    ),
  };
}

it('loads one aggregate and reuses it across subscribers without refetching', async () => {
  const { service, repository } = fixture();
  const first = service.start();
  const second = service.start();
  expect(service.getSnapshot()).toMatchObject({
    pageId: '00000000-0000-4000-8000-000000000001',
    status: 'loading',
    content: null,
  });
  await tick();
  expect(service.getSnapshot()).toMatchObject({
    status: 'ready',
    content: home,
    error: null,
  });
  expect(repository.page).toHaveBeenCalledExactlyOnceWith(
    '00000000-0000-4000-8000-000000000001',
  );
  first();
  await service.load();
  expect(service.getSnapshot().content).toBe(home);
  second();
  const restart = service.start();
  expect(service.getSnapshot().status).toBe('ready');
  expect(repository.page).toHaveBeenCalledOnce();
  restart();
});

it('revalidates cached content on editor entry and shares the fresh result with public readers', async () => {
  const { service, repository } = fixture();
  const stopPublic = service.start();
  await tick();
  const latest = toPageContent(aHomeDTO({ images: [] }));
  repository.page.mockResolvedValueOnce({ ok: true, value: latest });
  const stopEditor = service.start(true);
  expect(service.getSnapshot()).toMatchObject({
    status: 'loading',
    content: null,
  });
  const stopSecond = service.start(true);
  await tick();
  expect(service.getSnapshot().content).toBe(latest);
  stopSecond();
  stopEditor();
  stopPublic();
  const back = service.start();
  expect(service.getSnapshot().content).toBe(latest);
  expect(repository.page).toHaveBeenCalledTimes(2);
  back();
});

it('keeps stale fields out of a failed editor refresh, including on strict remount, until retry', async () => {
  const { service, repository } = fixture();
  await service.load();
  repository.page.mockResolvedValueOnce({
    ok: false,
    error: { status: 503, detail: 'Unavailable', fields: {} },
  });
  const stop = service.start(true);
  stop();
  const leave = service.start(true);
  await tick();
  expect(repository.page).toHaveBeenCalledTimes(2);
  expect(service.getSnapshot()).toMatchObject({
    status: 'error',
    content: null,
  });
  await service.load();
  expect(service.getSnapshot()).toMatchObject({
    status: 'ready',
    content: home,
  });
  leave();
});

it('shares an in-flight request across strict mount/cleanup/remount and ignores stale completion', async () => {
  const { service, repository } = fixture();
  let release!: () => void;
  repository.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true, value: home });
      }),
  );
  const first = service.start();
  first();
  const second = service.start();
  release();
  await tick();
  expect(repository.page).toHaveBeenCalledOnce();
  expect(service.getSnapshot()).toMatchObject({
    status: 'ready',
    content: home,
  });
  second();
});

it('contains a late failure after its final subscriber stops', async () => {
  const { service, repository, alerts } = fixture();
  let release!: () => void;
  repository.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            ok: false,
            error: { status: 503, detail: 'Unavailable', fields: {} },
          });
      }),
  );
  const stop = service.start();
  stop();
  release();
  await tick();
  expect(service.getSnapshot().status).toBe('loading');
  expect(alerts.show).not.toHaveBeenCalled();
  await service.load();
  expect(service.getSnapshot().status).toBe('ready');
});

it('preserves an HTTP failure, permits retry, and contains rejected repository promises', async () => {
  const { service, repository, alerts } = fixture();
  const failure: ContentResult<PageContent> = {
    ok: false,
    error: { status: 404, detail: 'Page missing', fields: {} },
  };
  repository.page.mockResolvedValueOnce(failure);
  await service.load();
  expect(service.getSnapshot()).toMatchObject({
    status: 'error',
    error: failure.error,
    content: null,
  });
  expect(alerts.show).toHaveBeenCalledWith({
    title: 'Could not load the page',
    content: 'Page missing',
    flavor: 'error',
  });
  repository.page.mockRejectedValueOnce(new Error('Adapter interrupted'));
  await service.load();
  expect(service.getSnapshot()).toMatchObject({
    status: 'error',
    error: { status: null },
  });
  await service.load();
  expect(service.getSnapshot()).toMatchObject({ status: 'ready', error: null });
});

it('keeps page identity and caches isolated between page services', async () => {
  const { service, repository } = fixture();
  repository.page.mockResolvedValueOnce({ ok: true, value: voiceover });
  await service.load();
  expect(service.getSnapshot()).toMatchObject({
    pageId: '00000000-0000-4000-8000-000000000001',
    status: 'error',
    content: null,
  });
  await service.load();
  const otherRepository = mockContentRepository();
  otherRepository.page.mockResolvedValue({ ok: true, value: voiceover });
  const { site, session } = mockServices();
  const other = new PageService(
    '00000000-0000-4000-8000-000000000002',
    otherRepository,
    fakeNotifications(),
    site,
    session,
  );
  await other.load();
  expect(service.getSnapshot().content).toBe(home);
  expect(other.getSnapshot().content).toBe(voiceover);
});

it('allows a forbidden public page read to retry without clearing the session', async () => {
  const { service, repository, session, alerts } = fixture();
  const error = { status: 403, detail: 'Forbidden', fields: {} };
  repository.page.mockResolvedValueOnce({ ok: false, error });
  await Promise.all([service.load(), service.load()]);
  expect(repository.page).toHaveBeenCalledOnce();
  expect(session.expire).not.toHaveBeenCalled();
  expect(service.getSnapshot()).toMatchObject({
    status: 'error',
    error,
    content: null,
  });
  expect(alerts.show).toHaveBeenCalledOnce();
  await service.load();
  expect(service.getSnapshot()).toMatchObject({
    status: 'ready',
    error: null,
    content: home,
  });
});

it('keeps a late public response out of both the editor and the shared cache', async () => {
  const { service, repository, site } = fixture();
  let release!: () => void;
  repository.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true, value: home });
      }),
  );
  const latest = toPageContent(aHomeDTO({ images: [] }));
  repository.page.mockResolvedValueOnce({ ok: true, value: latest });
  const leavePublic = service.start();
  leavePublic();
  const leaveEditor = service.start(true);
  await tick();
  expect(service.getSnapshot().content).toBe(latest);
  release();
  await tick();
  leaveEditor();
  const stop = service.start();
  expect(service.getSnapshot().content).toBe(latest);
  expect(repository.page).toHaveBeenCalledTimes(2);
  expect(site.updatePage).toHaveBeenCalledExactlyOnceWith(latest.page);
  stop();
});

it('pauses CMS writes while validation is unavailable', async () => {
  const { session, repository, service } = fixture();
  await service.load();
  session.publish({ ...session.getSnapshot(), verification: 'unavailable' });
  expect((await service.metadata({})).ok).toBe(false);
  expect(repository.metadata).not.toHaveBeenCalled();
});
