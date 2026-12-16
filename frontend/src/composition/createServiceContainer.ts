import { ApiService } from '../application/services/ApiService';
import { ContactService } from '../application/services/ContactService';
import { UIAlertService } from '../application/services/UIAlertService';
import { SessionService } from '../application/services/SessionService';
import { SiteService } from '../application/services/SiteService';
import { HttpContentRepository } from '../platform/HttpContentRepository';
import { PageService } from '../application/services/PageService';
import { MediaService } from '../application/services/MediaService';
import { DraftRecoveryService } from '../application/services/DraftRecoveryService';
import { ContentEditorService } from '../application/services/ContentEditorService';
import { planForPage } from '../application/services/editing/planForPage';
import type { ContentEditorController } from '../domain/ports/ContentEditorController';
import type { PageId } from '../domain/models/Page';
import type { PageController } from '../domain/ports/PageController';
import type { ServiceContainer } from './ServiceContainer';
import type { ServiceDependencies } from './ServiceDependencies';
export function createServiceContainer({
  draftStorage,
  digestFile,
  maxUploadBytes,
  http,
  tokens,
  identifiers,
  navigation,
  clock,
}: ServiceDependencies): ServiceContainer {
  const notifications = new UIAlertService(clock);
  const api = new ApiService(http, notifications);
  const session = new SessionService(
    http,
    tokens,
    navigation,
    notifications,
    clock,
  );
  const recovery = new DraftRecoveryService(draftStorage);
  let owner = session.revision();
  session.subscribe(() => {
    const current = session.revision();
    if (owner !== current) {
      owner = current;
      recovery.discard();
    }
  });
  const repository = new HttpContentRepository(http);
  const site = new SiteService(
    repository,
    session,
    notifications,
    new Date(clock.now()).getFullYear(),
  );
  const pages = new Map<PageId, PageController>();
  const editors = new Map<PageId, ContentEditorController>();
  const media = new MediaService(
    repository,
    notifications,
    session,
    digestFile,
    maxUploadBytes,
  );
  const pageFor = (pageId: PageId): PageController => {
    let page = pages.get(pageId);
    if (page === undefined) {
      page = new PageService(pageId, repository, notifications, site, session);
      pages.set(pageId, page);
    }
    return page;
  };
  return {
    notifications,
    session,
    recovery,
    site,
    media,
    page: pageFor,
    editor: (pageId) => {
      let editor = editors.get(pageId);
      if (editor === undefined) {
        const service = new ContentEditorService(
          (target) => planForPage(pageFor(pageId), target, identifiers),
          media,
          notifications,
          identifiers,
        );
        service.subscribe(() => {
          const pending = service.pendingEdit;
          navigation.setPendingEdit(pending);
          if (pending !== 'saving')
            recovery.record(
              pending && session.getSnapshot().authenticated
                ? service.getSnapshot().draft
                : null,
            );
        });
        editor = service;
        editors.set(pageId, editor);
      }
      return editor;
    },
    contact: new ContactService(api, notifications, identifiers),
    dispose: () => notifications.dispose(),
  };
}
