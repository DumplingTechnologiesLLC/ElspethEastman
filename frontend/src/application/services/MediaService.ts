import { publishingPaused } from '../../domain/models/SessionState';
import { rejectContent } from '../../domain/models/ContentResult';
import { isSupportedImageMime } from '../../domain/models/MediaAsset';
import type { ContentRepository } from '../../domain/ports/ContentRepository';
import type { MediaController } from '../../domain/ports/MediaController';
import type { MediaState } from '../../domain/models/MediaAsset';
import type { Session } from '../../domain/ports/Session';
import type { UIAlerts } from '../../domain/ports/UIAlerts';
import { reportContentFailure } from '../alerts/reportContentFailure';
import { Store } from './Store';

// Uploads create reusable assets. Associating an asset with content is a later save.
export class MediaService extends Store<MediaState> implements MediaController {
  constructor(
    private repository: Pick<ContentRepository, 'upload'>,
    private alerts: UIAlerts,
    private session: Pick<Session, 'getSnapshot' | 'expire' | 'revision'>,
    private digestFile: (file: File) => Promise<string>,
    private maxUploadBytes = 10 * 1024 * 1024,
  ) {
    super({ uploading: false });
  }
  validateFile: MediaController['validateFile'] = (file) => {
    if (file.size > this.maxUploadBytes)
      return rejectContent(
        'Choose an image no larger than ' +
          this.maxUploadBytes.toLocaleString() +
          ' bytes.',
      );
    if (!isSupportedImageMime(file.type) || file.size === 0)
      return rejectContent('Choose a nonempty JPEG, PNG, or WebP image.');
    return null;
  };
  upload: MediaController['upload'] = async (input, keyForDigest) => {
    if (this.getSnapshot().uploading)
      return rejectContent('An image upload is already in progress.');
    const invalid = this.validateFile(input.file);
    if (invalid !== null) {
      reportContentFailure(
        invalid.error,
        this.alerts,
        this.session,
        this.session.getSnapshot().path,
        this.session.revision(),
      );
      return invalid;
    }
    const returnTo = this.session.getSnapshot().path;
    this.patch({ uploading: true });
    const revision = this.session.revision();
    try {
      if (keyForDigest) {
        const digest = await this.digestFile(input.file);
        if (revision !== this.session.revision())
          return rejectContent('Your session changed. Please try again.');
        const idempotencyKey = keyForDigest(digest);
        if (idempotencyKey === null) return rejectContent('Upload cancelled.');
        input = { ...input, idempotencyKey };
      }
      if (publishingPaused(this.session.getSnapshot()))
        return rejectContent('Verify your editor session before publishing.');
      const result = await this.repository.upload(input);
      if (!result.ok)
        reportContentFailure(
          result.error,
          this.alerts,
          this.session,
          returnTo,
          revision,
          true,
        );
      return result;
    } catch {
      const result = rejectContent(
        'Could not upload this image. Please try again.',
      );
      reportContentFailure(
        result.error,
        this.alerts,
        this.session,
        returnTo,
        revision,
      );
      return result;
    } finally {
      this.patch({ uploading: false });
    }
  };
}
