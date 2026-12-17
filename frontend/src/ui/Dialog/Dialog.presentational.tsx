import * as stylex from '@stylexjs/stylex';
import {
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react';
import closeIcon from '../../assets/design/close.svg';
import { Button, IconButton } from '../Controls/Controls.presentational';
import { tokens } from '../tokens.stylex';

const css = stylex.create({
  dialog: {
    boxSizing: 'border-box',
    width: 'calc(100% - 32px)',
    maxWidth: 568,
    maxHeight: 'calc(100dvh - 40px)',
    overflowY: 'auto',
    padding: 0,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.line,
    borderTopWidth: 2,
    borderTopColor: tokens.accent,
    borderRadius: 5,
    backgroundColor: tokens.modal,
    color: tokens.foreground,
    boxShadow: '0 18px 48px -8px rgba(0,0,0,.56)',
    '::backdrop': {
      backgroundColor: 'rgba(9,9,9,.78)',
      backdropFilter: 'blur(5px)',
    },
  },
  body: {
    paddingBlock: 24,
    paddingInline: { default: 28, '@media (max-width: 600px)': 20 },
  },
  header: {
    display: 'flex',
    gap: 16,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  title: {
    fontFamily: tokens.serif,
    fontWeight: 400,
    fontSize: 30,
    lineHeight: '35px',
    letterSpacing: '-.6px',
    marginBlock: 8,
  },
  context: {
    fontFamily: tokens.sans,
    fontSize: 10,
    letterSpacing: '1.4px',
    color: tokens.accent,
    textTransform: 'uppercase',
  },
});
// The native backdrop, dialog border and scrollbar all target the dialog.
function onBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } =
    event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < left ||
    event.clientX >= right ||
    event.clientY < top ||
    event.clientY >= bottom
  );
}

// WebKit can skip buttons in the native Tab order unless explicitly included.
// Keep the actions reachable so Tab reaches the dialog boundary in both directions.
export function DialogButton(props: ComponentProps<typeof Button>) {
  return <Button tabIndex={0} {...props} />;
}

export interface DialogProps {
  readonly title: string;
  readonly context: string;
  readonly onClose: () => void;
  readonly dismissible?: boolean;
  readonly children: ReactNode;
}
export function Dialog({
  title,
  context,
  onClose,
  dismissible = true,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const startedOutside = useRef(false);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      {...stylex.props(css.dialog)}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const nodes = event.currentTarget.querySelectorAll<HTMLElement>(
          ':is(button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]):not(:disabled, [tabindex="-1"])',
        );
        const controls = Array.from(nodes);
        const index = controls.findIndex(
          (node) => node === document.activeElement,
        );
        // Leave intermediate Tab stops (including native date/time segments)
        // to the browser. Wrap at the boundary or recover a lost focus target.
        const boundary = event.shiftKey ? 0 : controls.length - 1;
        if (index >= 0 && index !== boundary) return;
        event.preventDefault();
        const next = event.shiftKey ? controls.at(-1) : controls[0];
        (next ?? event.currentTarget).focus();
      }}
      onCancel={(event) => {
        // Cancelling a nested file picker also bubbles a cancel event.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onPointerDown={(event) => {
        startedOutside.current =
          dismissible && event.button === 0 && onBackdrop(event);
      }}
      onPointerCancel={() => {
        startedOutside.current = false;
      }}
      onClick={(event) => {
        // A drag across the dialog boundary also generates a click on the dialog.
        const dismiss = startedOutside.current && onBackdrop(event);
        startedOutside.current = false;
        if (dismissible && dismiss) onClose();
      }}
    >
      <div {...stylex.props(css.body)}>
        <header {...stylex.props(css.header)}>
          <div>
            <span {...stylex.props(css.context)}>{context}</span>
            <h2 id={id} {...stylex.props(css.title)}>
              {title}
            </h2>
          </div>
          <IconButton
            aria-label="Close editor"
            tabIndex={0}
            disabled={!dismissible}
            onClick={onClose}
          >
            <img src={closeIcon} alt="" />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  );
}
