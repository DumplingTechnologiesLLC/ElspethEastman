import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import type { PressEntryView } from '../../application/viewModels/PressEntryView';
import { EntryTrigger } from '../WorkCard/EntryTrigger.presentational';
import { Editable } from '../Editable/Editable.presentational';
import { tokens } from '../tokens.stylex';
const css = stylex.create({
  card: {
    position: 'relative',
    minWidth: 0,
    overflowWrap: 'anywhere',
    backgroundColor: tokens.surface,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: {
      default: tokens.line,
      ':focus-within': tokens.accent,
      ':hover': tokens.accentBorder,
    },
    overflow: 'hidden',
  },
  imageBox: {
    height: { default: 309.75, '@container (max-width: 400px)': 220 },
    overflow: 'hidden',
  },
  image: {
    display: 'block',
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    filter: 'grayscale(1)',
    transform: 'scale(1.015)',
    transition: {
      default: 'filter .49s ease-out,transform .49s ease-out',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
  },
  active: { filter: 'grayscale(0)', transform: 'scale(1.08)' },
  body: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: '18px 20px 16px',
    minHeight: 122,
    pointerEvents: 'none',
  },
  eyebrow: {
    fontFamily: tokens.sans,
    fontSize: 8.96,
    letterSpacing: '1.34px',
    textTransform: 'uppercase',
    color: tokens.accent,
    margin: 0,
  },
  title: {
    fontFamily: tokens.serif,
    fontWeight: 400,
    fontSize: { default: 29.6, '@media (max-width: 760px)': 26 },
    lineHeight: 1.08,
    color: tokens.foreground,
    margin: 0,
  },
  outlet: {
    fontFamily: tokens.sans,
    fontSize: 11.04,
    color: tokens.secondary,
    margin: 0,
  },
  footer: {
    display: 'flex',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.line,
    fontFamily: tokens.sans,
    fontSize: 10.56,
    color: tokens.copy,
  },
  badge: {
    pointerEvents: 'none',
    position: 'absolute',
    top: 10,
    left: 10,
    padding: 5,
    backgroundColor: tokens.canvas,
    color: tokens.accent,
    fontFamily: tokens.sans,
    fontSize: 9,
    textTransform: 'uppercase',
  },
});
export function CoverageCard({
  entry,
  onOpen,
}: {
  readonly entry: PressEntryView;
  readonly onOpen: (button: HTMLButtonElement) => void;
}) {
  const [active, setActive] = useState(false);
  return (
    <Editable inCollection label={entry.title} actions={entry.actions}>
      <article
        {...stylex.props(css.card)}
        onMouseEnter={() => setActive(true)}
        onMouseLeave={() => setActive(false)}
        onFocus={() => setActive(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setActive(false);
        }}
      >
        {entry.image !== null && (
          <div {...stylex.props(css.imageBox)}>
            <img
              {...stylex.props(css.image, active && css.active)}
              src={entry.image.url}
              srcSet={entry.image.srcSet}
              sizes="auto, (max-width: 760px) calc(100vw - 42px), (max-width: 1236px) 59vw, 30vw"
              alt={entry.image.altText}
              loading="lazy"
            />
          </div>
        )}
        <div {...stylex.props(css.body)}>
          <p {...stylex.props(css.eyebrow)}>{entry.eyebrow}</p>
          <h2 {...stylex.props(css.title)}>{entry.title}</h2>
          <p {...stylex.props(css.outlet)}>{entry.outlet}</p>
          <div {...stylex.props(css.footer)}>
            <span>{entry.category}</span>
            <span>{entry.action?.label ?? 'Read'}</span>
          </div>
        </div>
        <EntryTrigger entry={entry} onOpen={onOpen} />
        {entry.badge !== null && (
          <span {...stylex.props(css.badge)}>{entry.badge}</span>
        )}
      </article>
    </Editable>
  );
}
