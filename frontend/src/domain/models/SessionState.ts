import type { Errors } from './Errors';

export interface SessionState {
  path: string;
  authenticated: boolean;
  verification?: 'checking' | 'unavailable' | 'verified' | undefined;
  username: string;
  password: string;
  submitting: boolean;
  errors: Errors;
}

export function publishingPaused({ verification }: SessionState) {
  return verification === 'checking' || verification === 'unavailable';
}
