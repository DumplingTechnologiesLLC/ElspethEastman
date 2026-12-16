import type { DraftStorage } from '../domain/ports/DraftRecovery';
import type { IdentifierSource } from '../domain/ports/IdentifierSource';
import type { Clock } from '../domain/ports/Clock';
import type { Http } from '../domain/ports/Http';
import type { Navigation } from '../domain/ports/Navigation';
import type { TokenStorage } from '../domain/ports/TokenStorage';
export interface ServiceDependencies {
  draftStorage?: DraftStorage;
  digestFile: (file: File) => Promise<string>;
  maxUploadBytes?: number | undefined;
  http: Http;
  identifiers: IdentifierSource;
  tokens: TokenStorage;
  navigation: Navigation;
  clock: Clock;
  confirm: () => boolean;
}
