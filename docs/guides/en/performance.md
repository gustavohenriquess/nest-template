# Performance & Optimization

This template includes several pre-configured optimizations to ensure your application can handle enterprise-scale traffic out of the box.

## Response Compression (Gzip & Brotli)

To drastically reduce the bandwidth consumed by your API and speed up response times for the client, we have implemented the `compression` middleware natively in the application bootstrap (`configureApp` in `src/core/bootstrap/configure-app.ts`, used by `src/main.ts` and the e2e helper).

### How it Works

When a client (like a web browser or a mobile app) sends an HTTP request, it typically includes an `Accept-Encoding` header (e.g., `Accept-Encoding: gzip, deflate, br`). 

If the response payload is larger than `1KB`, our NestJS middleware intercepts it and compresses the JSON data before sending it over the network. This is especially impactful for:
- Large paginated lists (e.g., fetching 100 users).
- Bulky analytical data or reports.

You don't need to manually invoke compression in your controllers; it is handled entirely behind the scenes by the global pipeline.

---

## Rate Limiting

To shield the application from brute-force attacks, DDoS attempts, and API abuse, we implement a dual-limit Rate Limiting strategy using a globally registered `CustomThrottlerGuard` backed by `@nestjs/throttler` (registered in `src/app.module.ts`).

### ⚙️ Throttling Configurations (Environment Variables)

Add the following settings to your `.env` to customize the request rate limits:

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `THROTTLE_TTL` | `number` | `60000` | The window in milliseconds (e.g., 60 seconds). With the Redis storage (`CACHE_ENABLED=true`) it is a fixed window per tracker: it starts at the first request and every request in it counts until it ends. With the in-memory storage (no Redis, or Redis down) it is a sliding window: each request counts for `THROTTLE_TTL` after it was made (`@nestjs/throttler` 6.8). In both, the request over the limit blocks the tracker for another `THROTTLE_TTL` (`blockDuration` defaults to the TTL), and `Retry-After` is the time left on that block. |
| `THROTTLE_LIMIT` | `number` | `10` | Maximum number of allowed requests for anonymous (unauthenticated) clients within the TTL. |
| `THROTTLE_LIMIT_AUTHENTICATED` | `number` | `500` | Maximum number of allowed requests for authenticated clients within the TTL. |
| `TRUST_PROXY` | `string` | `false` | Express `trust proxy`. Off, `X-Forwarded-For` is ignored and the client is the TCP peer. See [Behind a proxy](#behind-a-proxy-trust_proxy). |

### Shared counters (Redis)

With `CACHE_ENABLED=true` the counters live in Redis (`RedisThrottlerStorage` in `src/core/cache/redis-throttler.storage.ts`, on the `CacheService` client), so every replica shares one limit and a restart does not reset it. Without Redis the limit is **per instance**: with N replicas a client gets up to N × `THROTTLE_LIMIT`. If Redis fails or is down, the counters fall back to the instance memory for that request (a warning is logged): requests are still limited and never fail because of Redis. `test/throttler-redis.e2e-spec.ts` covers both cases.

### Behind a proxy (`TRUST_PROXY`)

Behind a load balancer (Cloud Run, GCLB, nginx) the TCP peer is the proxy, so without `TRUST_PROXY` every anonymous client shares one `THROTTLE_LIMIT` bucket (a handful of failed logins blocks the login for everybody) and `sessions.ipAddress` and `login_audits.ipAddress` store the proxy address. `TRUST_PROXY` sets Express `trust proxy` (`applyTrustProxy` in `src/core/bootstrap/http-options.ts`, called by `configureApp`, used by `main.ts` and the e2e helper), and `req.ip` becomes the client read from `X-Forwarded-For`:

| Value | Meaning |
| :--- | :--- |
| unset, empty or `false` (default) | `X-Forwarded-For` is ignored. Use it when nothing sits in front of the app. |
| a number, e.g. `1` | Trust that many proxy hops, counted from the app. Set it to the exact number of proxies you run. |
| a list, e.g. `loopback, 10.0.0.0/8` | Trust only these addresses or subnets (Express names: `loopback`, `linklocal`, `uniquelocal`). |
| `true` | Trust every hop: the leftmost `X-Forwarded-For` entry wins, which any client can forge. Production refuses to boot with it. |

A value higher than the real number of proxies, or `true`, lets a client pick its own IP (and its own rate-limit bucket) by sending `X-Forwarded-For`. `test/trust-proxy.e2e-spec.ts` covers both modes.

> **Security:** Express resolves the address with `proxy-addr`, which before 2.0.8 is vulnerable to IP spoofing with a trusted subnet and IPv4-mapped IPv6 addresses (GHSA-jqcg-44mw-7w3h). The hop count (a number) does not go through that subnet matching; update `proxy-addr` (debt 111) before using the list form.

### 🚀 Dual-Limit Strategy

The `CustomThrottlerGuard` dynamically detects the authentication status of the incoming request:

1. **Anonymous / Public Client Limit (`global`)**
   - Applies when the request does not include a valid JWT token.
   - **Limit**: Defined by `THROTTLE_LIMIT` (default: 10 requests / min).
   - **Tracking**: Tracked by the client's IP address (`req.ip`; behind a proxy it needs `TRUST_PROXY`).

2. **Authenticated Client Limit (`authenticated`)**
   - Applies when the request includes a valid, non-revoked JWT (`Bearer` header or `accessToken` cookie).
   - **Limit**: Defined by `THROTTLE_LIMIT_AUTHENTICATED` (default: 500 requests / min).
   - **Tracking**: Tracked by the user's unique identity claim (`sub` field from the JWT). The guard overrides the tracker to `user:${sub}` to ensure limits are applied per-user rather than per-IP (protecting users sharing an IP or NAT).
   - **Caller identification**: The throttler runs before the auth guards, so it asks the core `AccessTokenVerifier` port (`ACCESS_TOKEN_VERIFIER`). Auth implements it with the same token extraction (cookie or header) and blacklist check as `JwtStrategy`, so core never imports Auth. The outcome is kept on the request (under a `Symbol`, never across requests) and `JwtAuthGuard` reuses it, so the blacklist is queried once per request.

### 🛑 Throttling Response & HTTP Headers

When a request exceeds its limit, the application responds with a `429 Too Many Requests` status code and injects standard rate limiting metadata headers into the HTTP response:

* `X-RateLimit-Remaining: 0` — Indicates no requests are remaining in the current window.
* `X-RateLimit-Reset: <seconds>` — Time remaining in seconds until the block expires and the window resets.
* `Retry-After: <seconds>` — Standard HTTP header specifying the delay in seconds the client must wait before making another request.
