import { useSyncExternalStore } from 'react';
import type { ServiceContainer } from '../composition/ServiceContainer';
import { useSessionService } from './useSessionService';
import { publishingPaused } from '../domain/models/SessionState';

export function useSessionCheck(services: ServiceContainer) {
  const session = useSessionService(services);
  const state = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  return {
    paused: publishingPaused(state),
    verification: state.verification,
    retry: session.retryValidation,
  };
}
