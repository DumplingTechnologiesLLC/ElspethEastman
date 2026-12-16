import { toProject } from '../frontend/src/application/mappers/toProject';
import { vi } from 'vitest';
import type { ServiceContainer } from '../frontend/src/composition/ServiceContainer';
import type { SessionState } from '../frontend/src/domain/models/SessionState';
import type { SiteState } from '../frontend/src/domain/models/Site';
import type { PageContentState } from '../frontend/src/domain/models/PageContent';
import type { ContentEditorState } from '../frontend/src/domain/models/ContentEditor';

import {
  contactView,
  skillsView,
  projectsView,
  experienceView,
  footerView,
  loginView,
  notificationsView,
} from '../frontend/src/stories/viewModels';
export function observable<T>(initial: T) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  const stop = vi.fn();
  return {
    getSnapshot: () => snapshot,
    subscribe: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        stop();
      };
    }),
    stop,
    publish: (value: T) => {
      snapshot = value;
      for (const listener of listeners) listener();
    },
  };
}
const collection = () => ({
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
});

export function mockServices() {
  const { editor: _skillsEditor, ...skillsState } = skillsView;
  const { mode: _projectsMode, ...projectsState } = projectsView;
  const { editor: _experienceEditor, ...experienceState } = experienceView;
  const { editor: _footerEditor, ...footerState } = footerView;
  const skills = {
    ...skillsView,
    ...observable(skillsState),
    load: vi.fn().mockResolvedValue(undefined),
  };
  const projects = {
    ...projectsView,
    ...observable({
      ...projectsState,
      projects: projectsState.projects.map(toProject),
      draft: toProject(projectsState.draft),
    }),
    load: vi.fn().mockResolvedValue(undefined),
    page: vi.fn().mockResolvedValue(undefined),
  };
  const experience = {
    ...experienceView,
    ...observable(experienceState),
    load: vi.fn().mockResolvedValue(undefined),
  };
  const footer = {
    ...footerView,
    ...observable(footerState),
    load: vi.fn().mockResolvedValue(undefined),
  };
  const contact = { ...contactView, ...observable(contactView) };
  const notifications = {
    ...observable(notificationsView.toasts),
    show: vi.fn(),
    dismiss: vi.fn(),
    dispose: vi.fn(),
  };
  const stopSession = vi.fn();
  const session = {
    ...loginView,
    ...observable<SessionState>(loginView),
    getPage: vi.fn<
      () => import('../frontend/src/domain/models/ApplicationPage').ApplicationPage
    >(() => 'home'),
    start: vi.fn(() => stopSession),
    logout: vi.fn().mockResolvedValue(undefined),
    navigate: vi.fn(),
    replace: vi.fn(),
    retryValidation: vi.fn().mockResolvedValue(undefined),
    expire: vi.fn(),
    revision: vi.fn(() => 0),
  };
  const site = {
    year: 2026,
    ...observable<SiteState>({
      pages: [],
      path: '/',
      authenticated: false,
      route: { type: 'missing', editor: false },
      status: 'idle',
      error: null,
    }),
    load: vi.fn().mockResolvedValue(undefined),
    start: vi.fn(() => vi.fn()),
    navigate: vi.fn(),
    select: vi.fn(),
    updatePage: vi.fn(),
  };
  const page = {
    ...observable<PageContentState>({
      pageId: '00000000-0000-4000-8000-000000000001',
      content: null,
      status: 'idle',
      error: null,
      mutating: false,
    }),
    pageId: '00000000-0000-4000-8000-000000000001',
    start: vi.fn(() => vi.fn()),
    load: vi.fn().mockResolvedValue(undefined),
    metadata: vi.fn(),
    image: vi.fn(),
    copy: collection(),
    eyebrows: collection(),
    trivia: collection(),
    entries: collection(),
    releases: collection(),
    clips: collection(),
    appearances: collection(),
    chapters: collection(),
    currentItems: collection(),
    practice: vi.fn(),
    feature: vi.fn(),
    reorder: vi.fn(),
    move: vi.fn(),
  };
  const editor = {
    ...observable<ContentEditorState>({
      draft: null,
      saving: false,
      uploading: false,
      attributionLocked: false,
      confirmingDelete: false,
      error: null,
    }),
    open: vi.fn(),
    cancel: vi.fn(),
    change: vi.fn(),
    addRow: vi.fn(),
    changeRow: vi.fn(),
    removeRow: vi.fn(),
    moveRow: vi.fn(),
    selectImage: vi.fn(),
    removeImage: vi.fn(),
    save: vi.fn(),
    confirmDelete: vi.fn(),
    remove: vi.fn(),
  };
  const services: ServiceContainer = {
    recovery: { ...observable<string | null>(null), discard: vi.fn() },
    session,
    notifications,
    contact,
    site,
    media: {
      ...observable({ uploading: false }),
      validateFile: vi.fn(),
      upload: vi.fn(),
    },
    page: vi.fn(() => page),
    editor: vi.fn(() => editor),
    skills: vi.fn(() => skills),
    projects: vi.fn(() => projects),
    experience: vi.fn(() => experience),
    footer: vi.fn(() => footer),
    dispose: vi.fn(),
  };
  return {
    services,
    skills,
    projects,
    experience,
    footer,
    contact,
    notifications,
    session,
    site,
    stopSession,
    page,
    editor,
  };
}
