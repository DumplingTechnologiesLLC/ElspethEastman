import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { VoiceoverPage } from '../VoiceoverPage.presentational';
import {
  voiceoverPageView,
  VoiceoverPreview,
  CMS,
} from '../VoiceoverPage.stories';
import { editableView } from '../../../ui/Editable/Editable.stories';
import { CopyKind } from '../../../domain/models/PageCopy';

it('opens loaded entries and restores focus to the recreated originating card', () => {
  const open = vi.fn(),
    close = vi.fn();
  const view = render(
    <VoiceoverPage {...voiceoverPageView} open={open} close={close} />,
  );
  const origin = screen.getByRole('button', { name: 'Open Cadence' });
  origin.focus();
  fireEvent.click(origin);
  expect(open).toHaveBeenCalledWith(voiceoverPageView.rows[1]!.id);
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      open={open}
      close={close}
      selected={voiceoverPageView.rows[1]!}
    />,
  );
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'Cadence' }),
  );
  const closeButton = screen.getByRole('button', { name: 'Close detail' });
  closeButton.focus();
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      selected={{ ...voiceoverPageView.rows[1]!, title: 'Updated Cadence' }}
      section={[]}
      close={close}
    />,
  );
  expect(document.activeElement).toBe(closeButton);
  fireEvent.click(screen.getByRole('button', { name: 'Close detail' }));
  expect(close).toHaveBeenCalledOnce();
  view.rerender(
    <VoiceoverPage {...voiceoverPageView} open={open} close={close} />,
  );
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Open Cadence' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Cadence' }));
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      ready={false}
      selected={voiceoverPageView.rows[1]!}
    />,
  );
  view.rerender(<VoiceoverPage {...voiceoverPageView} ready={false} />);
  expect(screen.getByRole('heading')).toHaveTextContent('Loading page');
});

it('falls back to the grid when the selected entry was deleted or detail opened directly', () => {
  const view = render(
    <VoiceoverPage
      {...voiceoverPageView}
      selected={voiceoverPageView.rows[0]!}
    />,
  );
  view.rerender(<VoiceoverPage {...voiceoverPageView} />);
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'Roles' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Tristana' }));
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      selected={voiceoverPageView.rows[0]!}
    />,
  );
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      rows={voiceoverPageView.rows.slice(1)}
    />,
  );
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'Roles' }),
  );
});

it('composes featured, CMS, loading and empty states through the same page frame', async () => {
  const open = vi.fn(),
    add = vi.fn(),
    addHeading = vi.fn();
  const view = render(
    <VoiceoverPage
      {...voiceoverPageView}
      featured={voiceoverPageView.rows[0]!}
      rows={[]}
      open={open}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Tristana' }));
  expect(open).toHaveBeenCalledWith(voiceoverPageView.rows[0]!.id);
  view.rerender(
    <VoiceoverPreview
      {...voiceoverPageView}
      {...CMS.args}
      controls={{ disabled: false, add, addHeading }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add role' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add section heading' }));
  expect(add).toHaveBeenCalledOnce();
  expect(addHeading).toHaveBeenCalledOnce();
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      rows={[]}
      section={[
        {
          key: 'section',
          kind: CopyKind.SectionLabel,
          text: 'Roles',
          actions: null,
        },
      ]}
    />,
  );
  expect(screen.getByText('Roles will appear here.')).toBeInTheDocument();
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      ready={false}
      intro={null}
      selected={voiceoverPageView.rows[0]!}
    />,
  );
  view.rerender(
    <VoiceoverPage {...voiceoverPageView} ready={false} intro={null} />,
  );
  expect(screen.getByRole('heading')).toHaveTextContent('Loading page');
  voiceoverPageView.open();
  voiceoverPageView.close();
  CMS.args!.controls!.add();
  CMS.args!.controls!.addHeading();
  await voiceoverPageView.retry();
});

