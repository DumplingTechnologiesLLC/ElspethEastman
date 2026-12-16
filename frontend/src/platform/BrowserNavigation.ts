import type { Navigation, PendingEdit } from '../domain/ports/Navigation';

export class BrowserNavigation implements Navigation {
  private listeners = new Set<() => void>();
  private pending: PendingEdit = null;
  private position: number;
  private current: string;
  private restoring = false;

  constructor(private browser: Window) {
    this.current = this.location();
    this.position = browser.history.state?.portfolioIndex ?? 0;
    this.stamp();
  }

  location = () => {
    const { pathname, search, hash } = this.browser.location;
    return pathname + search + hash;
  };

  private stamp() {
    const { history } = this.browser;
    history.replaceState(
      { ...history.state, portfolioIndex: this.position },
      '',
    );
  }

  private warn = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = true;
  };

  setPendingEdit = (state: PendingEdit) => {
    if (this.pending === state) return;
    this.pending = state;
    if (state) this.browser.addEventListener('beforeunload', this.warn);
    else this.browser.removeEventListener('beforeunload', this.warn);
  };

  private mayLeave(next: string) {
    // Detail selection and anchors keep the same editor mounted.
    if (
      !this.pending ||
      next.split(/[?#]/)[0] === this.current.split(/[?#]/)[0]
    )
      return true;
    return (
      this.pending !== 'saving' &&
      this.browser.confirm('Discard unpublished changes and leave this page?')
    );
  }

  private publish() {
    this.current = this.location();
    for (const listener of this.listeners) listener();
  }

  go = (path: string) => {
    if (!this.mayLeave(path)) return;
    const previousPath = this.browser.location.pathname;
    this.browser.history.pushState(
      { portfolioIndex: ++this.position },
      '',
      path,
    );
    // Push first so Back retains the previous entry's position. In-page
    // selection and fragment destinations manage their own focus and scroll.
    const { pathname, hash } = this.browser.location;
    if (pathname !== previousPath && !hash) {
      this.browser.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    this.publish();
  };

  // Only canonical URL corrections and mandatory session redirects use replace.
  replace = (path: string) => {
    this.browser.history.replaceState(
      { portfolioIndex: this.position },
      '',
      path,
    );
    this.publish();
  };

  private traverse = () => {
    const { history } = this.browser;
    const path = this.location();
    const next: number | undefined = history.state?.portfolioIndex;
    if (this.restoring) {
      // A hashchange can follow popstate before the return trip completes.
      if (next === this.position) this.restoring = false;
      return;
    }
    // Native fragment links create an entry without application state.
    if (next === undefined) {
      this.position++;
      this.stamp();
    } else if (next !== this.position && !this.mayLeave(path)) {
      // popstate arrives after traversal. Reverse it without replacing either
      // entry or exposing the rejected route to the editor.
      this.restoring = true;
      history.go(this.position - next);
      return;
    } else this.position = next;
    if (path !== this.current) this.publish();
  };

  listen = (callback: () => void) => {
    this.listeners.add(callback);
    this.browser.addEventListener('popstate', this.traverse);
    this.browser.addEventListener('hashchange', this.traverse);
    return () => {
      this.listeners.delete(callback);
      if (this.listeners.size === 0) {
        this.browser.removeEventListener('popstate', this.traverse);
        this.browser.removeEventListener('hashchange', this.traverse);
        this.setPendingEdit(null);
      }
    };
  };
}
