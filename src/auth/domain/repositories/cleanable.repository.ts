export const CLEANABLE_TOKEN_REPOSITORIES = Symbol(
  'CLEANABLE_TOKEN_REPOSITORIES',
);

export interface CleanableRepository {
  cleanupExpired(): Promise<number>;
}
