import { expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { mockServices } from '../../../../../test/mockServices';
import {
  aHomeDTO,
  aVoiceoverDTO,
  aCopyDTO,
} from '../../../../../test/contentFixtures';
import { toPageContent } from '../../../application/mappers/contentAggregate';
import { useHomePageState } from '../useHomePageState';

it('projects public/CMS Home from one aggregate and exposes only supported editor intents', () => {
  const { services, page, editor } = mockServices();
  const hook = renderHook(useHomePageState, {
    initialProps: {
      services,
      pageId: '00000000-0000-4000-8000-000000000001',
      editor: false,
    },
  });
  expect(hook.result.current).toMatchObject({
    ready: false,
    image: null,
    controls: null,
    error: null,
  });
  act(() =>
    page.publish({
      ...page.getSnapshot(),
      content: toPageContent(aVoiceoverDTO()),
    }),
  );
  expect(hook.result.current.error).toContain('does not belong');
  act(() =>
    page.publish({
      ...page.getSnapshot(),
      content: null,
      error: { status: 404, detail: 'Missing page', fields: {} },
    }),
  );
  expect(hook.result.current.error).toBe('Missing page');
  const home = toPageContent(
    aHomeDTO({
      copy: [
        aCopyDTO(),
        aCopyDTO({
          id: '00000000-0000-4000-8000-00000000001f',
          key: 'other',
          section: 'other',
        }),
      ],
      images: [{ ...aHomeDTO().images[0]!, key: 'hero' }],
    }),
  );
  act(() =>
    page.publish({
      ...page.getSnapshot(),
      content: home,
      error: null,
      status: 'ready',
    }),
  );
  expect(hook.result.current).toMatchObject({
    ready: true,
    blocks: [{ key: 'intro-one', actions: null }],
    image: { url: '/media/uploads/portrait.png', actions: null },
    identities: [{ label: 'Voice actor', actions: null }],
  });
  hook.rerender({
    services,
    pageId: '00000000-0000-4000-8000-000000000001',
    editor: true,
  });
  const view = hook.result.current;
  view.controls!.settings();
  view.controls!.addText();
  view.controls!.addIdentity();
  view.image!.actions!.edit();
  view.blocks[0]!.actions!.edit();
  view.identities[0]!.actions!.edit();
  expect(editor.open.mock.calls.map(([target]) => target)).toEqual([
    { type: 'settings' },
    { type: 'copy', section: 'intro', key: null },
    { type: 'eyebrows', id: null },
    { type: 'image', key: 'hero' },
    { type: 'copy', section: 'intro', key: 'intro-one' },
    { type: 'eyebrows', id: '00000000-0000-4000-8000-000000000064' },
  ]);
  act(() =>
    page.publish({
      ...page.getSnapshot(),
      content: toPageContent(aHomeDTO()),
      mutating: true,
    }),
  );
  expect(hook.result.current.image).toBeNull();
  expect(hook.result.current.controls!.disabled).toBe(true);
  act(() => page.publish({ ...page.getSnapshot(), content: null }));
  expect(hook.result.current.controls).toBeNull();
});

it('maps portrait sources into the Home image candidates', () => {
  const { services, page } = mockServices();
  const dto = aHomeDTO();
  const hero = dto.images[0]!;
  hero.key = 'hero';
  hero.image.asset.sources = [
    { width: 480, url: '/s.webp' },
    { width: 800, url: '/m.webp' },
  ];
  const hook = renderHook(useHomePageState, {
    initialProps: { services, pageId: dto.page.id, editor: false },
  });
  act(() =>
    page.publish({
      ...page.getSnapshot(),
      content: toPageContent(dto),
      status: 'ready',
    }),
  );
  expect(hook.result.current.image?.srcSet).toBe('/s.webp 480w, /m.webp 800w');
});