it('waits for modal close cleanup before restoring a deleted selection to the collection', async () => {
  const view = render(
    <VoiceoverPage
      {...voiceoverPageView}
      selected={voiceoverPageView.rows[0]!}
    />,
  );
  const dialog = document.createElement('dialog');
  dialog.open = true;
  document.body.append(dialog);
  try {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    view.rerender(
      <VoiceoverPage
        {...voiceoverPageView}
        rows={voiceoverPageView.rows.slice(1)}
      />,
    );
    expect(focus).not.toHaveBeenCalled();
    dialog.open = false;
    fireEvent(dialog, new Event('close'));
    await Promise.resolve();
    expect(screen.getByRole('region', { name: 'Roles' })).toHaveFocus();
  } finally {
    dialog.remove();
  }
});

it('cancels queued modal-close focus when selection changes or the page unmounts', async () => {
  const view = render(
    <VoiceoverPage
      {...voiceoverPageView}
      selected={voiceoverPageView.rows[0]!}
    />,
  );
  const dialog = document.createElement('dialog');
  dialog.open = true;
  document.body.append(dialog);
  try {
    view.rerender(<VoiceoverPage {...voiceoverPageView} />);
    dialog.open = false;
    fireEvent(dialog, new Event('close'));
    view.rerender(
      <VoiceoverPage
        {...voiceoverPageView}
        selected={voiceoverPageView.rows[1]!}
      />,
    );
    await Promise.resolve();
    expect(screen.getByRole('region', { name: 'Cadence' })).toHaveFocus();
    dialog.open = true;
    view.rerender(<VoiceoverPage {...voiceoverPageView} />);
    const remove = vi.spyOn(dialog, 'removeEventListener');
    view.unmount();
    expect(remove).toHaveBeenCalledWith('close', expect.any(Function));
    dialog.open = false;
    fireEvent(dialog, new Event('close'));
    await Promise.resolve();
  } finally {
    dialog.remove();
  }
});

const originalHistory = history.state;
afterEach(() => history.replaceState(originalHistory, ''));

it('keeps ordering on the grid and remembers the precise opener per history entry', () => {
  const role = { ...voiceoverPageView.rows[0]!, actions: editableView };
  const props = { ...voiceoverPageView, featured: role, rows: [role] };
  const page = (selected: typeof role | null) => (
    <VoiceoverPage {...props} selected={selected} />
  );
  const view = render(page(null));
  const buttons = () => view.getAllByRole('button', { name: 'Open Tristana' });
  expect(screen.getAllByTitle('Drag to reorder')).toHaveLength(1);
  const visit = (index: number) => {
    fireEvent.click(buttons()[index]!);
    history.replaceState({ portfolioIndex: index + 1 }, '');
    view.rerender(page(role));
    expect(history.state.portfolioIndex).toBe(index + 1);
    expect(screen.queryByTitle('Drag to reorder')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Tristana' })).toBeEnabled();
    const state = history.state;
    history.replaceState(null, '');
    view.rerender(page(null));
    expect(buttons()[index]).toHaveFocus();
    return state;
  };
  const hero = visit(0);
  const card = visit(1);
  for (const [index, state] of [hero, card].entries()) {
    history.replaceState(state, '');
    view.rerender(page(role));
    history.replaceState(null, '');
    view.rerender(page(null));
    expect(buttons()[index]).toHaveFocus();
  }
  history.replaceState(card, '');
  view.rerender(
    <VoiceoverPage {...props} selected={voiceoverPageView.rows[1]!} />,
  );
  view.rerender(page(null));
  expect(screen.getByRole('region', { name: 'Roles' })).toHaveFocus();
});

it('brings an offscreen detail header into view only when entering the selection', () => {
  const view = render(<VoiceoverPage {...voiceoverPageView} />);
  const list = screen.getByRole('region', { name: 'Roles' });
  const scroll = vi.fn();
  list.scrollIntoView = scroll;
  vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, -123, 320, 820),
  );
  const selected = voiceoverPageView.rows[0]!;
  view.rerender(<VoiceoverPage {...voiceoverPageView} selected={selected} />);
  expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  view.rerender(
    <VoiceoverPage
      {...voiceoverPageView}
      selected={{ ...selected, title: 'Updated' }}
    />,
  );
  expect(scroll).toHaveBeenCalledOnce();
});
