import type { TokenStorage } from '../domain/ports/TokenStorage';
import { BrowserTabStorage } from './BrowserTabStorage';
export class BrowserTokenStorage implements TokenStorage {
  private storage: BrowserTabStorage;
  private generation = 0;
  private observed: string | null;
  constructor(
    private browser: Window,
    private key: string,
  ) {
    this.storage = new BrowserTabStorage(browser);
    this.observed = this.storage.getItem(key);
  }
  read = () => {
    const token = this.storage.getItem(this.key);
    if (token !== this.observed) {
      this.observed = token;
      this.generation++;
    }
    return token;
  };
  revision = () => {
    this.read();
    return this.generation;
  };
  write = (token: string | null) => {
    if (token) this.storage.setItem(this.key, token);
    else this.storage.removeItem(this.key);
    this.observed = token;
    this.generation++;
  };
  listen = (callback: () => void) => {
    this.browser.addEventListener('storage', callback);
    return () => this.browser.removeEventListener('storage', callback);
  };
}
