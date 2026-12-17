import { useEffect, useRef } from 'react';

/** Preserves keyboard focus across detail transitions and modal closure. */
export function useEntryFocus(selectedId: string | null) {
  const list = useRef<HTMLDivElement>(null),
    detail = useRef<HTMLDivElement>(null),
    pending = useRef<string | undefined>(undefined),
    selection = useRef<{ id?: string; opener?: string } | null>(null);

  useEffect(() => {
    if (selectedId !== null) {
      // Remember the exact hero or grid button on this detail's history entry.
      // Leave the router's position intact, including on Back and Forward.
      if (pending.current !== undefined) {
        history.replaceState(
          {
            ...history.state,
            entryFocus: { id: selectedId, opener: pending.current },
          },
          '',
        );
        pending.current = undefined;
      }
      const saved = history.state?.entryFocus;
      selection.current = saved?.id === selectedId ? saved : {};
      const region = detail.current;
      if (region) {
        region.focus({ preventScroll: true });
        if (region.getBoundingClientRect().top < 0)
          region.scrollIntoView({ block: 'start' });
      }
    } else if (selection.current !== null) {
      const { id, opener } = selection.current;
      selection.current = null;
      const restoreFocus = () => {
        const buttons = Array.from(
          list.current?.querySelectorAll<HTMLButtonElement>(
            '[data-entry-focus]',
          ) ?? [],
        );
        // Demotion can remove the opener while its record survives in the grid.
        const replacement =
          buttons.find((button) => button.dataset.entryFocus === opener) ??
          buttons.find((button) => button.dataset.entryId === id);
        (replacement ?? list.current)?.focus();
      };
      const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
      if (dialog !== null) {
        let active = true;
        const afterClose = () =>
          queueMicrotask(() => {
            if (active) restoreFocus();
          });
        dialog.addEventListener('close', afterClose, { once: true });
        return () => {
          active = false;
          dialog.removeEventListener('close', afterClose);
        };
      }
      restoreFocus();
    }
  }, [selectedId]);
  return {
    list,
    detail,
    remember: (button: HTMLButtonElement) => {
      pending.current = button.dataset.entryFocus;
    },
  };
}
