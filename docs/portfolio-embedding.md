# Embed PCOSina in the portfolio

Keep PCOSina on its own host and server. The portfolio embeds the browser client;
it does not copy Android screens into a different product or move the planner
into the portfolio. This setup does not require a phone or an APK download.

Suggested standalone origin (not provisioned by this change):
`https://pcosina.joshuasalvacion.dev`.

Use this iframe URL:

```text
https://pcosina.joshuasalvacion.dev/?demo=1&embed=1
```

Use this link for a separate full view:

```text
https://pcosina.joshuasalvacion.dev/?demo=1
```

`embed=1` only takes effect alongside `demo=1`. It removes the browser preview's
outer padding, decorative border, and duplicate device frame. The Android-style
screens, bottom navigation, data isolation, and actual planner behavior remain
the same. **Try planning**, **About**, and **Restart** stay available in a compact
browser-only strip. About explains the preview's remaining browser limitations.

Give the iframe a descriptive title, at least 320 CSS pixels of width, and enough
height to operate the app (approximately 800px is a useful starting point).
The portfolio should expose an **Open full view** link outside the iframe. Keep
scripts and the iframe's own origin available: opaque-origin sandboxing breaks
browser storage and authentication. Do not add camera, microphone, or geolocation
permissions; the preview does not need them.

## Production framing policy

The preview host must return this HTTP response header:

```http
Content-Security-Policy: frame-ancestors 'self' https://joshuasalvacion.dev https://www.joshuasalvacion.dev
```

Only the two portfolio origins and the preview's own origin may frame it. No
production localhost or wildcard allowance is included. This is an HTTP header,
not an HTML meta tag. Do not append `X-Frame-Options: DENY` or `SAMEORIGIN`; those
headers conflict with the intended cross-origin embed. If an upstream proxy or
host inserts one, remove that rule for this dedicated preview host.

This change configures the policy in:

- `web/vercel.json` for a separate Vercel project with Root Directory `web`.
- `web/public/_headers` for static hosts that implement that file format.
- Vite's production preview response headers for local build verification.

Also supplied: `Permissions-Policy: camera=(), microphone=(), geolocation=()` and
`X-Content-Type-Options: nosniff`. The CSP changes only `frame-ancestors`; it adds no
script, style, connection, or Firebase/App Check restrictions.

The development server additionally allows `http://localhost:*` and
`http://127.0.0.1:*` frame ancestors for local portfolio testing. This allowance is
not present in production preview or deployment headers. A local example is
`http://127.0.0.1:5173/?demo=1&embed=1`, using the existing local planner launcher.

When deploying on Vercel, retain access to repository files outside `web` during
the build: `npm run build` runs the shared design check in `../scripts` and reads
the shared design contract. Verify the **Include source files outside of the
Root Directory in the Build Step** project setting, and provide Python for that
existing build check. `web/vercel.json` publishes `dist`. A different static host
must explicitly apply the same response headers if it does not support `_headers`.

The current independent `pcosina-preview` Vercel project can also use the locally
verified build, avoiding a second remote build and its Python/root-directory
requirements. From the repository root, run:

```powershell
cd web
npm test
npm run build
cd ..
python scripts/prepare_portfolio_hosting.py
cd web
npx vercel deploy --prebuilt --prod --scope joshua-salvacions-projects
```

The packager reads the checked-in response headers and copies only `web/dist`
into the ignored Build Output API v3 artifact. Existing output is retained as a
local backup. Link this directory to the existing `pcosina-preview` project
before deploying; never deploy from the Android repository root. Local Firebase
build settings and Vercel credentials remain outside source control.

The portfolio's own CSP must separately allow this preview origin in its
`frame-src` directive. `frame-ancestors` on PCOSina controls who may frame it; it
does not configure the portfolio's outgoing frame permissions.

## Planner configuration and browser storage

Embedding does not enable live planning by itself. Follow `docs/portfolio-demo.md`
for the separately hosted authenticated backend, Firebase anonymous access,
App Check, and CORS. Keep the API pointed at the PCOSina backend and keep hosted
authentication enforced. Register the preview origin in the backend/Firebase
configuration; the iframe's requests originate from the preview, not the parent
portfolio. No credentials belong in the portfolio iframe URL.

Some browser privacy settings partition or block storage and authentication in
cross-origin frames. A full-view link lets visitors use the same independently
hosted client directly if embedding cannot access storage. Keep any storage error
visible instead of treating a blank frame as successful loading.

## Offline worker isolation

`main.tsx` registers the worker beneath Vite's configured `BASE_URL` and requests
that exact app scope. The worker resolves its assets from `registration.scope`,
names caches by that scope, and deletes only obsolete caches carrying that same
PCOSina scope prefix. Development cleanup unregisters only the matching PCOSina
worker and removes only its own cache names.

The worker handles only its app entry document and app static assets. It leaves
portfolio routes, sibling app routes, other origins, and API requests alone.
Offline HTML fallback is restricted to app-entry navigations and reads only the
current app cache. Missing assets never receive an unrelated HTML page.

Use a dedicated origin with the current client. Although worker isolation also
supports a future `/demos/pcosina/` scope, the app still has root-relative image
and manifest paths. A complete subpath deployment would need those assets moved
to base-aware URLs too; changing the worker alone does not establish subpath UI
support. Do not copy the current build or a root-scoped worker into the portfolio.

## Verification

Run `npm test` and `npm run build` from `web`. The tests cover explicit embed
selection and worker isolation across app paths, caches, API requests, offline
fallbacks, and unrelated clients. Before publishing, verify the deployed response
headers and iframe behavior from both allowed portfolio domains, and confirm an
unapproved origin is blocked. Test storage, live generation, and full-view fallback
in the target browsers. No DNS, hosting, or public deployment is performed by
these changes.

Configuration references: [Vercel response headers](https://vercel.com/docs/project-configuration/vercel-json),
[Vercel root directory](https://vercel.com/docs/builds/configure-a-build),
[CSP frame ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors),
[service worker scope](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration).
