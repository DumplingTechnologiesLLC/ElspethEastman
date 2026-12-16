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
    flexWrap: 'wrap',
    animationName: appear,
    animationDuration: {
      default: '.16s',
      '@media (prefers-reduced-motion: reduce)': '0s',
    },
    animationTimingFunction: 'ease-out',
  },
  inlineWrapper: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr) auto',
    alignItems: 'center',
    gap: 8,
    padding: 4,
  },
  inlineGrip: { position: 'static', gridRow: 1, gridColumn: 1 },
  inlineTools: { position: 'static', gridRow: 1, gridColumn: 3, gap: 4 },
  // In normal flow the toolbar grows with its buttons. Leave room for the drag handle.
  below: { marginTop: 6, padding: 4, paddingInlineStart: 44, gap: 4 },
  belowGrip: { bottom: 4, left: 4 },
  touchButton: { width: 36, height: 36 },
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
function dropSide(event: DragEvent<HTMLDivElement>) {
  const { top, height } = event.currentTarget.getBoundingClientRect();
  return event.clientY > top + height / 2 ? 'after' : 'before';
}

export function Editable({
  actions,
  label,
  children,
  placement = 'below',
}: {
  readonly actions: EditableActions | null;
  readonly label: string;
  readonly children: ReactNode;
  readonly placement?: 'below' | 'inside' | 'inline';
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
  const inline = placement === 'inline';
  const buttonSize = placement !== 'inside' && css.touchButton;
  return (
    <div
      {...stylex.props(
        css.wrapper,
        inline && css.inlineWrapper,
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
        <span
          {...stylex.props(
            css.grip,
            inline && css.inlineGrip,
            placement === 'below' && css.belowGrip,
            buttonSize,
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
          placement === 'inside' && css.inside,
          placement === 'below' && css.below,
          inline && css.inlineTools,
        )}
      >
        {order !== null && (
          <>
            <button
              type="button"
              {...stylex.props(css.button, buttonSize)}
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
              {...stylex.props(css.button, buttonSize)}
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
            {...stylex.props(css.button, buttonSize, css.danger)}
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
          {...stylex.props(css.button, buttonSize)}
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
