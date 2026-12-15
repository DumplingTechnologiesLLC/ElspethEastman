import { useLayoutEffect, useSyncExternalStore } from 'react';
import type { ServiceContainer } from '../composition/ServiceContainer';
import type { PageId } from '../domain/models/Page';
import { usePageService } from './usePageService';
import { useSiteService } from './useSiteService';
import { useContentEditorService } from './useContentEditorService';

function fragmentId(anchor: string) {
  const id = anchor.slice(1);
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

export interface ContentPageWiring {
  readonly services: ServiceContainer;
  readonly pageId: PageId;
  readonly editor: boolean;
}
export function useContentPage(props: ContentPageWiring) {
  const page = usePageService(props);
  const site = useSiteService(props.services);
  const editor = useContentEditorService(props);
  const state = useSyncExternalStore(
    page.subscribe,
    page.getSnapshot,
    page.getSnapshot,
  );
  const registry = useSyncExternalStore(
    site.subscribe,
    site.getSnapshot,
    site.getSnapshot,
  );
  // Clear a cached public snapshot before its edit controls can be used.
  useLayoutEffect(() => page.start(props.editor), [page, props.editor]);
  // The browser may have tried to scroll before the page content mounted.
  const { route } = registry;
  const anchor =
    state.status === 'ready' &&
    route.type === 'page' &&
    route.page.id === props.pageId
      ? route.anchor
      : '';
  useLayoutEffect(() => {
    if (anchor) document.getElementById(fragmentId(anchor))?.scrollIntoView();
  }, [anchor]);
  return { page, site, editor, state, registry };
}
