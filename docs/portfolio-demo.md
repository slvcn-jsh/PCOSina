# PCOSina browser preview

The existing web client exposes the portfolio preview at `/?demo=1`. It follows
the Android app's main screens and bottom navigation. No phone, APK, registration,
or PWA installation is needed. The regular web client remains available at `/`.

The compact **Try planning**, **About**, and **Restart** toolbar belongs to the portfolio preview
and sits outside the app. There is no separate tour or replacement product flow.
About explains the browser limits; Restart restores only the preview workspace
after confirmation. Preview data uses separate browser storage from regular
account data. Browser storage must be allowed.

## Start the working local preview

From the repository root, install the existing project dependencies if needed:

```powershell
python -m pip install -r backend/requirements.txt
npm --prefix web ci
```

Use an existing project virtual environment when available. Then start both the
actual planner and the web preview with one command:

```powershell
.\scripts\start_portfolio_demo.ps1
```

Open `http://127.0.0.1:5173/?demo=1`. No Firebase settings or phone connection are
needed for this local development path. The script reports a clear error if a
port is already occupied and leaves that process running. To use a project
Python interpreter or different ports:

```powershell
.\scripts\start_portfolio_demo.ps1 -Python .\.venv\Scripts\python.exe -BackendPort 8001 -WebPort 5174
```

Stop only the processes recorded for this workspace:

```powershell
.\scripts\stop_portfolio_demo.ps1
```

The launcher binds both services to `127.0.0.1`, keeps a disposable SQLite
database and logs under ignored `output/portfolio-demo/`, and applies the
backend's existing development authentication policy only to that local process.
It does not modify hosted configuration, production authentication, real user
data, or a production database. The web child receives
`VITE_PCOSINA_DEMO_LOCAL_API=http://127.0.0.1:8001` automatically. The browser
accepts that transport only in development and only when both the page and API
use loopback hosts. Production builds never use this transport.

Use **Try planning** above the app frame to generate a week immediately, or use
the normal first-plan/weekly renewal controls inside Plan. The preview shortcut
avoids requiring portfolio visitors to wait a week; it is not an Android feature. Edit preferences
through Settings, save them, and generate again to apply the changed constraints.
Meal replacement requests go through planner validation; the displayed week and
its totals must change only after a successful replacement response. Infeasible
or failed requests keep the saved plan available.

## Starting workspace and fidelity

The starting week is packaged **actual output from the current deterministic
planner**, captured with the current recipe catalog. Its source is
`web/src/domain/demo-verified-plan.json`; accompanying recipe details live in
`web/src/domain/demo-recipes.json`. It uses a fictional profile: Alex, age 25,
160cm, 65kg, lightly active, General Health, PHP4000 weekly budget, 60-minute
cooking limit, Budget First planning and Low variety, with no allergies or pantry
items. Dates and preview identifiers are rebased for display; the saved meals,
quantities, nutrition values, and grocery totals retain the captured result.

This replaces the earlier hand-arranged sample. The preview does not fabricate
meal logs or historical progress. Visitors create logs and reflections themselves.
The starting plan is saved output, not a newly generated result on each visit;
live generation calls the same backend planning pipeline used by the app.
Nutrition and grocery prices remain catalog estimates, not clinical measurements
or guaranteed store prices. PCOSina remains wellness decision support.

The Android app is the UI reference. The browser preview is not proof of exact
Android runtime parity: background reminders and support delivery are disclosed
as browser limitations. Browser-only controls must remain outside the app screens
so visitors can distinguish the portfolio wrapper from Android product features.

## Public live planning

A public portfolio needs hosted backend access. The loopback development path
cannot serve remote visitors. Copy `web/.env.example` to `web/.env.local` for
local configuration or set the equivalent build-time hosting variables:

| Variable | Purpose |
| --- | --- |
| `VITE_PCOSINA_DEMO_LIVE_ENABLED=true` | Enables authenticated hosted demo access |
| `VITE_PCOSINA_API_BASE_URL` | Explicit HTTPS planner API URL |
| `VITE_FIREBASE_API_KEY` | Registered Firebase web app API key |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project used by the backend |
| `VITE_FIREBASE_APP_ID` | Registered Firebase web app ID |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | Public reCAPTCHA Enterprise App Check site key |

