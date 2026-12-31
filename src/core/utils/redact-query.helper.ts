// Same placeholder the HTTP instrumentation uses for the params it redacts
export const REDACTED_QUERY_VALUE = 'REDACTED';

// Pagination and sorting only: their values never carry user data
const SAFE_QUERY_KEYS = new Set([
  'page',
  'limit',
  'sort',
  'order',
  'sortBy',
  'sortOrder',
]);

export function isSafeQueryKey(key: string): boolean {
  return SAFE_QUERY_KEYS.has(key);
}

/**
 * Keeps the query keys and hides every value outside the pagination and
 * sorting allowlist: a search can carry an e-mail or another PII.
 */
export function redactQueryValues(query: string): string {
  const params = new URLSearchParams(query);
  for (const key of new Set(params.keys())) {
    if (!isSafeQueryKey(key)) params.set(key, REDACTED_QUERY_VALUE);
  }
  return params.toString();
}

/** The path as is, with the query values hidden (see redactQueryValues). */
export function redactUrlQuery(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  return `${url.slice(0, start)}?${redactQueryValues(url.slice(start + 1))}`;
}
