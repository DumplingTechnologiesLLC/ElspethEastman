import { PageKind } from '../../domain/models/Page';
import type { Page } from '../../domain/models/Page';
import type { PageRoute } from '../../domain/models/PageRoute';

const origin = 'https://portfolio.invalid';

// Match Django's slug alphabet. Encoded separators must stay inside their segment.
function decodeSlug(segment: string): string {
  try {
    const decoded = decodeURIComponent(segment);
    return /^[\w-]+$/.test(decoded) ? decoded : segment;
  } catch {
    return segment;
  }
}

function parsePathname(raw: string) {
  const pathname = raw.split('/').map(decodeSlug).join('/');
  return {
    pathname,
    editor: pathname === '/cms' || pathname.startsWith('/cms/'),
  };
}

export function isCmsPathname(pathname: string): boolean {
  return parsePathname(pathname).editor;
}

export function pageHref(page: Page, editor: boolean): string {
  const suffix = page.slug === '' ? '' : `/${page.slug}`;
  return editor ? `/cms${suffix}` : suffix || '/';
}

function selectionParameter(kind: PageKind): 'role' | 'entry' | null {
  return kind === PageKind.Voiceover
    ? 'role'
    : kind === PageKind.Press
      ? 'entry'
      : null;
}

function selectedId(value: string | null): string | null {
  return value !== null &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
    ? value.toLowerCase()
    : null;
}

export function resolvePageRoute(
  path: string,
  pages: readonly Page[],
): PageRoute {
  const url = new URL(path, origin);
  const { pathname, editor } = parsePathname(url.pathname.replace(/\/$/, ''));
  if (pathname === '/login') return { type: 'login' };
  const slug = (editor ? pathname.slice(4) : pathname).replace(/^\//, '');
  const page = pages.find((candidate) => candidate.slug === slug);
  if (!page) return { type: 'missing', editor };
  const parameter = selectionParameter(page.kind);
  return {
    type: 'page',
    page,
    editor,
    selectedId: selectedId(
      parameter === null ? null : url.searchParams.get(parameter),
    ),
    anchor: url.hash,
  };
}

export function withSelection(
  path: string,
  kind: PageKind,
  id: string | null,
): string {
  const parameter = selectionParameter(kind);
  if (parameter === null) return path;
  const url = new URL(path, origin);
  if (id === null) url.searchParams.delete(parameter);
  else url.searchParams.set(parameter, String(id));
  return url.pathname + url.search + url.hash;
}

export function renamedPagePath(
  path: string,
  page: Page,
  editor: boolean,
): string {
  const url = new URL(path, origin);
  return pageHref(page, editor) + url.search + url.hash;
}
