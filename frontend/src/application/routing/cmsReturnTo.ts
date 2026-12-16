const origin = 'https://portfolio.invalid';

// Match the CMS path segment, including its root with a query or fragment.
export function isCmsPath(path: string): boolean {
  return /^\/cms(?:[/?#]|$)/.test(path);
}

export function cmsReturnTo(value: string | null): string {
  try {
    const url = new URL(value ?? '/cms', origin);
    if (url.origin !== origin || !isCmsPath(url.pathname)) return '/cms';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/cms';
  }
}

export function loginReturnTo(path: string): string {
  return cmsReturnTo(new URL(path, origin).searchParams.get('returnTo'));
}
