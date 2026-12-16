import type { ContentResult } from '../models/ContentResult';
import type {
  MediaAsset,
  MediaUploadInput,
  MediaState,
} from '../models/MediaAsset';
import type { Readable } from './Readable';

export interface MediaController extends Readable<MediaState> {
  // Called only for a validated file. Return null if the draft closed during hashing.
  upload: (
    input: MediaUploadInput,
    keyForDigest?: (digest: string) => string | null,
  ) => Promise<ContentResult<MediaAsset>>;
}
