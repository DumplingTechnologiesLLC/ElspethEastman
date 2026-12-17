/** A blocked or full tab store must not prevent the public site from starting.
 * Keep failed writes in this document only, including a failed sign-out.
 */
export class BrowserTabStorage {
  private overrides = new Map<string, string | null>();

  constructor(private browser: Window) {}

  getItem(key: string) {
    const override = this.overrides.get(key);
    if (override !== undefined) return override;
    try {
      return this.browser.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string) {
    try {
      this.browser.sessionStorage.setItem(key, value);
      this.overrides.delete(key);
    } catch {
      // Avoid reviving a previous credential or an older draft on reload.
      this.removeItem(key);
      this.overrides.set(key, value);
    }
  }

  removeItem(key: string) {
    try {
      this.browser.sessionStorage.removeItem(key);
      this.overrides.delete(key);
    } catch {
      this.overrides.set(key, null);
    }
  }
}
