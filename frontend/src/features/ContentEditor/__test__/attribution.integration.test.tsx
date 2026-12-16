import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fixturePorts } from '../../../../../test/fakes';
import { PageCollection } from '../../../domain/models/PageCollection';
import {
  aHomeDTO,
  aMediaAssetDTO,
  aStreamingDTO,
} from '../../../../../test/contentFixtures';
import { ContentEditorWired } from '../ContentEditor.wired';

beforeEach(() => {
  Object.defineProperties(URL, {
    createObjectURL: { configurable: true, value: vi.fn(() => 'blob:local') },
    revokeObjectURL: { configurable: true, value: vi.fn() },
  });
});

it('retains the wired editor attribution from upload through the published image association', async () => {
  const user = userEvent.setup();
  const ports = fixturePorts();
  const dto = aHomeDTO();
  const uploaded = aMediaAssetDTO({
    id: '00000000-0000-4000-8000-000000000015',
  });
  let release!: () => void;
  const response = new Promise<{ status: number; data: typeof uploaded }>(
    (resolve) => {
      release = () => resolve({ status: 201, data: uploaded });
    },
  );
  vi.mocked(ports.http.request).mockImplementation(async (path, method) => {
    if (path === '/api/v2/media/assets/') return response as never;
    if (method === 'PATCH')
      return {
        status: 200,
        data: {
          page_id: dto.page.id,
          key: 'portrait',
          revision: 'published-portrait',
          image: {
            asset: uploaded,
            alt_text: 'Replacement portrait',
            caption: '',
          },
        },
      } as never;
    return { status: 200, data: dto } as never;
  });
  const services = ports.services();
  await services.page(dto.page.id).load();
  render(<ContentEditorWired services={services} pageId={dto.page.id} />);
  act(() =>
    services.editor(dto.page.id).open({ type: 'image', key: 'portrait' }),
  );
  const credit = screen.getByLabelText('New image credit');
  const source = screen.getByLabelText('New image source URL');
  await user.upload(
    screen.getByLabelText('Choose image'),
    new File(['image'], 'portrait.png', { type: 'image/png' }),
  );
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:local');
  await user.type(credit, uploaded.credit);
  await user.type(source, uploaded.source_url);
  const alt = screen.getByLabelText('Image alt text');
  const caption = screen.getByLabelText('Image caption');
  expect(alt).toHaveValue('');
  expect(caption).toHaveValue('');
  await user.click(screen.getByRole('button', { name: 'Publish changes' }));
  expect(alt).toHaveFocus();
  expect(alt).toBeInvalid();
  expect(ports.http.request).toHaveBeenCalledOnce();
  await user.type(alt, 'Replacement portrait');
  await user.click(screen.getByRole('button', { name: 'Publish changes' }));
  expect(credit).toBeDisabled();
  expect(source).toBeDisabled();
  expect(alt).toBeDisabled();
  expect(caption).toBeDisabled();
  await waitFor(() =>
    expect(ports.http.request).toHaveBeenCalledWith(
      '/api/v2/media/assets/',
      'POST',
      expect.any(FormData),
      true,
      'content',
      { idempotencyKey: expect.any(String) },
    ),
  );
  const body = vi
    .mocked(ports.http.request)
    .mock.calls.find(([path]) => path === '/api/v2/media/assets/')![2];
  expect(body).toBeInstanceOf(FormData);
  expect((body as FormData).get('credit')).toBe(uploaded.credit);
  expect((body as FormData).get('source_url')).toBe(uploaded.source_url);
  await act(async () => release());
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local');
  await waitFor(() =>
    expect(services.editor(dto.page.id).getSnapshot().draft).toBeNull(),
  );
  expect(ports.http.request).toHaveBeenLastCalledWith(
    '/api/v2/pages/images/',
    'PATCH',
    {
      page_id: dto.page.id,
      key: 'portrait',
      revision: dto.images[0]!.revision,
      image: {
        asset_id: uploaded.id,
        alt_text: 'Replacement portrait',
        caption: '',
      },
    },
    true,
    'content',
  );
  expect(
    services.page(dto.page.id).getSnapshot().content!.images[0]!.image.asset,
  ).toMatchObject({ credit: uploaded.credit, sourceUrl: uploaded.source_url });
  services.dispose();
});

it('shows stream alt text only with a selected image and keeps unsupported fields hidden', async () => {
  const user = userEvent.setup();
  const ports = fixturePorts();
  const dto = aStreamingDTO();
  vi.mocked(ports.http.request).mockImplementation(async (path) =>
    path === '/api/v2/media/assets/'
      ? ({ status: 201, data: aMediaAssetDTO() } as never)
      : ({ status: 200, data: dto } as never),
  );
  const services = ports.services();
  await services.page(dto.page.id).load();
  render(<ContentEditorWired services={services} pageId={dto.page.id} />);
  const editor = services.editor(dto.page.id);
  act(() => editor.open({ type: PageCollection.ContentEntries, id: null }));
  expect(screen.queryByLabelText('Image alt text')).toBeNull();
  expect(screen.queryByText('Display metadata')).toBeNull();
  expect(screen.getByLabelText('New image credit')).toBeEnabled();
  await user.upload(
    screen.getByLabelText('Choose image'),
    new File(['image'], 'stream.png', { type: 'image/png' }),
  );
  expect(await screen.findByLabelText('Image alt text')).toBeEnabled();
  expect(screen.queryByLabelText('Image caption')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Remove image' }));
  expect(screen.queryByLabelText('Image alt text')).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local');
  expect(ports.http.request).toHaveBeenCalledOnce();
  act(() =>
    editor.open({
      type: PageCollection.ContentEntries,
      id: dto.entries[0]!.id,
    }),
  );
  expect(screen.getByLabelText('Image alt text')).toHaveValue('Portrait');
  expect(screen.queryByLabelText('Image caption')).toBeNull();
  expect(screen.queryByText('Display metadata')).toBeNull();
  services.dispose();
});
