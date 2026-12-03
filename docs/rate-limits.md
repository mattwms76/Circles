# Rate limits

Two kinds of limit exist on purpose.

## Limits that protect people: shared, database-backed

Sign-in/sign-up/reset (`server/_core/email-auth-throttle.ts`), account data export
(`server/account-service.ts`) and direct messages (`server/dm-safety-service.ts`, counts rows in
`messages`) must hold across every server instance and survive a restart.

Sign-in and export use one limiter, `server/rate-limit.ts`:

- Counts in `circles_app."rateLimitBuckets"` (migration `0042_circles_rate_limit_buckets.sql`) with a
  single atomic upsert per attempt. The database clock decides when a window ends.
- `RATE_LIMIT_STORE=memory` uses process memory on purpose (local development, one instance).
- `RATE_LIMIT_STORE=database` never falls back: a missing table or database is an error.
- Unset (default): database. In development, a missing table logs one `rate_limit.store_fallback`
  warning and uses memory temporarily; it retries the database after five minutes, so applying the
  migration needs no restart. Production never falls back to per-process counters: a missing table,
  missing database or explicit memory mode fails closed with `DatabaseUnavailableError` (HTTP 503).
- Keys never hold an email address or a network address in clear text (digests only).

## Limits that protect one process: per-process by design

`TransportAdmission` (`server/_core/index.ts`) and the media work budget
(`server/_core/storageProxy.ts`) bound concurrency, CPU and bytes of one Node process. A shared
database counter cannot do that job and would add a database round trip to every request, so they
stay in memory. They are defence in depth: a proxy or WAF still has to enforce a distributed edge
limit.

## Realtime across API instances

The SSE subscriber map is local to each API process, but event delivery is not limited to that map:
`server/realtime-bus.ts` publishes content-free change notifications with PostgreSQL `pg_notify`
and holds a restricted runtime-role connection on `LISTEN` while that process has SSE subscribers.
The listener reconnects after connection failures and is released during database shutdown. A lost
notification can delay freshness, not lose data; clients keep their authorized polling fallback.

## Who is the client

`server/_core/client-identity.ts` is the one place that decides a client's identity for every
limiter: `req.ip` as set by the single reviewed trusted-proxy hop (`CIRCLES_TRUSTED_PROXY_CIDRS`),
never a caller-supplied `X-Forwarded-For`. IPv4-mapped IPv6 is folded to IPv4 and IPv6 is reduced to
its /64. In production, if `X-Forwarded-For` arrives but no trusted proxy is configured, every client
behind the proxy shares one budget; that is logged once as `client_identity.untrusted_forwarded_for`.
