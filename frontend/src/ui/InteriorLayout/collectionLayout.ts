import * as stylex from '@stylexjs/stylex';

/** Size collections against the space left beside the intro. Authored labels
 * and URLs can be wider than a card even when the viewport is wide. */
export const collectionLayout = stylex.create({
  stack: {
    display: 'flex',
    flexDirection: 'column',
    containerType: 'inline-size',
    overflowWrap: 'anywhere',
    minWidth: 0,
  },
  twoColumns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2,minmax(0,1fr))',
      '@container (max-width: 720px)': 'minmax(0,1fr)',
    },
  },
  threeColumns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(3,minmax(0,1fr))',
      '@container (max-width: 720px)': 'minmax(0,1fr)',
    },
  },
});
