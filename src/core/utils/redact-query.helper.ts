// Same placeholder the HTTP instrumentation uses for the params it redacts
export const REDACTED_QUERY_VALUE = 'REDACTED';

/**
 * Keeps the query keys and hides every value: a search can carry an e-mail
 * or another PII, and nothing here knows which params are safe.
 */
export function redactQueryValues(query: string): string {
  const params = new URLSearchParams(query);
  for (const key of new Set(params.keys())) {
    params.set(key, REDACTED_QUERY_VALUE);
  }
  return params.toString();
}

/** The path as is, with the query values hidden (see redactQueryValues). */
export function redactUrlQuery(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  return `${url.slice(0, start)}?${redactQueryValues(url.slice(start + 1))}`;
}
