import { AsyncLocalStorage } from 'node:async_hooks';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

export interface RequestContextStore {
  correlationId: string;
  user?: UserSession;
}

/**
 * Per-request context (correlation ID and authenticated user) kept in a
 * single AsyncLocalStorage, so logs, traces and response envelopes read it
 * without passing it through layers.
 */
export class RequestContext {
  private static readonly storage =
    new AsyncLocalStorage<RequestContextStore>();

  static get current(): RequestContextStore | undefined {
    return this.storage.getStore();
  }

  static get correlationId(): string | undefined {
    return this.current?.correlationId;
  }

  static get user(): UserSession | undefined {
    return this.current?.user;
  }

  static set user(user: UserSession) {
    const store = this.current;
    if (store) {
      store.user = user;
    }
  }

  static run<T>(store: RequestContextStore, callback: () => T): T {
    return this.storage.run(store, callback);
  }
}
