CMS uploads use Django's default storage independently of compiled assets. Local development, CI, and Review Apps use a disposable `.media/` directory; those files disappear when a Review App is replaced. Staging and production default to uploads disabled until a persistent bucket is configured. Enabling uploads there without a bucket fails configuration immediately.

Configure the deployment environment before enabling uploads:

- `MEDIA_UPLOADS_ENABLED=True`
- `MEDIA_STORAGE_BUCKET`: an environment-specific S3 or S3-compatible bucket
- `MEDIA_STORAGE_REGION`: defaults to `us-east-1`
- `MEDIA_STORAGE_ENDPOINT`: optional S3-compatible endpoint URL
- `MEDIA_PUBLIC_HOST`: optional public CDN hostname, without a scheme or path
- Standard AWS credentials or a workload role restricted to that environment's bucket and `portfolio/` prefix
- `MEDIA_UPLOAD_MAX_BYTES`: positive byte limit for both the submitted file and the processed image, default 10 MiB

The bucket or CDN must permit public image reads under `portfolio/`. The application does not create buckets, change access policy, or provision credentials. Uploaded names are generated UUIDs; objects are never overwritten. Storage returns browser URLs without expiring query credentials. Build assets, including packaged seed artwork, continue through WhiteNoise. Django serves `/media/` only in disposable environments and returns 404 there in staging/production.

Uploads are authenticated multipart requests. Submit a still JPEG, PNG, or WebP with no side longer than 6,000 pixels and no more than 16,000,000 pixels total. Resize an image that exceeds the dimension limits. If the processed file exceeds the byte limit, resize it or export it in a smaller format.

The server verifies the submitted format, applies EXIF rotations and reflections, and stores only a newly encoded image in the same format. It keeps the oriented pixel dimensions and transparency. Embedded color profiles are applied and converted to sRGB before encoding. Images without a profile are treated as sRGB. The public copy omits embedded EXIF, GPS, XMP, comments, and other source metadata. Credit and source URLs entered in the CMS remain attached to the asset.

An upload creates an unattached asset. Saving its owning page or card attaches it separately. Canceling an editor leaves the current image in place. Asset cleanup must account for reuse before deleting any file.

Before rollout, verify upload, attachment, and public retrieval against the staging bucket, then replace/restart the staging app and confirm retrieval still succeeds. This PR only adds configuration and code; it provisions no infrastructure and changes no live environment settings.

## Upload retries

An editor can retry an upload with the same idempotency key for one day. The server prunes expired receipts in a separate, bounded operation before opening the creation transaction. If writing the asset, recording the receipt or committing the transaction fails, the request attempts to delete all files it wrote. A process crash or a storage deletion failure still requires reconciliation. A successful upload can also remain unattached if a later page save fails.

## Responsive artwork

The Home hero, Bio portrait, Music artwork and the Voiceover, Press and Streaming entry editors add `responsive=true` to the authenticated upload. The server generates WebP copies from the sanitized image at widths of 480, 800, 1,200, 1,600 and 2,048 pixels. It skips sizes at or above the original width and stops before the copies together exceed 3 MiB. Each upload can create up to five extra objects. Public requests select an existing source through `srcset` and never trigger resizing.

Migration `0014_responsive_media` records each copy's storage name alongside its original. Include these names in any future asset cleanup. Existing uploads keep their original URLs and gain responsive copies when uploaded again through one of these editors. Bundled Home, Bio and Music artwork ships with precomputed WebP files beside the original JPEGs in `portfolio/static/portfolio/v1/`. Regenerate the copies with `portfolio.services.responsive_images.image_variants` when replacing an original and check that the widths in `BUNDLED_WIDTHS` match the files.

## CMS image previews

Choosing a file creates a local browser preview. Canceling the draft before publication sends no file to storage. **Publish changes** validates the draft, uploads the file, then saves the reference with the page or card. The uploaded file can be read at its public URL even if the second request fails. Retrying the page save in the same draft reuses the successful upload. Unreferenced assets still need cleanup after a grace period.
