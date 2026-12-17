import { getRequestAlert } from '../alerts/getRequestAlert';
import type { Clock } from '../../domain/ports/Clock';
import type { Http } from '../../domain/ports/Http';
import type { Navigation } from '../../domain/ports/Navigation';
import type { UIAlerts } from '../../domain/ports/UIAlerts';
import type { Session, SessionLifecycle } from '../../domain/ports/Session';
import type { SessionState } from '../../domain/models/SessionState';
import type { TokenStorage } from '../../domain/ports/TokenStorage';
import { Store } from './Store';
import { cmsReturnTo, loginReturnTo } from '../routing/cmsReturnTo';
import { isCmsPathname } from '../routing/pageRoutes';

const emptyCredentials = () => ({ username: '', password: '', errors: {} });

export class SessionService extends Store<SessionState> implements Session {
  private validation = 0;
  private loginAttempt = 0;
  constructor(
    private http: Http,
    private tokens: TokenStorage,
    private navigation: Navigation,
    private notifications: UIAlerts,
    _clock: Clock,
    private readonly lifecycle?: SessionLifecycle,
  ) {
    super({
      path: navigation.location(),
      authenticated: Boolean(tokens.read()),
      ...emptyCredentials(),
      submitting: false,
    });
  }
  getPage = () => {
    const { path, authenticated } = this.getSnapshot();
    return path.startsWith('/cms')
      ? authenticated
        ? 'cms'
        : 'login'
      : path.startsWith('/login')
        ? 'login'
        : path.startsWith('/projects')
          ? 'projects'
          : 'home';
  };
  start = () => {
    const stopNavigation = this.navigation.listen(() => {
      const path = this.navigation.location();
      const previous = this.getSnapshot().path;
      // A form belongs to one login destination. Going Back starts a new
      // attempt even if the old HTTP response is still on its way.
      if (path.split('#')[0] !== previous.split('#')[0]) {
        this.loginAttempt++;
        this.patch({ path, ...emptyCredentials(), submitting: false });
      } else this.patch({ path });
      if (path.split(/[?#]/)[0] !== previous.split(/[?#]/)[0])
        void this.validate();
    });
    const stopStorage = this.tokens.listen(() => {
      void this.validate();
    });
    void this.validate();
    return () => {
      this.validation++;
      this.loginAttempt++;
      this.patch({ ...emptyCredentials(), submitting: false });
      stopNavigation();
      stopStorage();
    };
  };
  retryValidation = async () => {
    if (this.getSnapshot().verification === 'unavailable')
      await this.validate();
  };
  private async validate() {
    const validation = ++this.validation;
    const revision = this.revision();
    let valid = false;
    if (this.tokens.read()) {
      this.patch({ verification: 'checking' });
      const reply = await this.http.request<{
        isAuthenticated: boolean;
        editorId?: string;
      }>('/api/v2/session/', 'POST', undefined, true);
      if (validation !== this.validation || revision !== this.revision())
        return;
      // Only an explicit rejection expires a session. A partial response
      // cannot establish who owns the draft, and a 403 may be a CSRF error.
      const identity = reply.data;
      if (
        reply.status === 200 &&
        identity?.isAuthenticated === true &&
        typeof identity.editorId === 'string' &&
        identity.editorId.length > 0
      ) {
        valid = true;
        this.lifecycle?.verified(identity.editorId);
      } else if (
        reply.status !== 401 &&
        (reply.status !== 200 || identity?.isAuthenticated !== false)
      ) {
        this.patch({ verification: 'unavailable' });
        return;
      }
    }
    this.patch({ verification: valid ? 'verified' : undefined });
    const wasAuthenticated = this.getSnapshot().authenticated;
    if (wasAuthenticated && !valid) {
      this.expire(this.getSnapshot().path);
      return;
    }
    this.patch({ authenticated: valid });
    const { path } = this.getSnapshot();
    if (!valid && isCmsPathname(path.split(/[?#]/, 1)[0]!))
      this.replace(`/login?returnTo=${encodeURIComponent(cmsReturnTo(path))}`);
  }

  navigate = (path: string) => this.navigation.go(path);
  replace = (path: string) => this.navigation.replace(path);
  revision = () => this.tokens.revision();
  expire = (returnTo: string, revision = this.revision()) => {
    if (revision !== this.revision()) return;
    const state = this.getSnapshot();
    const editor = isCmsPathname(state.path.split(/[?#]/, 1)[0]!);
    if (!state.authenticated && !editor) return;
    this.validation++;
    this.tokens.write(null);
    this.lifecycle?.expired();
    this.patch({
      ...emptyCredentials(),
      authenticated: false,
      verification: undefined,
    });
    // Validation can finish on a public page, including after navigation
    // away from an in-flight CMS request. Only protected pages need login.
    if (!editor) return;
    this.notifications.show({
      title: 'Session has expired',
      content: 'Please re-log in.',
      flavor: 'error',
    });
    this.replace(
      `/login?returnTo=${encodeURIComponent(cmsReturnTo(returnTo))}`,
    );
  };
  change = (key: 'username' | 'password', value: string) =>
    this.patch({
      [key]: value,
      errors: { ...this.getSnapshot().errors, [key]: '' },
    });
  login = async () => {
    if (this.getSnapshot().submitting) return;
    const { username, password } = this.getSnapshot();
    if (!username || !password) {
      const key = !username ? 'username' : 'password';
      this.patch({
        errors: {
          ...this.getSnapshot().errors,
          [key]: !username ? 'Username is required' : 'Password is required',
          form: '',
        },
      });
      this.notifications.show({
        title: 'Bad login',
        content: 'Please review your login information',
        flavor: 'error',
      });
      return;
    }
    const revision = this.revision();
    const attempt = ++this.loginAttempt;
    this.patch({ submitting: true });
    const reply = await this.http.request<{ token?: string; detail?: string }>(
      '/api/v2/session/login/',
      'POST',
      { username, password },
    );
    if (attempt !== this.loginAttempt) return;
    if (revision !== this.revision()) {
      this.patch({ submitting: false });
      return;
    }
    if (reply.status === 200 && reply.data?.token) {
      const destination = loginReturnTo(this.getSnapshot().path);
      this.tokens.write(reply.data.token);
      this.patch({
        ...emptyCredentials(),
        authenticated: true,
        submitting: false,
      });
      this.navigate(destination);
      this.notifications.show({
        title: 'Good login',
        content: 'Now logging you in',
        flavor: 'success',
      });
      return;
    }
    this.patch({ submitting: false, errors: {} });
    if (reply.status === 429 || reply.status === 503) {
      this.notifications.show({
        title: 'Sign-in unavailable',
        content:
          reply.data?.detail ??
          'Please wait a few minutes before trying to sign in again.',
        flavor: 'error',
      });
      return;
    }
    const alert = getRequestAlert(reply.status);
    if (alert) {
      this.notifications.show(alert);
      return;
    }
    if (reply.status === 400) {
      this.notifications.show({
        title: 'Bad login',
        content: 'Please review your login information',
        flavor: 'error',
      });
      this.patch({
        errors: {
          ...this.getSnapshot().errors,
          form: reply.data?.detail ?? '',
        },
      });
    }
  };
  logout = async () => {
    const revision = this.revision();
    const reply = await this.http.request(
      '/api/v2/session/logout/',
      'POST',
      undefined,
      true,
      'status',
    );
    if (revision !== this.revision()) return;
    if (reply.status === null) this.notifications.show(getRequestAlert(null)!);
    // Preserve the legacy browser logout when the request fails in transport.
    if (reply.status === 200 || reply.status === null) {
      this.notifications.show({
        title: 'Goodbye!',
        content: 'Successfully logged off',
        flavor: 'success',
      });
      this.tokens.write(null);
      this.lifecycle?.signedOut();
      this.patch({
        ...emptyCredentials(),
        authenticated: false,
        verification: undefined,
      });
      this.navigate('/login');
    } else
      this.notifications.show({
        title: 'Error',
        content: "We couldn't log you off properly. Please try again later",
        flavor: 'error',
      });
  };
}
