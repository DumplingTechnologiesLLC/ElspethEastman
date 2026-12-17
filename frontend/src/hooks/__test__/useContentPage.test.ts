import { expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { mockServices } from '../../../../test/mockServices';
import { aMusicDTO } from '../../../../test/contentFixtures';
import { toPageContent } from '../../application/mappers/contentAggregate';
import { resolvePageRoute } from '../../application/routing/pageRoutes';
import { useContentPage } from '../useContentPage';
it('owns a page subscription and exposes scoped ports to page-specific projections', () => {
  const { services, page, site, editor } = mockServices();
  const hook = renderHook(useContentPage, {
    initialProps: {
      services,
      pageId: '00000000-0000-4000-8000-000000000001',
      editor: true,
    },
  });
  expect(page.start).toHaveBeenCalledExactlyOnceWith(true);
  expect(hook.result.current.page).toBe(page);
  expect(hook.result.current.editor).toBe(editor);
  expect(hook.result.current.site).toBe(site);
  act(() => page.publish({ ...page.getSnapshot(), status: 'loading' }));
  expect(hook.result.current.state.status).toBe('loading');
  act(() => site.publish({ ...site.getSnapshot(), path: '/cms' }));
  expect(hook.result.current.registry.path).toBe('/cms');
  hook.unmount();
  expect(page.stop).toHaveBeenCalledOnce();
  expect(site.stop).toHaveBeenCalledOnce();
});

it('restarts the same page only when its editing mode changes', () => {
  const { services, page } = mockServices();
  const leave = vi.fn();
  page.start.mockReturnValue(leave);
  const props = { services, pageId: page.pageId, editor: false };
  const hook = renderHook(useContentPage, { initialProps: props });
  hook.rerender({ ...props });
  expect(page.start).toHaveBeenCalledExactlyOnceWith(false);
  hook.rerender({ ...props, editor: true });
  expect(leave).toHaveBeenCalledOnce();
  expect(page.start).toHaveBeenLastCalledWith(true);
  hook.unmount();
  expect(leave).toHaveBeenCalledTimes(2);
});

it.each([false, true])(
  'restores a fragment when the matching page is ready (editor %s)',
  (editor) => {
    const { services, page, site } = mockServices();
    const content = toPageContent(aMusicDTO());
    const pageId = content.page.id;
    const target = document.createElement('section');
    target.id = 'releases';
    target.scrollIntoView = vi.fn();
    document.body.append(target);
    const visit = (hash: string) => {
      const path = (editor ? '/cms/music' : '/music') + hash;
      site.publish({
        ...site.getSnapshot(),
        path,
        route: resolvePageRoute(path, [content.page]),
      });
    };
    try {
      visit('#releases');
      page.publish({ ...page.getSnapshot(), pageId, status: 'loading' });
      const hook = renderHook(useContentPage, {
        initialProps: { services, pageId, editor },
      });
      expect(target.scrollIntoView).not.toHaveBeenCalled();
      act(() =>
        page.publish({ ...page.getSnapshot(), content, status: 'ready' }),
      );
      expect(target.scrollIntoView).toHaveBeenCalledOnce();
      act(() => page.publish({ ...page.getSnapshot(), mutating: true }));
      act(() => visit('#releases'));
      expect(target.scrollIntoView).toHaveBeenCalledOnce();
      act(() => visit('#unknown'));
      act(() => visit('#%ZZ'));
      act(() => visit(''));
      expect(target.scrollIntoView).toHaveBeenCalledOnce();
      act(() => visit('#%72eleases'));
      expect(target.scrollIntoView).toHaveBeenCalledTimes(2);
      hook.unmount();
    } finally {
      target.remove();
    }
  },
);
