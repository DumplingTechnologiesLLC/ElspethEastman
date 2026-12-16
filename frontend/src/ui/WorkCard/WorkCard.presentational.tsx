import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import type { WorkEntryView } from '../../application/viewModels/WorkEntryView';
import { EntryTrigger } from './EntryTrigger.presentational';
import { Editable } from '../Editable/Editable.presentational';
import { ActionLink } from '../Controls/Controls.presentational';
import { tokens } from '../tokens.stylex';
const css = stylex.create({
  card: {
    boxSizing: 'border-box',
    position: 'relative',
    minHeight: 418.3,
    display: 'flex',
    flexDirection: 'column',
    overflowWrap: 'anywhere',
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: tokens.surface,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: {
      default: tokens.line,
      ':focus-within': tokens.accent,
      ':hover': 'rgba(242,238,231,.32)',
    },
  },
  bannerImage: {
    minWidth: 0,
    height: { default: '100%', '@media (max-width: 760px)': 300 },
  },
  bannerTop: {
    boxSizing: 'border-box',
    minHeight: { default: 0, '@media (max-width: 760px)': 300 },
  },
  bannerText: {
    padding: {
      default: 'clamp(24px, 3vw, 38px)',
      '@media (max-width: 760px)': 20,
    },
  },
  bannerTitle: {
    fontSize: {
      default: 'clamp(36px, 4.6vw, 64px)',
      '@media (max-width: 760px)': 32,
    },
    lineHeight: 1.04,
    letterSpacing: '-.035em',
  },
  bannerDescription: { fontSize: 12.2, lineHeight: 1.48 },
  category: {
    margin: 0,
    marginTop: 12,
    color: tokens.copy,
    fontFamily: tokens.sans,
    fontSize: 11,
    lineHeight: 1.4,
  },
  hero: { minHeight: { default: 470, '@media (max-width: 760px)': 418.3 } },
  image: {
    minWidth: 0,
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: 'center',
    filter: 'grayscale(1)',
    transform: 'scale(1.033)',
    transition: {
      default: 'filter .49s ease-out, transform .49s ease-out',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
  },
  active: { filter: 'grayscale(0)', transform: 'scale(1.112)' },
  overlay: {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
    backgroundImage:
      'linear-gradient(180deg,rgba(4,4,4,.1) 0%,rgba(5,5,5,.18) 32%,rgba(6,6,6,.92) 84%,rgba(6,6,6,.98) 100%),linear-gradient(90deg,rgba(4,4,4,.25),transparent 62%)',
  },
  text: {
    position: 'relative',
    marginTop: 'auto',
    padding: 'clamp(16px, 2.25vw, 28px)',
    backgroundImage:
      'linear-gradient(transparent,rgba(5,5,5,.58) 34px,rgba(5,5,5,.68))',
    textAlign: 'left',
    pointerEvents: 'none',
  },
  eyebrow: {
    fontFamily: tokens.sans,
    fontSize: 9.6,
    letterSpacing: '1.536px',
    textTransform: 'uppercase',
    color: tokens.accent,
    margin: 0,
  },
  title: {
    display: 'block',
    fontFamily: tokens.serif,
    fontSize: 41.472,
    lineHeight: 1,
    fontWeight: 400,
    letterSpacing: '-1.0368px',
    color: tokens.foreground,
    marginTop: 7,
    marginBottom: 0,
    overflowWrap: 'anywhere',
  },
  description: {
    display: 'block',
    fontFamily: tokens.sans,
    fontSize: 11.68,
    lineHeight: '17.053px',
    color: '#c1bbb3',
    marginTop: 10,
    marginBottom: 0,
    whiteSpace: 'pre-line',
  },
  top: {
    position: 'relative',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 8,
    padding: 14,
  },
  badge: {
    color: tokens.accent,
    backgroundColor: tokens.canvas,
    padding: 6,
    fontFamily: tokens.sans,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: '1px',
  },
  action: {
    marginInlineStart: 'auto',
    minWidth: 0,
    backgroundColor: 'rgba(9,9,9,.65)',
  },
});
export function WorkCard({
  entry,
  onOpen,
  hero = false,
  banner = false,
}: {
  readonly entry: WorkEntryView;
  readonly onOpen?: (button: HTMLButtonElement) => void;
  readonly hero?: boolean;
  readonly banner?: boolean;
}) {
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false);
  const active = hovered || focused;
  return (
    <Editable
      inCollection={!hero && !banner}
      actions={entry.actions}
      label={entry.title}
    >
      <article
        {...stylex.props(css.card, hero && css.hero)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setFocused(false);
        }}
      >
        {entry.image !== null && (
          <img
            {...stylex.props(
              css.image,
              banner && css.bannerImage,
              active && css.active,
            )}
            src={entry.image.url}
            srcSet={entry.image.srcSet}
            sizes={
              hero || banner
                ? '(max-width: 760px) 100vw, 59vw'
                : '(max-width: 760px) 100vw, 30vw'
            }
            alt={entry.image.altText}
            loading={hero || banner ? 'eager' : 'lazy'}
          />
        )}
        <div {...stylex.props(css.overlay)} />

        <div {...stylex.props(css.top, banner && css.bannerTop)}>
          {entry.badge !== null && (
            <span {...stylex.props(css.badge)}>{entry.badge}</span>
          )}
          {onOpen === undefined && entry.action !== null && (
            <div {...stylex.props(css.action)}>
              <ActionLink
                href={entry.action.href}
                external={entry.action.isExternal}
              >
                {entry.action.label}
              </ActionLink>
            </div>
          )}
        </div>
        <div {...stylex.props(css.text, banner && css.bannerText)}>
          <p {...stylex.props(css.eyebrow)}>{entry.eyebrow}</p>
          <h2 {...stylex.props(css.title, banner && css.bannerTitle)}>
            {entry.title}
          </h2>
          <p
            {...stylex.props(css.description, banner && css.bannerDescription)}
          >
            {entry.description}
          </p>
          {entry.category != null && (
            <p {...stylex.props(css.category)}>{entry.category}</p>
          )}
        </div>
        {onOpen !== undefined && (
          <EntryTrigger
            entry={entry}
            featured={hero || banner}
            onOpen={onOpen}
          />
        )}
      </article>
    </Editable>
  );
}
