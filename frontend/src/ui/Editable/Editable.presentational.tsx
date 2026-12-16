import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import type { EditableActions } from '../../application/viewModels/EditableActions';
import editIcon from '../../assets/design/edit.svg';
import deleteIcon from '../../assets/design/delete.svg';
import gripIcon from '../../assets/design/grip.svg';
import { tokens } from '../tokens.stylex';

const appear = stylex.keyframes({
  from: { opacity: 0, transform: 'translateY(2px)' },
  to: { opacity: 1, transform: 'translateY(0)' },
});
const css = stylex.create({
  wrapper: {
    position: 'relative',
    outlineWidth: 1,
    outlineStyle: 'dashed',
    outlineColor: tokens.accentBorder,
    outlineOffset: 2,
    minWidth: 0,
  },
  tools: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    padding: 2,
    flexWrap: 'wrap',
    animationName: appear,
    animationDuration: {
      default: '.16s',
      '@media (prefers-reduced-motion: reduce)': '0s',
    },
    animationTimingFunction: 'ease-out',
  },
  // In normal flow the toolbar grows with its buttons. Leave room for the drag handle.
  below: { marginTop: 6, padding: 4, paddingInlineStart: 44, gap: 4 },
  touch: { width: 36, height: 36 },
  belowGrip: { bottom: 4, left: 4 },
  inside: { position: 'absolute', top: 2, right: 2, zIndex: 2 },
  button: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 24,
    height: 24,
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    backgroundColor: { default: tokens.accent, ':hover': '#dba86e' },
    cursor: { default: 'pointer', ':disabled': 'wait' },
    color: tokens.canvas,
    fontSize: 12,
    opacity: { default: 1, ':disabled': 0.4 },
  },
  danger: { backgroundColor: { default: '#b8493d', ':hover': '#ca6458' } },
  grip: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 24,
    height: 24,
    backgroundColor: tokens.accent,
    borderRadius: 3,
    cursor: 'grab',
    position: 'absolute',
    left: 2,
    bottom: 2,
  },
  feature: {
    width: 'auto',
    paddingInline: 6,
    fontSize: 9,
    letterSpacing: '.05em',
    fontFamily: tokens.sans,
    textTransform: 'uppercase',
  },
});
export function Editable({
  actions,
  label,
  children,
  placement = 'below',
}: {
  readonly actions: EditableActions | null;
  readonly label: string;
  readonly children: ReactNode;
  readonly placement?: 'below' | 'inside';
}) {
  if (actions === null) return children;
  const { order, disabled } = actions;
  return (
    <div
      {...stylex.props(css.wrapper)}
      draggable={order !== null && !disabled}
      onDragStart={(event) => {
        if (order === null || disabled) return;
        event.dataTransfer.setData('text/x-elspeth-scope', order.scope);
        event.dataTransfer.setData('text/x-elspeth-id', String(order.id));
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(event) => {
        if (order !== null && !disabled) event.preventDefault();
      }}
      onDrop={(event) => {
        if (
          order === null ||
          disabled ||
          event.dataTransfer.getData('text/x-elspeth-scope') !== order.scope
        )
          return;
        event.preventDefault();
        const id = event.dataTransfer.getData('text/x-elspeth-id');
        if (id !== '') order.before(id);
      }}
    >
      {children}
      {order !== null && (
        <span
          {...stylex.props(
            css.grip,
            placement === 'below' && css.belowGrip,
            placement === 'below' && css.touch,
          )}
          title="Drag to reorder"
        >
          <img src={gripIcon} alt="" />
        </span>
      )}
      <div
        role="group"
        aria-label={`${label} editor controls`}
        {...stylex.props(
          css.tools,
          placement === 'inside' ? css.inside : css.below,
        )}
      >
        {order !== null && (
          <>
            <button
              type="button"
              {...stylex.props(css.button, placement === 'below' && css.touch)}
              aria-label={`Move ${label} up`}
              disabled={disabled || order.up === null}
              onClick={order.up ?? undefined}
            >
              ↑
            </button>
            <button
              type="button"
              {...stylex.props(css.button, placement === 'below' && css.touch)}
              aria-label={`Move ${label} down`}
              disabled={disabled || order.down === null}
              onClick={order.down ?? undefined}
            >
              ↓
            </button>
          </>
        )}
        {actions.feature !== null && (
          <button
            type="button"
            {...stylex.props(css.button, css.feature)}
            disabled={disabled}
            onClick={actions.feature.apply}
          >
            {actions.feature.label}
          </button>
        )}
        {actions.remove !== null && (
          <button
            type="button"
            {...stylex.props(
              css.button,
              placement === 'below' && css.touch,
              css.danger,
            )}
            disabled={disabled}
            onClick={actions.remove}
            aria-label={`Delete ${label}`}
          >
            <img src={deleteIcon} alt="" />
          </button>
        )}
        <button
          type="button"
          {...stylex.props(css.button, placement === 'below' && css.touch)}
          disabled={disabled}
          onClick={actions.edit}
          aria-label={`Edit ${label}`}
        >
          <img src={editIcon} alt="" />
        </button>
      </div>
    </div>
  );
}
