import type { ContentRepository } from '../../domain/ports/ContentRepository';
import type { Session } from '../../domain/ports/Session';
import type { SiteController } from '../../domain/ports/SiteController';
import type { UIAlerts } from '../../domain/ports/UIAlerts';
import type { ContentResult } from '../../domain/models/ContentResult';
import type { Page } from '../../domain/models/Page';
import type { SiteState } from '../../domain/models/Site';
import {
  renamedPagePath,
  resolvePageRoute,
  withSelection,
} from '../routing/pageRoutes';
import { Store } from './Store';

export class SiteService extends Store<SiteState> implements SiteController {
  private pages: readonly Page[] | undefined;
  private pending: Promise<ContentResult<readonly Page[]>> | undefined;
  private version = 0;

  constructor(
    private repository: Pick<ContentRepository, 'site'>,
    private session: Pick<
      Session,
      'getSnapshot' | 'subscribe' | 'navigate' | 'replace'
    >,
    private alerts: UIAlerts,
    readonly year: number,
  ) {
    const { path, authenticated } = session.getSnapshot();
    super({
      pages: [],
      path,
      authenticated,
      route: resolvePageRoute(path, []),
      status: 'idle',
      error: null,
    });
  }

  start = () => {
    const stop = this.session.subscribe(() => {
      const { path, authenticated } = this.session.getSnapshot();
      const state = this.getSnapshot();
      if (path !== state.path || authenticated !== state.authenticated)
        void this.load();
    });
    void this.load();
    return () => {
      this.version++;
      stop();
    };
  };

  load = async () => {
    const version = ++this.version;
    const { path, authenticated } = this.session.getSnapshot();
    if (this.pages !== undefined) {
      this.showPages(this.pages, path, authenticated);
      return;
    }
    const state = this.getSnapshot();
    this.patch({
      path,
      authenticated,
      pages: [],
      // A refresh keeps the active page identity until the visitor navigates.
      route: path === state.path ? state.route : resolvePageRoute(path, []),
      status: 'loading',
      error: null,
    });
    this.pending ??= this.repository
      .site()
      .catch((): ContentResult<readonly Page[]> => ({
        ok: false,
        error: {
          status: null,
          detail: 'Could not load the site. Please try again.',
          fields: {},
        },
      }));
    const result = await this.pending;
    this.pending = undefined;
    if (result.ok) this.pages = result.value;
    if (version !== this.version) return;
    if (!result.ok) {
      this.patch({ status: 'error', error: result.error });
      this.alerts.show({
        title: 'Could not load the site',
        content: result.error.detail,
        flavor: 'error',
      });
      return;
    }
    this.showPages(result.value, path, authenticated);
  };

  private showPages(
    pages: readonly Page[],
    path: string,
    authenticated: boolean,
  ) {
    const state = this.getSnapshot();
    const { route } = state;
    let next = path;
    if (route.type === 'page' && path === state.path) {
      const current = pages.find((candidate) => candidate.id === route.page.id);
      if (current && current.slug !== route.page.slug)
        next = renamedPagePath(path, current, route.editor);
    }
    this.patch({
      pages,
      authenticated,
      path: next,
      route: resolvePageRoute(next, pages),
      status: 'ready',
      error: null,
    });
    if (next !== path) this.session.replace(next);
  }

  navigate = (path: string) => this.session.navigate(path);

  select = (id: string | null) => {
    const { route, path } = this.getSnapshot();
    if (route.type !== 'page') return;
    const next = withSelection(path, route.page.kind, id);
    if (next !== path) this.session.navigate(next);
  };

  updatePage = (page: Page) => {
    const state = this.getSnapshot();
    const existing = state.pages.find((candidate) => candidate.id === page.id);
    if (existing === undefined || existing.kind !== page.kind) return;
    // Another tab may have moved the previous owner of this slug.
    if (
      state.pages.some(
        (candidate) => candidate.id !== page.id && candidate.slug === page.slug,
      )
    ) {
      this.pages = undefined;
      void this.load();
      return;
    }
    this.pages = state.pages.map((candidate) =>
      candidate.id === page.id ? page : candidate,
    );
    this.showPages(this.pages, state.path, state.authenticated);
  };
}
