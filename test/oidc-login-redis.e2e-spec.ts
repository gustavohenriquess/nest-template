// The whole social login suite again with the cache on (the disposable
// redis-test service from test/.env.e2e): the used state lives in Postgres
// either way, so a replay is refused with or without Redis
vi.hoisted(() => {
  process.env.OIDC_E2E_CACHE_ENABLED = 'true';
});

import './oidc-login.e2e-spec';
