// GET /api/v1/health, the liveness and readiness probe. /health/integrations
// is not a probe and keeps its spans and access log
const HEALTH_PROBE_PATH = /^\/api\/v\d+\/health\/?(?:\?|$)/;

/**
 * True for the health probe URL, query string included. Its spans and access
 * logs only added volume: one request every few seconds per replica
 */
export const isHealthProbe = (url: string | undefined): boolean =>
  HEALTH_PROBE_PATH.test(url ?? '');
