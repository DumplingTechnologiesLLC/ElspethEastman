import { publishingPaused } from '../../domain/models/SessionState';
import type {
  ContentRepository,
  OwnedCollectionRepository,
} from '../../domain/ports/ContentRepository';
import type {
  PageCollectionController,
  PageController,
} from '../../domain/ports/PageController';
import type { Session } from '../../domain/ports/Session';
import type { SiteController } from '../../domain/ports/SiteController';
import type { UIAlerts } from '../../domain/ports/UIAlerts';
import type { ContentResult } from '../../domain/models/ContentResult';
import { rejectContent } from '../../domain/models/ContentResult';
import type {
  OrderedPageRecord,
  PageId,
  PageScope,
} from '../../domain/models/Page';
import type { Eyebrow, EyebrowInput } from '../../domain/models/Eyebrow';
import type { Trivia, TriviaInput } from '../../domain/models/Trivia';
import type {
  ContentEntry,
  ContentEntryInput,
} from '../../domain/models/ContentEntry';
import type {
  MusicRelease,
  MusicReleaseInput,
} from '../../domain/models/MusicRelease';
import type {
  StreamClip,
  StreamClipInput,
} from '../../domain/models/StreamClip';
import type {
  Appearance,
  AppearanceInput,
} from '../../domain/models/Appearance';
import type {
  BioChapter,
  BioChapterInput,
} from '../../domain/models/BioChapter';
import type {
  CurrentItem,
  CurrentItemInput,
} from '../../domain/models/CurrentItem';
import { PAGE_COLLECTIONS } from '../../domain/models/PageCollection';
import type {
  PageContent,
  PageContentState,
} from '../../domain/models/PageContent';
import { Store } from './Store';
import { reportContentFailure } from '../alerts/reportContentFailure';
import {
  appearancePolicy,
  chapterPolicy,
  clipPolicy,
  currentPolicy,
  entryPolicy,
  eyebrowPolicy,
  releasePolicy,
  triviaPolicy,
} from './pageContent/collections';
import type { CollectionPolicy } from './pageContent/collections';
import {
  withCopy,
  withoutCopy,
  withMetadata,
  withPageImage,
  upsertRecord,
  withoutRecord,
} from './pageContent/shared';
import {
  isFeaturedPage,
  withEntry,
  withoutEntry,
  withFeaturedItem,
  withPractice,
} from './pageContent/featured';
import { collectionIds, withCollectionOrder } from './pageContent/order';
import { PageKind } from '../../domain/models/Page';

