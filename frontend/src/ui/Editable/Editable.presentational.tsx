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
import deleteIcon from '../../assets/design/trash.svg';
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
    outlineStyle: 'solid',
    outlineColor: tokens.accentBorder,
    outlineOffset: 0,
    minWidth: 0,
  },
  before: { boxShadow: `0 -3px 0 ${tokens.accent}` },
  after: { boxShadow: `0 3px 0 ${tokens.accent}` },

  inlineWrapper: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingInlineStart: 8,
  },
  inlineTools: { marginTop: 0, borderTopWidth: 0 },

  // These are normal-flow siblings. The toolbar can wrap without covering the item.
  tools: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    padding: 6,
    marginTop: 6,
    minWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.line,
    backgroundColor: '#151411',
    animationName: appear,
    animationDuration: {
      default: '.16s',
      '@media (prefers-reduced-motion: reduce)': '0s',
    },
    animationTimingFunction: 'ease-out',
  },
  cluster: { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  movement: { marginInlineEnd: 'auto' },
  button: {
    boxSizing: 'border-box',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    padding: 0,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.line, ':hover': tokens.accent },
    borderRadius: 4,
    backgroundColor: { default: '#211f1c', ':hover': '#383028' },
    cursor: { default: 'pointer', ':disabled': 'default' },
    color: tokens.foreground,
    fontFamily: tokens.sans,
    fontSize: 19,
    outlineOffset: 2,
    opacity: { default: 1, ':disabled': 0.38 },
  },
  edit: { backgroundColor: '#614526', borderColor: tokens.accentBorder },
  danger: {
    borderColor: { default: 'rgba(235,154,145,.3)', ':hover': tokens.error },
  },
  grip: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    opacity: { default: 0.72, ':hover': 1 },
    cursor: 'grab',
  },
  feature: {
    // Keep the button in the same row when Feature becomes Remove feature.
    width: 108,
    maxWidth: '100%',
    height: 'auto',
    minHeight: 36,
    padding: '6px 8px',
    overflowWrap: 'anywhere',
    fontSize: 11,
    letterSpacing: '.025em',
    color: '#e8b780',
    borderColor: tokens.accentBorder,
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
  inCollection = false,
}: {
  readonly actions: EditableActions | null;
  readonly label: string;
  readonly children: ReactNode;
  readonly placement?: 'below' | 'inline';
  /** Only rows in the ordered list can initiate or accept moves. */
  readonly inCollection?: boolean;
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
      ? button
          .closest('[role=group]')!
          .querySelector<HTMLButtonElement>('button:enabled')!
      : button;
    target.focus();
  }, [busy]);
  if (actions === null) return children;
  const inline = placement === 'inline';
  const { disabled, feature } = actions;
  const order = inCollection ? actions.order : null;
  return (
    <div
      {...stylex.props(
        css.wrapper,
        inline && css.inlineWrapper,
        side === 'before' && css.before,
        side === 'after' && css.after,
      )}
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

      <div
        role="group"
        aria-label={`${label} editor controls`}
        {...stylex.props(css.tools, inline && css.inlineTools)}
      >
        {order !== null && (
          <div {...stylex.props(css.cluster, css.movement)}>
            <span
              {...stylex.props(css.grip)}
              title="Drag to reorder"
              draggable={!disabled}
              onDragStart={(event) => {
                if (disabled) return;
                event.dataTransfer.setData('text/x-elspeth-scope', order.scope);
                event.dataTransfer.setData('text/x-elspeth-id', order.id);
                event.dataTransfer.effectAllowed = 'move';
              }}
            >
              <img
                src={gripIcon}
                width="10"
                height="14"
                draggable={false}
                alt=""
              />
            </span>
            <button
              type="button"
              {...stylex.props(css.button)}
              aria-label={`Move ${label} up`}
              title={`Move ${label} up`}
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
              title={`Move ${label} down`}
              disabled={disabled || order.down === null}
              onClick={(event) => {
                moveFocus.current = event.currentTarget;
                order.down!();
              }}
            >
              ↓
            </button>
          </div>
        )}
        {feature !== null && (
          <button
            type="button"
            {...stylex.props(css.button, css.feature)}
            data-feature-row={order?.id}
            disabled={disabled}
            onClick={async (event) => {
              const button = event.currentTarget;
              // The banner disappears on demotion. Capture its matching row
              // before saving so a later navigation cannot redirect focus.
              const row = inCollection
                ? button
                : Array.from(
                    document.querySelectorAll<HTMLButtonElement>(
                      '[data-feature-row]',
                    ),
                  ).find(
                    (item) => item.dataset.featureRow === actions.order?.id,
                  );
              button.focus();
              await feature.apply();
              if (
                document.activeElement === document.body ||
                document.activeElement === button
              )
                (button.isConnected ? button : row)?.focus();
            }}
          >
            {feature.label}
          </button>
        )}
        <div {...stylex.props(css.cluster)}>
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
              title={`Delete ${label}`}
            >
              <img src={deleteIcon} alt="" />
            </button>
          )}
          <button
            type="button"
            {...stylex.props(css.button, css.edit)}
            disabled={disabled}
            onClick={(event) => {
              event.currentTarget.focus();
              actions.edit();
            }}
            aria-label={`Edit ${label}`}
            title={`Edit ${label}`}
          >
            <img src={editIcon} width="14" height="14" alt="" />
          </button>
        </div>
      </div>
    </div>
  );
}