Enable Firebase Anonymous Authentication and register the deployed domain and
web app with reCAPTCHA Enterprise App Check. Add exact preview origins using
`PCOSINA_CORS_EXTRA_ORIGINS`, retaining existing `PCOSINA_CORS_ORIGINS`. Keep backend
Firebase authentication and App Check enforcement enabled. Deploy the updated
backend as well as the frontend: meal replacement requires the protected
`POST /recipes/swap-plan` endpoint in this change, in addition to existing
planning, recipe catalog/detail, and swap-option endpoints.

Hosted live actions use a separate named Firebase app and a memory-only
anonymous identity. They do not sign in or out the regular account or upload
preview data through regular cloud sync. Planning requests send the fictional
profile and pantry to the backend, which may retain its normal request/job
records. Firebase anonymous accounts can remain server-side after the browser
session ends; apply an appropriate retention policy and monitor rate limits and
quotas. Use fictional inputs.

All `VITE_` variables become public browser configuration. Never place a Firebase
service-account credential, private signing key, backend secret, or reCAPTCHA
secret key in them. Restart development servers after configuration changes and
rebuild before publishing.

## Add to a portfolio

Build and verify the existing client:

```powershell
cd web
npm test
npm run build
npm run preview
```

Publish `web/dist` at the root of a dedicated HTTPS origin such as
`https://pcosina-demo.example.com/`, and link the portfolio's **Try PCOSina**
button to `https://pcosina-demo.example.com/?demo=1`. Current image, manifest, and
service-worker paths start at `/`; deploying beneath a portfolio subdirectory
requires adjusting those paths and cache scope. Keep the preview separate from
the portfolio's service worker.

An optional iframe should have a descriptive title and an **Open full screen**
link. Check framing policy and embedded browser storage on the deployed host.
Use the direct link as a fallback. A recording of the actual Android app can
provide evidence for device-only behavior alongside this browser preview.

`npm run preview` serves a production build. Consequently, it deliberately does
not enable the local development authentication path; use the launcher for local
live planning, or supply hosted Firebase settings when building a public preview.

## Verification evidence and release limits

Direct requests to the local real planner returned:

| Profile | Result | Final grocery estimate |
| --- | --- | --- |
| Starting profile, PHP4000 budget | Success, 7 days and 21 meals | PHP1628 |
| PHP2000 budget plus peanut allergy | Success, 7 days and 21 meals | PHP1533 |

Requests, responses, and the 451-recipe catalog used for those checks are in
ignored `output/portfolio-demo/verified-*.json` and `modified-*.json`. Both services
were verified listening only on loopback; CORS preflight passed for the local
website. Starting the launcher twice refused the occupied port without stopping
the running server. These local observations do not establish hosted availability.

Before publishing, run the web and affected backend tests, TypeScript/build and
shared design-contract checks. Verify profile editing, generation, infeasibility,
validated meal replacement, groceries, persistence, reset, responsive layouts,
and keyboard access. Check that regular account data survives preview reset.
Exercise deployed anonymous authentication, App Check rejection, and unavailable
backend behavior using disposable data. Review existing dependency findings and
browser runtime warnings before making release-readiness claims.

The external toolbar, isolated preview data, and development launcher are
intentional web-only behavior. Their reviewed screen-parity metadata exception
does not assert that every Android capability has an identical browser runtime.

## Historical local verification (earlier modified snapshot)

The counts and browser observations below are historical, not a certificate for
the current checkout. Later December 6 evidence records 91 web / 141 backend
tests on another modified snapshot; a separate preparation record reports
156 backend / 91 web checks. Their source identities and scopes differ.
Current Phase 6 results and input identities belong in
`docs/portfolio-showcase/PHASE6_PCOSINA_PRODUCER_ACCEPTANCE_REPORT.md`.

- 70 web tests passed; TypeScript, production build, and shared design-contract
  checks passed. The full parallel web run still emits React `act` warnings in
  the integration test harness; focused integration runs pass without those warnings.
- 141 affected backend tests passed, including meal-planner regression,
  response/infeasibility contracts, and authenticated fixed-assignment swaps.
- Browser checks used Orca's embedded browser: profile budget/allergy edits,
  real generation, a validated breakfast replacement, updated nutrition and
  groceries (PHP1741 within the PHP2000 budget), reload persistence, browser
  Back navigation, keyboard controls, and a 390px layout without horizontal overflow.
- The earlier direct API checks and the browser checks are separate observations;
  their grocery estimates can differ because a replacement changes the selected week.

The existing Vite build still reports a bundle above its 500kB warning threshold.
The prior dependency audit findings were not remediated in this feature. Hosted
Firebase/App Check access, public hosting, exact visual parity on an Android
phone, background reminders, and support-message delivery were not verified here.