interface MutationOptions<T> {
  readonly after?: (value: T) => void;
  readonly validation?: 'inline' | 'toast';
}
export class PageService
  extends Store<PageContentState>
  implements PageController
{
  private content: PageContent | null = null;
  private pending:
    { editor: boolean; reply: Promise<ContentResult<PageContent>> } | undefined;
  private version = 0;
  private refreshRequired = false;
  private editors = 0;
  private consumers = 0;
  readonly eyebrows: PageController['eyebrows'];
  readonly trivia: PageController['trivia'];
  readonly entries: PageController['entries'];
  readonly releases: PageController['releases'];
  readonly clips: PageController['clips'];
  readonly appearances: PageController['appearances'];
  readonly chapters: PageController['chapters'];
  readonly currentItems: PageController['currentItems'];

  constructor(
    readonly pageId: PageId,
    private repository: ContentRepository,
    private alerts: UIAlerts,
    private site: Pick<SiteController, 'updatePage' | 'getSnapshot' | 'select'>,
    private session: Pick<Session, 'getSnapshot' | 'expire' | 'revision'>,
  ) {
    super({
      pageId,
      content: null,
      status: 'idle',
      error: null,
      mutating: false,
    });
    this.eyebrows = this.collection<Eyebrow, EyebrowInput>(
      repository.eyebrows,
      eyebrowPolicy,
      (input) => ({ ...input, pageId }),
    );
    this.trivia = this.collection<Trivia, TriviaInput>(
      repository.trivia,
      triviaPolicy,
      (input) => ({ ...input, pageId }),
    );
    this.entries = this.collection<ContentEntry, ContentEntryInput>(
      repository.entries,
      entryPolicy,
      (input) => ({ ...input, pageId }),
      withEntry,
      withoutEntry,
      (id) => {
        const route = this.site.getSnapshot().route;
        if (
          route.type === 'page' &&
          route.page.id === this.pageId &&
          route.selectedId === id
        )
          this.site.select(null);
      },
    );
    this.releases = this.collection<MusicRelease, MusicReleaseInput>(
      repository.releases,
      releasePolicy,
      (input) => ({ ...input, pageId }),
    );
    this.clips = this.collection<StreamClip, StreamClipInput>(
      repository.clips,
      clipPolicy,
      (input) => ({ ...input, pageId }),
    );
    this.appearances = this.collection<Appearance, AppearanceInput>(
      repository.appearances,
      appearancePolicy,
      (input) => ({ ...input, pageId }),
    );
    this.chapters = this.collection<BioChapter, BioChapterInput>(
      repository.chapters,
      chapterPolicy,
      (input) => ({ ...input, pageId }),
    );
    this.currentItems = this.collection<CurrentItem, CurrentItemInput>(
      repository.currentItems,
      currentPolicy,
      (input) => ({ ...input, pageId }),
    );
  }
  start = (editor = false) => {
    const enteringEditor = editor && this.editors === 0;
    this.consumers++;
    if (editor) this.editors++;
    // Reuse public reads, but open editors on fresh data. An in-flight save
    // owns reconciliation until it publishes the canonical response.
    if (enteringEditor && !this.getSnapshot().mutating) this.content = null;
    if (this.consumers === 1 || enteringEditor) void this.load();
    return () => {
      if (editor) this.editors--;
      this.consumers--;
      if (this.consumers === 0) this.version++;
    };
  };
  load = async () => {
    const version = ++this.version;
    if (this.content !== null) {
      this.patch({ content: this.content, status: 'ready', error: null });
      return;
    }
    this.patch({ content: null, status: 'loading', error: null });
    // Strict remounts can share a read. A public read started before editing
    // cannot establish the baseline for a new draft.
    const editor = this.editors > 0;
    if (!this.pending || (editor && !this.pending.editor))
      this.pending = { editor, reply: this.readPage() };
    const pending = this.pending;
    const result = await pending.reply;
    if (this.pending === pending) this.pending = undefined;
    if (version !== this.version) return;
    if (!result.ok) {
      this.patch({ status: 'error', error: result.error });
      this.alerts.show({
        title: 'Could not load the page',
        content: result.error.detail,
        flavor: 'error',
      });
      return;
    }
    this.acceptFreshPage(result.value);
  };

  // A page read also carries the canonical registry entry. Only accepted
  // responses advance both caches, never a stale completion or a cache hit.
  private acceptFreshPage(content: PageContent) {
    this.content = content;
    this.refreshRequired = false;
    this.site.updatePage(content.page);
    this.patch({ content, status: 'ready', error: null });
  }

  private async readPage(): Promise<ContentResult<PageContent>> {
    const unavailable = rejectContent(
      'Could not load this page. Please try again.',
    );
    const result = await this.repository
      .page(this.pageId)
      .catch(() => unavailable);
    return result.ok && result.value.page.id !== this.pageId
      ? unavailable
      : result;
  }

  // A lost response can follow a committed write. Keep the editor mounted and
  // its draft intact while checking the server. Never replay a write here.
  private async refreshUnconfirmedWrite() {
    this.refreshRequired = true;
    const current = await this.readPage();
    if (!current.ok)
      return rejectContent(
        'Could not confirm the save. Check your connection and try again to refresh the page before saving.',
      );
    this.acceptFreshPage(current.value);
    return rejectContent(
      'Could not confirm the save. The page was refreshed. Check the saved content before trying again.',
    );
  }

  private async mutate<T>(
    request: (content: PageContent) => Promise<ContentResult<T>>,
    reconcile: (content: PageContent, value: T) => PageContent | null,
    allow: (content: PageContent) => boolean = () => true,
    options: MutationOptions<T> = {},
  ): Promise<ContentResult<T>> {
    if (publishingPaused(this.session.getSnapshot()))
      return rejectContent('Verify your editor session before publishing.');
    const content = this.content;
    if (content === null)
      return rejectContent('Wait for the page to finish loading.');
    if (this.getSnapshot().mutating)
      return rejectContent('An update is already in progress.');
    if (!allow(content))
      return rejectContent(
        'This item is not available on this page. Refresh the page and try again.',
      );
    const returnTo = this.session.getSnapshot().path;
    this.patch({ mutating: true });
    const revision = this.session.revision();
    let result: ContentResult<T>;
    try {
      if (this.refreshRequired) result = await this.refreshUnconfirmedWrite();
      else {
        result = await request(content).catch(() =>
          rejectContent('Could not confirm the save.'),
        );
        if (!result.ok) {
          const { status } = result.error;
          if (status === 409 || status === 412 || status === 428) {
            // The old slug may now belong to another page. Resolve the original
            // ID before showing recovery instructions. Leave the open editor
            // plan and its reviewed revision intact, even after a fresh read.
            const current = await this.readPage();
            if (current.ok) this.acceptFreshPage(current.value);
            else
              result = {
                ok: false,
                error: {
                  status,
                  detail:
                    'Your changes were not saved. The latest page could not be loaded. Copy your edits, then reopen the page from /cms.',
                  fields: {},
                },
              };
          } else if (
            status === null ||
            status >= 500 ||
            (status >= 200 && status < 300)
          )
            result = await this.refreshUnconfirmedWrite();
        }
      }
      if (result.ok) {
        const next = reconcile(content, result.value);
        if (next === content)
          result = rejectContent(
            'Could not apply the update. Refresh this page and try again.',
          );
        else {
          this.content = next;
          // A successful write can invalidate the cached order or selection.
          // Keep the save successful even if the new read needs a retry.
          if (next === null) await this.load();
          else this.patch({ content: next, error: null });
          options.after?.(result.value);
        }
      }
    } catch {
      result = rejectContent('Could not save changes. Please try again.');
    } finally {
      this.patch({ mutating: false });
    }
    if (!result.ok)
      reportContentFailure(
        result.error,
        this.alerts,
        this.session,
        returnTo,
        revision,
        options.validation === 'toast',
      );
    return result;
  }

  private collection<T extends OrderedPageRecord, Input extends PageScope>(
    source: OwnedCollectionRepository<T, Input>,
    policy: CollectionPolicy<T>,
    own: (input: Omit<Input, 'pageId'>) => Input,
    upsert: (content: PageContent, value: T) => PageContent | null = (
      content,
      value,
    ) => {
      if (value.pageId !== this.pageId) return content;
      const rows = upsertRecord(policy.rows(content)!, value);
      return rows === null ? null : policy.replace(content, rows);
    },
    remove: (content: PageContent, id: string) => PageContent | null = (
      content,
      id,
    ) => policy.replace(content, withoutRecord(policy.rows(content)!, id)),
    afterRemove?: (id: string) => void,
  ): PageCollectionController<T, Input> {
    const allowed = (content: PageContent) =>
      policy.rows(content) !== null &&
      PAGE_COLLECTIONS[content.kind].includes(policy.kind);
    const member = (content: PageContent, id: string) => {
      const rows = policy.rows(content);
      return (
        rows !== null &&
        PAGE_COLLECTIONS[content.kind].includes(policy.kind) &&
        rows.some((row) => row.id === id)
      );
    };
    return {
      create: (input) =>
        this.mutate(() => source.create(own(input)), upsert, allowed),
      update: (id, input) =>
        this.mutate(
          () => source.update(id, input),
          (content, value) =>
            value.id === id ? upsert(content, value) : content,
          (content) => member(content, id),
        ),
      remove: (original) =>
        this.mutate(
          () => source.remove(original),
          (content) => remove(content, original.id),
          (content) => member(content, original.id),
          { after: () => afterRemove?.(original.id) },
        ),
    };
  }

  metadata: PageController['metadata'] = (input) =>
    this.mutate(
      () => this.repository.metadata(this.pageId, input),
      withMetadata,
      undefined,
      { after: (page) => this.site.updatePage(page) },
    );
  readonly copy: PageController['copy'] = {
    create: (input) =>
      this.mutate(
        () => this.repository.copy.create({ ...input, pageId: this.pageId }),
        (content, value) =>
          value.key === input.key ? withCopy(content, value) : content,
      ),
    update: (input) =>
      this.mutate(
        () => this.repository.copy.update({ ...input, pageId: this.pageId }),
        (content, value) =>
          value.key === input.key ? withCopy(content, value) : content,
        (content) => content.copy.some((row) => row.key === input.key),
      ),
    remove: (key, expectedRevision) =>
      this.mutate(
        () =>
          this.repository.copy.remove(
            { pageId: this.pageId, key },
            expectedRevision,
          ),
        (content) => withoutCopy(content, key),
        (content) => content.copy.some((row) => row.key === key),
      ),
  };
  image: PageController['image'] = (input) =>
    this.mutate(
      () => this.repository.image({ ...input, pageId: this.pageId }),
      (content, value) =>
        value.key === input.key ? withPageImage(content, value) : content,
      (content) => content.images.some((image) => image.key === input.key),
    );

  practice: PageController['practice'] = (input) =>
    this.mutate(
      () => this.repository.practice({ ...input, pageId: this.pageId }),
      withPractice,
      (content) => content.kind === PageKind.Music,
    );
  feature: PageController['feature'] = (itemId) => {
    const current = this.content;
    const input = {
      pageId: this.pageId,
      itemId,
      targetRevision: current
        ? (entryPolicy.rows(current)?.find((entry) => entry.id === itemId)
            ?.revision ?? null)
        : null,
      expectedItemId:
        current && isFeaturedPage(current) ? current.feature.itemId : null,
    };
    return this.mutate(
      () => this.repository.feature(input),
      withFeaturedItem,
      (content) =>
        (itemId === null || input.targetRevision !== null) &&
        withFeaturedItem(content, input) !== content,
      { validation: 'toast' },
    );
  };
  reorder: PageController['reorder'] = (input) => {
    const scoped = { ...input, pageId: this.pageId };
    return this.mutate(
      (content) =>
        this.repository.reorder({
          ...scoped,
          // The membership check below validates the collection and its section.
          expectedIds: collectionIds(content, scoped)!,
        }),
      (content, value) =>
        value.collection === input.collection && value.section === input.section
          ? withCollectionOrder(content, value)
          : content,
      (content) => withCollectionOrder(content, scoped) !== content,
      { validation: 'toast' },
    );
  };
  move: PageController['move'] = (input) => {
    const content = this.content;
    const ids = content === null ? null : collectionIds(content, input);
    if (
      ids === null ||
      !ids.includes(input.itemId) ||
      input.itemId === input.beforeId ||
      (input.beforeId !== null && !ids.includes(input.beforeId))
    )
      return Promise.resolve(
        rejectContent(
          'This position is not available. Refresh the page and try again.',
        ),
      );
    const orderedIds = ids.filter((id) => id !== input.itemId);
    const index =
      input.beforeId === null
        ? orderedIds.length
        : orderedIds.indexOf(input.beforeId);
    if (ids[index] === input.itemId)
      return Promise.resolve({
        ok: true,
        value: {
          pageId: this.pageId,
          collection: input.collection,
          section: input.section,
          orderedIds: ids,
        },
      });
    orderedIds.splice(index, 0, input.itemId);
    return this.reorder({
      collection: input.collection,
      section: input.section,
      orderedIds,
    });
  };
}
