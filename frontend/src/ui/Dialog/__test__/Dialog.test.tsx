import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Dialog } from '../Dialog.presentational';
import meta from '../Dialog.stories';

it('opens a native modal, delegates dismissals, locks scrolling, and restores the connected opener', () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const close = vi.fn();
  const view = render(
    <Dialog title="Edit entry" context="Portfolio" onClose={close}>
      <input aria-label="Title" />
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog');
  const first = screen.getByRole('button', { name: 'Close editor' });
  const last = screen.getByLabelText('Title');
  fireEvent.keyDown(first, { key: 'Enter' });
  fireEvent.keyDown(dialog, { key: 'Tab' });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  expect(fireEvent.keyDown(last, { key: 'Tab', shiftKey: true })).toBe(true);
  expect(document.activeElement).toBe(last);
  first.focus();
  expect(fireEvent.keyDown(first, { key: 'Tab' })).toBe(true);
  expect(document.activeElement).toBe(first);
  last.focus();
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(first);
  opener.focus();
  fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  expect(dialog).toHaveAttribute('open');
  expect(document.body.style.overflow).toBe('hidden');
  fireEvent.click(screen.getByLabelText('Title'));
  fireEvent(
    screen.getByLabelText('Title'),
    new Event('cancel', { bubbles: true }),
  );
  expect(close).not.toHaveBeenCalled();
  fireEvent.pointerDown(dialog, { button: 0 });
  fireEvent.click(dialog);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
  expect(close).toHaveBeenCalledTimes(3);
  view.unmount();
  expect(document.body.style.overflow).toBe('');
  expect(document.activeElement).toBe(opener);
  opener.remove();
});

it('contains focus restoration when the opener was removed or was not an HTML element', () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const first = render(<Dialog {...meta.args} />);
  opener.remove();
  first.unmount();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('tabindex', '0');
  document.body.append(svg);
  svg.focus();
  const second = render(<Dialog {...meta.args} />);
  fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
  second.unmount();
  svg.remove();
});

it('keeps Tab inside a pending dialog with no enabled controls', () => {
  render(
    <Dialog
      title="Publishing"
      context="Portfolio"
      dismissible={false}
      onClose={vi.fn()}
    >
      <button disabled>Publishing…</button>
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog');
  const focus = vi.spyOn(dialog, 'focus');
  expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(false);
  expect(focus).toHaveBeenCalledOnce();
  expect(dialog).toHaveAttribute('open');
});

it('only dismisses after a primary click that starts and ends on the backdrop', () => {
  const close = vi.fn();
  render(
    <Dialog {...meta.args} onClose={close}>
      <textarea aria-label="Draft" />
    </Dialog>,
  );
  const dialog = screen.getByRole('dialog');
  const draft = screen.getByLabelText('Draft');
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(20, 20, 300, 200),
  );
  const outside = { button: 0, clientX: 10, clientY: 40 };
  const inside = { ...outside, clientX: 40 };
  fireEvent.pointerDown(draft, inside);
  fireEvent.click(dialog, outside);
  fireEvent.pointerDown(dialog, outside);
  fireEvent.click(dialog, inside);
  fireEvent.pointerDown(dialog, inside);
  fireEvent.click(dialog, outside);
  fireEvent.pointerDown(dialog, outside);
  fireEvent.pointerCancel(dialog);
  fireEvent.click(dialog, outside);
  fireEvent.pointerDown(dialog, { ...outside, button: 2 });
  fireEvent.click(dialog, outside);
  expect(close).not.toHaveBeenCalled();
  for (const point of [
    outside,
    { ...inside, clientX: 320 },
    { ...inside, clientY: 10 },
    { ...inside, clientY: 220 },
  ]) {
    fireEvent.pointerDown(dialog, point);
    fireEvent.click(dialog, point);
    fireEvent.click(dialog, point);
  }
  expect(close).toHaveBeenCalledTimes(4);
});
