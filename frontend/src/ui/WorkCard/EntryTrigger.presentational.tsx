import * as stylex from '@stylexjs/stylex';
import type { WorkEntryView } from '../../application/viewModels/WorkEntryView';

const css = stylex.create({
  open: {
    position: 'absolute',
    inset: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    outlineOffset: -4,
  },
});

/** Placement distinguishes the two CMS copies. The ID survives a feature change. */
export function EntryTrigger({
  entry,
  featured = false,
  onOpen,
}: {
  readonly entry: Pick<WorkEntryView, 'id' | 'title'>;
  readonly featured?: boolean;
  readonly onOpen: (button: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      {...stylex.props(css.open)}
      aria-label={`Open ${entry.title}`}
      data-entry-focus={entry.id + (featured ? '-hero' : '-card')}
      data-entry-id={entry.id}
      onClick={(event) => onOpen(event.currentTarget)}
    />
  );
}
