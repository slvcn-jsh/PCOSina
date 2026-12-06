# Portfolio backend configuration

The browser preview uses the existing authenticated planner and validated
`POST /recipes/swap-plan` endpoint. Firebase authentication, App Check, schema
validation, rate limits, and all meal-planning constraints remain enforced.

To allow the dedicated browser host without replacing CORS values supplied by
an existing environment group, add this service environment variable:

```text
PCOSINA_CORS_EXTRA_ORIGINS=https://pcosina.joshuasalvacion.dev
```

It accepts a comma-separated list of exact HTTP(S) origins. Wildcards, URL paths,
queries, fragments, and credentials are rejected at startup. Duplicate origins
are removed. Existing `PCOSINA_CORS_ORIGINS` values remain in effect, and the
development-only local/LAN origin expression is preserved. Production has no
automatic local/LAN allowance. CORS permits browser requests; it does not grant
access to protected endpoints or replace Firebase domain/App Check registration.

Do not overwrite an unknown existing `PCOSINA_CORS_ORIGINS` value when adding the
preview. Rollback of the extra allowance is removal of the extra variable (or
that individual entry); the original CORS configuration remains intact.

Verify OPTIONS preflight from the preview, rejection of an unrelated origin,
and continued rejection of missing authentication and App Check headers before
enabling public live planning. This patch adds no database migration or
dependency change.
