# Initial content and client entry

The versioned `0006_seed_renderer_defaults` migration initializes the fixed renderer records before a page can load. It uses historical models and frozen defaults, performs no network or upload-storage writes, and preserves existing keyed copy, image uses, singleton practice, and collection contents. Normal restarts and later deployments do not run the migration again. Its reverse operation retains authored data.

Home's `hero` and Bio's `portrait` image slots, Music's practice singleton, introductory copy, section headings, and identity strips are initialized from the supplied design. Each text section gets defaults only when empty. A single CMS block with a custom key preserves the whole section. For Voiceover, Music and Streaming, the migration compares each legacy `Skills` paragraph with the corresponding 2021 default. It preserves independently edited paragraphs and uses the redesign text for blank or unchanged fields.

For databases that ran the original seed, `0014_reconcile_seed_copy` updates exact legacy paragraphs in their original slots. It removes a set of duplicate defaults only when every key, treatment, value and position still matches the seed and an older CMS block exists in the same section. Review partially edited duplicates in the CMS. The migration leaves those sections in place.

Initial roles reuse the current site's Tristana and Cadence material and existing YouTube destinations. Three releases reuse the existing album destinations, verified on the client's official Bandcamp pages:

- [Elspeth! The Musical](https://elspetheastman.bandcamp.com/album/elspeth-the-musical), 2012.
- [Return of the Elspeth!](https://elspetheastman.bandcamp.com/album/return-of-the-elspeth), 2013.
- [i saw her across the world](https://elspetheastman.bandcamp.com/album/i-saw-her-across-the-world-official-soundtrack), 2014.

The release artwork is each album's actual cover, retrieved from that page's Open Graph image metadata. The decorative rib artwork stays in Figma stories. Seeded images ship under `portfolio/static/portfolio/v1/` and resolve through the existing `seed/` media convention, so release dynos do not need to write shared storage. Files retain their original bytes; filename extensions and stored MIME types match the decoded JPEG data. Tests check every file and dimension.

Music's initial watch action uses the existing official YouTube channel with the label “Watch on YouTube.” It does not claim a particular practice video. New reel, Twitch, interview, stream, and clip destinations remain unset. No publication timestamp or current-study/duration/follower fact is invented to satisfy a sample card. The client can add new roles, releases, streams, clips, coverage, appearances, biography chapters, current activities, and facts through their respective CMS editors.

Legacy `Project`, `Experience`, `Skills`, affiliations, and footer records remain in their original tables. Ambiguous credits and videos are preserved for client reconciliation. The redesign does not treat every historical video as a new role, or every credit as a release. Existing collection members suppress initial collection bootstrap, preserving any content already entered during review.

Storybook and browser fixtures contain the complete Figma examples for reviewing every layout. Their `example.invalid` destinations are test data and do not enter the seed migration. Persistent staging/production uploads retain the separate configuration gate described in [media storage](media-storage.md); Review Apps and browser tests use isolated disposable storage.

## Switching to the redesigned CMS

Before deployment, ask editors to copy any unsaved changes and close old CMS tabs. After deployment, open `/cms` and review the current page before reapplying those changes. An old tab may give no feedback when the server rejects a save.

The legacy content APIs keep historical records readable for reconciliation. Authenticated writes return HTTP 405 on archived resources or HTTP 410 on retired write-only URLs. The redesign publishes through `/api/v2/`. Login, logout and contact submissions continue to work on both API versions.

## Concurrent CMS edits

A draft keeps the snapshot the editor reviewed. The API reloads the affected records under the page or page registry lock and checks that snapshot before writing. When a write conflicts, the editor reloads the page by its immutable ID to pick up a rename before suggesting a refresh. The open draft keeps its original preconditions. Copy any changes you want to keep, refresh the page, and review the current version before publishing again. If the current page cannot be loaded, reopen it from `/cms` after copying your edits.

Record edits and reordering are independent. When a successful save returns a different position, the client rereads the collection from the page because the response describes only the edited record. A failed read can be retried without resubmitting the save.

| Operation                                    | State the request must include                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change page settings                         | Send the original value alongside each changed field. Use `expected_title`, `expected_slug`, or `expected_primary_action`. The action label and URL form one value. |
| Edit a record, image slot, or Music practice | Send the original `revision`. Ordering and featured status change independently.                                                                                    |
| Delete a record                              | Send its quoted revision in `If-Match`. For a content entry, also send `expected_featured=true` or `expected_featured=false` in the query string.                   |
| Reorder a collection                         | Send the original ordered IDs in `expected_ids`.                                                                                                                    |
| Change the featured entry                    | Send `expected_item_id`, including an explicit `null` for an empty selection. Include `target_revision` when selecting an entry.                                    |

For a new write operation, define what it can replace and capture that state when the editor opens. Use `RevisionedUpdateSerializer` for record edits and the shared checks in `portfolio/services/preconditions.py` under the lock. Add the operation to [the API contract tests](../portfolio/tests/test_write_preconditions.py). A retry of a creation or upload reuses its idempotency key to prevent duplicates.
