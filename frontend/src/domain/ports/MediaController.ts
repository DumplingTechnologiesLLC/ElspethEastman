import type { ContentRejection, ContentResult } from '../models/ContentResult';
import type {
  MediaAsset,
  MediaUploadInput,
  MediaState,
} from '../models/MediaAsset';
import type { Readable } from './Readable';

export interface MediaController extends Readable<MediaState> {
  validateFile: (file: File) => ContentRejection | null;
  // Called only for a validated file. Return null if the draft closed during hashing.
  upload: (
    input: MediaUploadInput,
    keyForDigest?: (digest: string) => string | null,
  ) => Promise<ContentResult<MediaAsset>>;
}
