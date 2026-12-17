import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { PressPage } from '../PressPage.presentational';
import {
  pressPageView,
  pressHeroView,
  PressPreview,
  CMS,
} from '../PressPage.stories';
it('opens canonical coverage, restores the originating card, and retains safe appearance links', () => {
  const open = vi.fn(),
    close = vi.fn();
  const view = render(<PressPage {...pressPageView} open={open} />);
  expect(screen.getByRole('link', { name: 'The Geekenders' })).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  );
  const origin = screen.getByRole('button', {
    name: 'Open Finding her voice again',
  });
  origin.focus();
  fireEvent.click(origin);
  expect(open).toHaveBeenCalledWith(pressPageView.entries[0]!.id);
  view.rerender(
    <PressPage
      {...pressPageView}
      selected={pressPageView.entries[0]!}
      close={close}
    />,
  );
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'Finding her voice again' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close detail' }));
  expect(close).toHaveBeenCalledOnce();
  view.rerender(<PressPage {...pressPageView} />);
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Open Finding her voice again' }),
  );
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Open The Patrick Scott Patterson Project',
    }),
  );
  view.rerender(<PressPage {...pressPageView} selected={pressHeroView} />);
  view.rerender(<PressPage {...pressPageView} {...CMS.args} />);
  for (const name of [
    'Add coverage',
    'Add appearance',
    'Add coverage heading',
    'Add appearances heading',
  ])
    fireEvent.click(screen.getByRole('button', { name }));
  view.rerender(
    <PressPage
      {...pressPageView}
      featured={null}
      entries={[]}
      appearances={[]}
      intro={null}
    />,
  );
  expect(screen.getByText('Coverage will appear here.')).toBeInTheDocument();
  expect(screen.getByText('Appearances will appear here.')).toBeInTheDocument();
  view.rerender(<PressPreview {...pressPageView} />);
  pressPageView.open();
  pressPageView.close();
  void pressPageView.retry();
});

it('shows the same category on the banner, in detail and on the surviving card after demotion', () => {
  const record = { ...pressHeroView, category: 'Career retrospective' };
  const other = { ...pressPageView.entries[0]!, title: record.title };
  const props = {
    ...pressPageView,
    featured: record,
    entries: [other, record],
  };
  const view = render(<PressPage {...props} />);
  const [banner] = screen.getAllByRole('article');
  expect(within(banner!).getByText(record.category)).toBeInTheDocument();
  expect(within(banner!).getByText(record.description)).toBeInTheDocument();
  expect(within(banner!).getByRole('img')).toHaveAttribute('loading', 'eager');
  fireEvent.click(within(banner!).getByRole('button'));
  view.rerender(<PressPage {...props} selected={record} />);
  expect(screen.getByText('Category')).toBeInTheDocument();
  expect(screen.getByText(record.category)).toBeInTheDocument();
  view.rerender(<PressPage {...props} featured={null} selected={record} />);
  fireEvent.click(screen.getByRole('button', { name: 'Close detail' }));
  view.rerender(<PressPage {...props} featured={null} />);
  const card = screen.getByText(record.category).closest('article')!;
  expect(within(card).getByRole('button')).toHaveFocus();
  expect(
    screen.getAllByRole('button', { name: 'Open ' + record.title })[1],
  ).toHaveFocus();
});

it('omits absent categories on the banner and in detail', () => {
  const record = { ...pressHeroView, category: null };
  const props = { ...pressPageView, featured: record };
  const view = render(<PressPage {...props} />);
  expect(
    within(screen.getAllByRole('article')[0]!).queryByText(
      pressHeroView.category,
    ),
  ).toBeNull();
  view.rerender(<PressPage {...props} selected={record} />);
  expect(screen.queryByText('Category')).toBeNull();
});

it('restores deleted coverage focus after modal closure', async () => {
  const view = render(
    <PressPage {...pressPageView} selected={pressPageView.entries[0]!} />,
  );
  const dialog = document.createElement('dialog');
  dialog.open = true;
  document.body.append(dialog);
  try {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    view.rerender(<PressPage {...pressPageView} entries={[]} />);
    expect(focus).not.toHaveBeenCalled();
    dialog.open = false;
    fireEvent(dialog, new Event('close'));
    await Promise.resolve();
    expect(screen.getByRole('region', { name: 'Coverage' })).toHaveFocus();
  } finally {
    dialog.remove();
  }
});
