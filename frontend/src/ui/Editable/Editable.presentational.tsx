import * as stylex from '@stylexjs/stylex';
import {
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react';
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
  before: { boxShadow: `0 -3px 0 ${tokens.accent}` },
  after: { boxShadow: `0 3px 0 ${tokens.accent}` },
  tools: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    padding: 2,
    position: 'absolute',
    top: -26,
    right: 0,
    zIndex: 2,
    animationName: appear,
    animationDuration: {
      default: '.16s',
      '@media (prefers-reduced-motion: reduce)': '0s',
    },
    animationTimingFunction: 'ease-out',
  },
  inside: { top: 2, right: 2 },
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
function dropSide(event: DragEvent<HTMLDivElement>) {
  const { top, height } = event.currentTarget.getBoundingClientRect();
  return event.clientY > top + height / 2 ? 'after' : 'before';
}

export function Editable({
  actions,
  label,
  children,
  placement = 'above',
}: {
  readonly actions: EditableActions | null;
  readonly label: string;
  readonly children: ReactNode;
  readonly placement?: 'above' | 'inside';
}) {
  const [side, setSide] = useState<'before' | 'after' | null>(null);
  const moveFocus = useRef<HTMLButtonElement | null>(null);
  const busy = actions?.disabled;
  useLayoutEffect(() => {
    const button = moveFocus.current;
    if (busy || !button?.isConnected) return;
    moveFocus.current = null;
    if (
      document.activeElement !== document.body &&
      document.activeElement !== button
    )
      return;
    // The same direction becomes unavailable at the ends of the list.
    const target = button.disabled
      ? button.parentElement!.querySelector<HTMLButtonElement>(
          'button:enabled',
        )!
      : button;
    target.focus();
  }, [busy]);
  if (actions === null) return children;
  const { order, disabled } = actions;
  return (
    <div
      {...stylex.props(
        css.wrapper,
        side === 'before' && css.before,
        side === 'after' && css.after,
      )}
      draggable={order !== null && !disabled}
      onDragStart={(event) => {
        if (order === null || disabled) return;
        event.dataTransfer.setData('text/x-elspeth-scope', order.scope);
        event.dataTransfer.setData('text/x-elspeth-id', String(order.id));
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(event) => {
        if (order !== null && !disabled) {
          event.preventDefault();
          setSide(dropSide(event));
        }
      }}
      onDragLeave={() => setSide(null)}
      onDragEnd={() => setSide(null)}
      onDrop={(event) => {
        setSide(null);
        if (
          order === null ||
          disabled ||
          event.dataTransfer.getData('text/x-elspeth-scope') !== order.scope
        )
          return;
        event.preventDefault();
        const id = event.dataTransfer.getData('text/x-elspeth-id');
        if (id !== '') order.drop(id, dropSide(event));
      }}
    >
      {children}
      {order !== null && (
        <span {...stylex.props(css.grip)} title="Drag to reorder">
          <img src={gripIcon} alt="" />
        </span>
      )}
      <div
        role="group"
        aria-label={`${label} editor controls`}
        {...stylex.props(css.tools, placement === 'inside' && css.inside)}
      >
        {order !== null && (
          <>
            <button
              type="button"
              {...stylex.props(css.button)}
              aria-label={`Move ${label} up`}
              disabled={disabled || order.up === null}
              onClick={(event) => {
                moveFocus.current = event.currentTarget;
                order.up!();
              }}
            >
              ↑
            </button>
            <button
              type="button"
              {...stylex.props(css.button)}
              aria-label={`Move ${label} down`}
              disabled={disabled || order.down === null}
              onClick={(event) => {
                moveFocus.current = event.currentTarget;
                order.down!();
              }}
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
            {...stylex.props(css.button, css.danger)}
            disabled={disabled}
            onClick={(event) => {
              event.currentTarget.focus();
              actions.remove!();
            }}
            aria-label={`Delete ${label}`}
          >
            <img src={deleteIcon} alt="" />
          </button>
        )}
        <button
          type="button"
          {...stylex.props(css.button)}
          disabled={disabled}
          onClick={(event) => {
            event.currentTarget.focus();
            actions.edit();
          }}
          aria-label={`Edit ${label}`}
        >
          <img src={editIcon} alt="" />
        </button>
      </div>
    </div>
  );
}
