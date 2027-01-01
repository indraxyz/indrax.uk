# Test suite guide

The application now builds React Router 8.4.0 public SSR and a separate CSR admin.
The browser suite serves production artifacts in **Wrangler/Workerd**. Counts change as the migration adds coverage; use runner output for
current totals rather than treating historical counts as current results.

## Test layers

Writing interaction coverage includes expandable tags, canonical copying, reaction
request validation and idempotency, filtered admin refresh, editor reload and
dirty-only 60-second autosave. Request-budget coverage also verifies canonical
save-response cache seeding (no follow-up detail GET), lazy filter tags and reaction
picker updates. Pagination tests cover delayed results, focus, sticky offsets and
reduced motion; copy feedback tests assert accessible toast-only updates. `e2e/admin-sync.spec.ts` and `e2e/reactions.spec.ts`
belong to the serial writes project with the other authoring tests. Clock-driven
autosave cases must not wait a real minute. Reaction integration cases use the
explicit loopback-only `TEST_DATABASE_URL` and remove their own fixture rows. Article reaction
coverage checks grouped header controls without a footer duplicate, request
budgets, pending guards, local focus recovery, errors, 44px targets, responsive
wrapping, enlarged text, axe and print. See the
[article reaction controls specification](article-reaction-controls.md) for
acceptance criteria and the user’s icon-only/no-checkmark/no-underline preferences.

| Layer                 | Command                    | Boundary                                                           |
| --------------------- | -------------------------- | ------------------------------------------------------------------ |
| Formatting/lint/types | `npm run check`            | Formatting, ESLint, route type generation and TypeScript           |
| Unit                  | `npm run test`             | Pure logic, query transport mapping, auth, cache and API contracts |
| Real SQL integration  | `npm run test:integration` | Actual Neon HTTP/Drizzle SQL, round-trip budgets and rollback      |
| Browser/HTTP          | `npm run test:e2e`         | Built public/admin apps and resource/API behavior in Workerd       |
| Packaging             | `npm run build`            | SSR Worker, independent admin assets and generated Wrangler config |

Unit coverage lives beside modules. Key areas include writing validators, slug and
search normalization, excerpts/reading time, sanitized rendering/lazy highlighting,
preview signatures, public query projections and published filters, guarded admin
queries, batch mutations, per-request auth, KV/D1 invalidation, API Origin/size/auth
boundaries, metadata/resource responses and shared utilities. Query tests mock only
external transport and inspect actual Drizzle-generated SQL where appropriate.

The isolated integration suite provisions its own uniquely named fixtures and checks
real public/admin projections, request counts, changed/unchanged tags, series rules,
transaction rollback and body-safe list reads. It mocks authorization/public cache
boundaries so database behavior is the subject of the test. It deletes only its own
rows and refuses non-loopback database hosts.

The browser suite covers routes/SEO, accessibility, mobile/print/layout, consent and
analytics, PDF/social images, writing search/filter/sort and series content, navigation, signed
previews, authoring and session isolation. Database/auth/media prerequisites can
cause skips; a passing subset does not verify skipped flows.

Content-loading coverage in `loading-skeletons.spec.ts` holds API responses to inspect
public rails/grids and admin dashboard/cards/table pending states, then verifies loaded,
empty, error/retry and cached results. `image-loading.spec.ts` checks real image load/decode,
source replacement/error recovery, reserved dimensions, cached images and reduced motion
on public preview and admin editor pages. `article-navigation.spec.ts` covers nested h2–h4
contents, desktop/sidebar and edge-to-edge mobile/disclosure layouts, upward/downward heading links,
header clearance, keyboard access, axe and print. `toolbar-drag.spec.ts` covers mouse drag
versus clicks, native touch, keyboard boundaries, cancelled gestures and overflow cues.
The [content-loading specification](content-loading-article-navigation.md) records behavior.

Local cover and inline content uploads have a separate development-runtime suite:

```bash
E2E_HOST=localhost E2E_PORT=3351 npm run test:e2e:uploads
```

It requires the loopback Postgres/Neon proxy and existing migrated schema. The
suite mints a real temporary author/session with the existing Better Auth helper,
checks full-width mobile cover previews, centered remove controls, confirmation cancellation and local-only removal, verifies that
selecting a PNG does not write to the server, then uploads and saves only on Save.
It checks persisted-cover removal, upload/save failure retries, verifies the signed
preview's cover data and checks the stored image decodes in a browser. HTTP assertions cover anonymous and cross-origin
refusal, malformed bytes and oversized bodies. Tests delete only their own
drafts, covers and identity. The server uses a private temporary Wrangler config,
fixture secrets and an isolated local R2 bucket/dependency cache; it does not
change `.env.local` or use live R2. The production suite excludes this spec, and
CI runs the development upload suite separately. Set `DATABASE_URL` explicitly
to another loopback database when needed; remote hosts are refused.

The inline-image case inserts two uploaded images with independent alt text, resizes one,
saves and reloads the document, checks dimensions in the signed preview, then verifies removal and post
deletion clean up only detached generated objects. `editor-images.spec.ts` additionally
uses intercepted private APIs to exercise URL insertion, image editing, upload retry,
modal focus/accessibility and unavailable storage without database prerequisites. Resize
coverage includes mouse dragging, keyboard steps, Undo/Redo and mobile proportions.
`editor-media.spec.ts` checks YouTube insertion, editing/removal, alignment, saved
attributes, responsive bounds, accessible dialogs and controlled iframe sources.
Media renderer tests validate provider URLs, saved dimensions/alignment, malicious
document attributes and the exact Worker frame policy without third-party network calls.
The upload suite also inspects pending/attached/deleted tracking states and exercises
removal before first save, Undo, failed saves and successful retries without another upload.
Image-history regression tests fix browser transaction timestamps while leaving timers
and animations running. This verifies that rapid insert/edit/remove actions remain
separately undoable rather than relying on ProseMirror's default history grouping delay.
SQL integration tests cover 24-hour expiry, shared references, failure retries, retired
upload rejection and deterministic attachment/cleanup races. Run SQL integration before
the browser write suites, so temporary SQL fixtures cannot interfere with authoring counts.
`card-carousels.spec.ts` checks the shared Embla rails on mobile and desktop, including
boundary arrows, keyboard navigation, dragging, print layout and no-JavaScript scrolling.
It compares both resume rails with home Writing for responsive widths and hover/focus
feedback. `scroll-navigation.spec.ts` verifies public/admin header direction changes,
small-scroll jitter, keyboard focus recovery, open-menu pinning, route resets, reduced
motion, printing and the public no-JavaScript fallback. The
[navigation and carousel specification](navigation-carousel-ux.md) records the shared UX.
Archive filter coverage checks that public/admin search bars attach to the visible header
edge, including zero offset when navigation hides, upward reveal and responsive wrapping.
`sticky-editor-toolbar.spec.ts` verifies the same offset for a long article, samples the
reveal animation for gaps/overlap, and covers keyboard formatting, reduced motion and print.

The upload suite copies public inputs into its private temporary directory, excluding
the generated `admin` subtree. `INDRAX_DEV_PUBLIC_DIR` points both the watched admin
build and Vite's development asset root there, and the temporary Worker asset binding
uses the same directory. The override requires an absolute path and is ignored by
production builds. Ordinary `npm run dev` can remain running on a different port:
its `public/admin` output and media-origin configuration are not changed by this suite.
Temporary test public/admin assets, R2 state and dependency caches are removed on exit.

Inspect the current inventory without changing application data:

```bash
rg --files -g '*.test.ts' -g '*.test.tsx' -g '!node_modules' -g '!build'
npx playwright test --list
```

## Editor controller regressions

`e2e/admin-sync.spec.ts` uses intercepted private APIs and a controlled browser clock
to verify save/refresh/autosave coordination without database prerequisites. It
also checks that leaving a dirty editor clears its autosave lifecycle, a new editor
starts empty, and replaced/removed cover previews revoke object URLs. Pure
reconciliation tests and mocked form-submit tests complement these real React
lifecycle checks; hook mocks alone do not prove timer or subscription behavior.
The authenticated `admin-authoring` suite still requires disposable database/auth
fixtures; report its skips separately.

## Prerequisites and local gate

Use Node 22.22+ (CI: Node 24), npm and the lockfile. Install browser binaries/system
libraries for browser tests. Docker Compose is required for the disposable SQL setup.

```bash
npm ci
npm run check
npx playwright install chromium
```

`type-check` generates Wrangler binding types and React Router route types before
`tsc`, including on a fresh clone without ignored generated files. Unit tests do not load
real remote resources. Integration tests are excluded from ordinary `check` and
require `TEST_DATABASE_URL` explicitly; there is no fallback to a stored database URL.

For author configuration checks, authenticate API requests explicitly with the
minted fixture cookie and assert the returned author before reading settings.
Playwright's HTTP request client does not share Chromium's secure-cookie exception
for loopback URLs; an anonymous response omits those settings. Accessibility scans
of animated sheets wait for the opening transition to finish before testing contrast.

## Disposable database setup

Never use production or a shared staging database. The session/integration helpers
reject non-loopback hosts, but loopback alone does not make a database disposable.
Compose publishes the proxy on 4444 and Postgres on 55432; an alternate project name
alone does not change these ports. Stop or isolate conflicting services first.

```bash
docker compose -p indrax-e2e up -d --wait
export DATABASE_URL='postgres://indrax:indrax@127.0.0.1:4444/indrax?sslmode=require'
export DIRECT_DATABASE_URL='postgres://indrax:indrax@127.0.0.1:55432/indrax'
export BETTER_AUTH_SECRET='local-only-test-secret-for-disposable-database-0000'
export ALLOWED_GITHUB_ID='1'
export GITHUB_CLIENT_ID='local-test'
export GITHUB_CLIENT_SECRET='local-test'
npm run db:migrate
npm run db:seed
TEST_DATABASE_URL="$DATABASE_URL" TEST_DIRECT_DATABASE_URL="$DIRECT_DATABASE_URL" npm run test:integration
npm run test:e2e
```

`TEST_DIRECT_DATABASE_URL` points the concurrency tests’ locking connection at the
same disposable PostgreSQL database. It is required when the Neon proxy uses a
custom port; the default 4444 proxy otherwise maps to direct port 55432. Both
connections must stay on loopback. This avoids silently locking a different local
database when running an isolated stack on alternate ports.

These credentials are local fixtures, not real GitHub/R2/PostHog secrets. DB tooling
loads `.env.local`/`.env`, while test helpers use exported variables. Explicit exports
avoid accidentally selecting a saved Neon URL. Wrangler preview explicitly loads
the root `.env.local`; exported fixture variables override those local settings
through a temporary environment file outside the build, removed when preview exits.
Public variables are compiled into both Vite bundles, so rebuild when they
change. The Playwright configuration supplies its own origin and dummy analytics
settings; real ingestion/provider credentials are unnecessary.

Clean up only the Compose project created for the test after verifying its name:

```bash
docker compose -p indrax-e2e down --volumes
```

That last command deletes that project's local test volume. Do not use it on a
normal development database whose contents should be retained.

### Fixture contract

The seed validates through the authoring schema and inserts/updates known slugs;
it does not clear unrelated posts. Current fixture names are centralized in
`e2e/support/constants.ts`:

| Slug                                               | State     | Series order |
| -------------------------------------------------- | --------- | ------------ |
| `rendering-an-article-without-shipping-a-renderer` | Published | 1            |
| `a-database-that-is-allowed-to-be-absent`          | Published | 2            |
| `notes-on-preview-tokens`                          | Draft     | 3            |

The `building-this-site` series exposes only published parts. Session helpers use
Better Auth's adapter to mint unique fixture users/sessions and signed cookies.
They can backdate creation or change the numeric GitHub ID for expiry/allowlist
coverage; cleanup removes only fixture users/posts. Interrupted runs can leave data,
which is another reason to use a disposable database. Even read projects can write
view counts or isolated OAuth state; their names do not promise zero writes.

### Skip conditions

Writing content tests need a migrated/seeded `DATABASE_URL`. Authoring/session tests
also require signing/auth configuration and the matching allowlist. OAuth-state
checks require dummy client settings. Media controls cannot verify real upload
success without optional R2 configuration. Missing secrets are not a reason to
supply real production ones to local tests.

## Browser execution and reports

Playwright uses bundled Chromium with Desktop Chrome settings; mobile tests resize
viewports. `PLAYWRIGHT_CHANNEL=chrome` optionally uses installed Chrome. The server
command builds both applications, then `npm run start -- --port <E2E_PORT>` runs
Wrangler against `build/server/wrangler.json`. Default port is 3210. Existing local
servers may be reused; CI does not reuse them. Confirm environment/build freshness
before trusting a reused server.

`reads` runs in parallel. `writes` depends on `reads` and disables file-level case
parallelism; shared authoring lifecycle cases are serial. Separate files may still
use different workers. Use one worker when debugging shared writes. Local retries
are zero; CI allows two retries. Report recovered flakes instead of describing them
as a clean first pass.

```bash
npm run test:e2e -- e2e/writing-content.spec.ts
npm run test:e2e -- --project=reads
npm run test:e2e -- --project=writes
npm run test:e2e -- --workers=1
E2E_PORT=3420 npm run test:e2e
E2E_SCREENSHOTS=on npm run test:e2e
npx playwright show-report
npx playwright show-trace test-results/<case-directory>/trace.zip
```

The hydration regression also has a development-server configuration, because
React Router's critical CSS link only appears in development. It checks the home,
resume and writing pages for hydration warnings and consistent document nonces:

```bash
E2E_PORT=3212 npx playwright test --config playwright.hydration.config.ts
```

The server uses a temporary Wrangler config and `.dev.vars` that explicitly forwards
only an exported, loopback `DATABASE_URL` into the development Worker. Shell variables
alone do not otherwise become Worker bindings. A fresh private D1/KV state directory
is initialized before Vite starts and removed afterward; developer secrets, caches and
admin build output are unchanged. The article timezone regression needs the migrated,
seeded database and checks its HTTP 200 response before waiting for hydration. Without
`DATABASE_URL`, only that article case skips; the other hydration checks still run.

It also reloads Writing after its filter trigger becomes enabled and verifies that
the sheet still opens, closes, and restores focus without hydration warnings.
CI runs this case in Firefox too: Firefox can restore dynamic button disabled states
on reload before React hydrates. The filter trigger opts out of that restoration
with `autocomplete="off"` while retaining its pre-hydration disabled guard.

```bash
npx playwright install firefox
PLAYWRIGHT_BROWSER=firefox E2E_PORT=3212 npx playwright test --config playwright.hydration.config.ts
```

`e2e/variants.spec.ts` exercises the shared UI class recipes against both applications'
actual stylesheets in light and dark mode. It checks every color variant, raw
button-class consumers, hover/reset behavior, keyboard focus, disabled states,
and card shadows. Raised actions use the shared `action-lift` / `action-press` recipes in
`components/ui/variants.ts` and `app/globals.css`; their hard shadows explicitly compose with
Tailwind focus-ring variables. Static surfaces do not inherit actionable hover behavior.
Color variants own their foreground and border colors;
neutral base classes must not override them. Flat actions keep their color treatment
without raised shadows or movement. Raised controls are also flat at rest, then lift on hover and
return flush on press. Focus-ring and pagination-geometry checks wait for their transitions to settle.
Filter and admin-menu regressions additionally
check the real Apply/sign-out controls, text contrast, and pointer reset.

The admin development app is built and watched separately from public Vite HMR.
Reload an already-open admin tab after a rebuild to load its new hashed JS/CSS.

For smoke checks without fixtures, explicitly export empty database/auth values.
Such a run verifies static/anonymous behavior, not authoring or fixture content.

| Artifact             | Behavior                                               |
| -------------------- | ------------------------------------------------------ |
| `playwright-report/` | HTML report; never opens automatically                 |
| `test-results/`      | Failure screenshots, retained traces and error context |
| Passing screenshots  | Only when `E2E_SCREENSHOTS=on`                         |
| Video                | Not configured                                         |
| Coverage percentages | No statement/branch threshold configured               |

Directories are ignored and later runs can replace evidence. Copy reports/results
elsewhere before rerunning when evidence must be retained. Screenshots are failure
artifacts, not visual-diff baselines.

Analytics helpers grant/deny consent before navigation and intercept the same-origin
analytics gateway; they decode outbound events without contacting a dashboard.
Replay tests load the installed SDK recorder with synthetic remote configuration.
Performance tests enable remote web-vitals/dead-click settings, execute their
installed SDK scripts through the gateway, and check that surveys stay disabled.
Heatmap coverage advertises remote opt-in/out and `/i/v0/e/`, exercises the installed
SDK's coordinate capture, and checks successful forwarding alongside pageviews and
clicks. Browser and Worker tests cover URL-key redaction, collision merging, mixed
batch quotas, long URLs and malformed/oversized payload refusal. Browser tests also
observe a full SDK flush window for remote opt-out and consent withdrawal.
Combined SDK coverage forwards pageviews, clicks, heatmaps, replay snapshots and
web vitals in one browser session. The installed dead-click detector also receives
synthetic touch events to verify native `$dead_swipe` forwarding.
Server gateway tests use a real SQLite database to verify atomic quota reservations,
including concurrent callers, and mock only the upstream network boundary. Hydration
helpers wait for meaningful UI readiness rather than arbitrary delays. PDF tests
verify file signatures/content properties and lazy loading; social image tests
verify PNG dimensions/signature, not pixel baselines.

`e2e/analytics-runtime.spec.ts` additionally runs the real gateway in Wrangler's
local test harness with isolated D1 and fixture credentials. Its upstream stub
constructs requests inside Workerd before responding, so runtime-incompatible fetch
options cannot pass through a Node mock. It checks configuration transports, SDK
event/flag forwarding, recorder/performance assets and refusal of upstream redirects without
contacting PostHog or any remote database. Run it with the existing analytics browser
suite using `npx playwright test e2e/analytics-runtime.spec.ts e2e/analytics.spec.ts --project=reads`.

Archive filter browser fixtures cover public writing and admin posts at desktop
and mobile sizes, including viewport changes after hydration. Sticky controls
track the header height and layout viewport with `ResizeObserver`; their translucent
blurred surface reaches both viewport edges without overflowing at mobile, desktop
and wide-screen sizes. Filters keep tags last. Navigation covers the separate admin
Dashboard icon and plain brand hover in both themes. Variant checks cover shared
focus/button recipes, tinted bright badge borders, and the reusable local SVG
loader: transparent fill, soft stroke track, inherited arc color and reduced motion.

## CI and release boundaries

The check job runs install, formatting/lint/types/unit tests, build without a DB and
audit. The `sql` job creates a local Compose database, migrates, seeds and runs the
SQL integration tests. Both run on every PR. The browser suites run on release PRs
into `main` only, each with its own database. Audit currently reports findings without
blocking CI. Failure browser artifacts are retained for 14 days. Exact workflow
settings are authoritative in `.github/workflows/ci.yml` and `release.yml`.

Deployment needs `check` and `sql`, production also needs `e2e`, and both need enabled branch/environment controls. Main also
requires an eligible reviewer approval, resolved conversations, up-to-date checks
and a successful Preview environment deployment; new commits dismiss stale
approvals. See the [development and deployment workflow](development-and-deployment.md)
for environment setup and release sequence. A green check
does not authorize shipping a review-only migration. Local package/build success
also does not prove remote CPU compliance or live OAuth/R2 behavior.

## Troubleshooting

| Symptom                            | Next check                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------- |
| Fixture cases skipped              | Export database/auth values into test process and served Worker            |
| Cards never load                   | Inspect browser writing API response, request origin and Query error state |
| Admin shell loads but data fails   | Inspect session endpoint, allowlist and private API status                 |
| Incorrect connection/content       | Rebuild, restart and check matching runtime local variables                |
| Origin rejected on save/logout     | Match test/public auth origin; do not weaken Origin validation             |
| Proxy connection fails             | Check Compose health, 4444/55432 or isolated overrides                     |
| Port occupied                      | Stop conflicting service or change `E2E_PORT`                              |
| Visible control does nothing       | Check browser errors/hydration and existing readiness helper               |
| No analytics event                 | Check consent setup, dummy-host interception and decoded payload           |
| Only authoring suffix was selected | Its shared post is created by earlier cases; run the full lifecycle        |
| Busy-machine flakes                | Lower workers and inspect traces before changing timeouts                  |

Do not paste secrets, session cookies, preview tokens or draft screenshots into
public issues. Never bypass a security assertion merely to make a suite green.

## Adding tests and known limits

Use colocated unit tests for deterministic logic and handlers. Put actual SQL and
transaction budgets in `test/integration`; place browser/request behavior in `e2e`.
Reuse fixture/session/analytics/hydration helpers, role/label locators and web-first
assertions. Keep fixtures unique and clean up only their rows. Shared writes must
belong to the writes project and be ignored by reads. Do not add production test-login
endpoints or duplicate implementation logic in assertions.

There are no Firefox/WebKit or physical-device projects, no automated screen-reader
review, image baselines, PDF layout diff or performance threshold. Tests do not run
live GitHub OAuth, real PostHog ingestion or a real R2 upload/download flow. Workerd
checks are local: production routing, quotas, CPU and remote cache behavior still
need approved deployment verification. Record commands, runtime, skipped/retried
cases and evidence locations when presenting results.

`npm run db:up` idempotently initializes the local Neon proxy control-plane table
from `config/local-neon.sql`, including on existing local volumes. This is local
Docker setup and is never applied to a remote Neon database.

## Publication and backend measurements

`test/integration/publication.test.ts` uses a Date-only controlled clock and
isolated UUID fixtures to verify public visibility, unavailable series metadata,
view increments, exact publication/cache boundaries and ordinary one-hour cache
reuse. The cache deadline query uses the read's original cutoff, not a later
completion time. An ordinary cold default archive costs two concurrent Neon HTTP
requests (count/page batch plus deadline lookup); a warm hit costs zero. Missing
cache bindings add no deadline query.

Reaction SQL tests exercise the actual ordered Neon HTTP batch, immediate returned
counts, concurrent idempotency/visitor isolation, hidden posts, constraints,
cascades and rollback after a later statement fails. Browser reaction coverage
also creates a loopback-only future fixture to verify SSR/API 404 and RSS/sitemap
revalidation without leaking it publicly. Each test deletes only its own fixture.

Repeatable benchmarks run without environment files or remote resources:

```bash
node --import tsx scripts/benchmark-cache-revisions.mjs
TEST_DATABASE_URL='postgres://indrax:indrax@127.0.0.1:4452/indrax?sslmode=require' \
TEST_DIRECT_DATABASE_URL='postgres://indrax:indrax@127.0.0.1:55442/indrax' \
npx tsx scripts/benchmark-reactions.ts /tmp/reactions.json
```

Use ports for an isolated, migrated local database; do not assume another running
local stack is disposable. The reaction run records warmups, 30 samples per
operation/size, p50/p95, request counts and PostgreSQL plans. Its optional
`REACTION_BENCHMARK_SQL_ONLY=true` pass separates uninstrumented SQL from per-node
EXPLAIN timing overhead. See [reaction results](reaction-benchmark.md),
[D1 call/row results](cache-revision-benchmark.md) and the
[publication/backend spec](publication-backend-efficiency.md). No remote latency,
Neon cold-start or global free-tier capacity guarantee follows from local timings.

## Local workerd diagnostics

A message such as `kj::getCaughtExceptionAsKj() ... disconnected: write():
Broken pipe (os error 32)` is emitted by the local workerd runtime. In its
[Rust/KJ I/O adapter](https://github.com/cloudflare/workerd/blob/main/src/rust/cxx/kj-rs-io/error.rs),
`BrokenPipe`/`EPIPE` is classified as `DISCONNECTED`: the receiving side of a
stream has closed while the runtime is writing. It does not identify the affected
URL, peer, or the reason that peer disconnected.

Browser navigation, aborted fetches and test teardown can close connections.
These are possible explanations, not a confirmed cause for this repository's CI
messages. The error was also observed during the local public browser suite.
Local trace inspection also found Chromium `net::ERR_NETWORK_CHANGED` errors
interrupting JS/CSS asset loads. This is consistent with disconnected client
requests, but does not identify the stream behind the earlier CI message.
Both the local tests and the observed CI run kept serving after the messages; there was no accompanying runtime exit or connection-refused failure.
Keep these logs visible. If requests fail, retain the preceding logs and trace,
check whether Wrangler exited, and correlate the first error with the request
rather than treating later browser timeouts as independent product failures.

Cloudflare also tracks a
[stdout EPIPE report under Playwright](https://github.com/cloudflare/workers-sdk/issues/15202).
That report describes runtime termination while writing captured logs; it is not
evidence that our socket-adapter error has the same cause. Do not redirect logs
or suppress errors as a substitute for establishing which stream failed.

`State not found access_denied` is expected from the login test that deliberately
sends an OAuth callback without state. Better Auth's missing-base-URL warning is
not expected: both the Worker and the session-minting fixture configure their
auth origins, with the fixture using the shared Playwright base URL.

Admin action regression tests (`e2e/admin-post-actions.spec.ts`) use mocked private
APIs and never write real posts. They verify publication confirmations for both
menu actions and form saves, cancellation/error retries, stale-action disabling,
status-based Preview/Visit tabs, preview loading/failure retries, popup refusal,
opener isolation, mobile toolbar scrolling with
Undo/Redo first, and grouped cover preview/URL/alt fields on new/edit forms at
320px and 1280px without server writes before Save.
The real authoring lifecycle separately exercises saved previews, publication,
unpublication and confirmed deletion. Unit checks verify new toolbar markup and
that the public render pipeline preserves underline, heading 4, line breaks and
horizontal rules.

Stack disclosure regressions (`e2e/stack-disclosures.spec.ts`) verify independent
Why toggles, Enter/Space activation and focus, 320px/1280px layouts without
horizontal overflow, reduced-motion transitions and expanded accessibility.
The Stack smoke check keeps its implementation-content assertions and opens the
related disclosure before checking its reason text.

Admin card checks in `e2e/admin-filters.spec.ts` exercise excerpts and configured
full-height left covers at 768px/1280px and full-width top covers at 320px,
with two-line truncation and no horizontal
overflow. Unit checks retain media-origin validation and absent-cover behavior;
query tests verify cover/excerpt summaries without loading article bodies.

Admin list action tests (`e2e/admin-post-list-actions.spec.ts`) use isolated API
fixtures for multiple rows and statuses. They check menu order, private preview
and public visit tabs, publish/archive/delete confirmations and retry behavior,
active-list refresh without dropping filters/page state, and mobile/keyboard use.
The editor action suite also runs when the shared action or status dialog changes.

CI runs the dedicated development hydration configuration in the `runtimes` suite,
between direct analytics and isolated uploads, on a different runner from the
production browser suite. Both run on release PRs into `main` only. CI also runs `writes` with `--no-deps`: each suite has its
own database, so it need not wait for `reads`. Keep the dependency for local runs,
which share one database. Final shipping verification
uses a fresh local database, applies all migrations and seeds repository fixtures
before running SQL integration and the full production browser suite.

Hero and admin navigation regressions verify personal/PDF controls left of social
links and a 24–32px role heading on both public profile pages. Fixture-based admin
checks cover distinct action icons, cover links to `/admin/posts/edit/:id`, legacy
editor redirects, and the Public menu’s Resume/Writing/Stack destinations with
keyboard focus restoration at 320px and 1280px. The posts layout checks switch
between cards and the table, persist the choice across reloads, sort through the
server from table headers by pointer and keyboard (resetting to page one and
keeping other criteria), keep row actions, scroll a 390px table inside its own
region without page overflow while only the checkbox column stays pinned, and scan the table with axe in both themes. The unauthenticated session check
asserts the Worker’s exact 503 error when auth is unconfigured, or an empty session
with 200 when configured. These checks do not require real private writes.

## Analytics transport coverage

The default browser suite explicitly builds `ANALYTICS_TRANSPORT=worker` and retains
the gateway/Workerd quota and SDK integration coverage. Run
`npm run test:e2e:analytics-direct` separately to build direct mode on port 3226
with public fixture credentials. This checks real SDK consent, pageviews, clicks,
withdrawal/regrant, replay/performance scripts and the selected regional CSP, with
no `/analytics` requests. All third-party requests are intercepted. Direct artifacts
are in `test-results-analytics-direct/`. Run the suites sequentially: both build to
the same application output. Rebuild for your intended transport after testing.
Unit tests cover configuration validation, secret exclusion, both SDK transports,
nested replay redaction and CSP host restrictions, including disabled mode.

## Workers Previews deployment coverage

`npm run build:production` and `npm run build:staging` compile explicit target
origins into both frontends. Validate each generated configuration with
`scripts/assert-deploy-target.mjs` for the matching target. These builds and local
Workerd preview do not deploy a remote Cloudflare Preview. Tests for the staging
maintenance handler must cover production/disabled 404, incorrect credentials,
method/JSON/body/Origin constraints, absent database/media, cleanup failure and
successful awaited execution. Use disposable SQL/R2 fixtures for eligibility and
attachment preservation; never invoke production cleanup as a test.

Live staging acceptance is a separate rollout step: verify HTTPS and canonical
origins, a real staging OAuth round trip, authoring/upload flows, data isolation,
noindex and authenticated cleanup on `develop.previews.indrax.uk`. Production Cron
continues to run hourly; Preview cleanup runs after deploy or manual dispatch.
CI always selects the named Preview for develop; there is no legacy fallback.
Manual maintenance uses `preview-maintenance.yml` with the full current
successful develop SHA in `expected_sha`; its `deployment: false` environment
access preserves the release deployment history. A 200 cleanup response proves
one bounded invocation completed, not that every pending record was drained. Record skipped live checks explicitly; a green local suite does not prove
Preview TLS, OAuth credentials or the remote Neon secret's target. See the
[migration specification](workers-previews-migration-spec.md) for acceptance.

Client preference regressions are covered by `lib/client-preference.test.ts`,
`lib/theme.test.ts`, `features/writing/utils/admin-posts-view.test.ts`, and
`e2e/client-preferences.spec.ts`. These require no database or authenticated session:
exercise real second-tab consent changes, blocked storage theme choices, system
color scheme changes and persisted theme reloads. The preference contract is in
`docs/specs/client-preference-state.md`.

## Admin Zustand and bulk actions

The [admin state specification](specs/admin-zustand-selection.md) defines display
preference compatibility, navigation/drawer lifecycle and current-page selection
for bulk Publish, Draft and Archive. A compact floating bottom bar appears after selecting a post.
It provides select-all, a selected count, clear and an upward-opening actions menu. The menu reuses
Base UI keyboard navigation and offers Publish, Draft and Archive with explicit confirmation.
Escape and confirmation cancellation return focus to the menu trigger; clearing or completing
selection returns focus to a post checkbox. Results remain visible after the bar closes.
The bar and popovers share a blurred glass surface without a drop shadow: 25% black with dark text in light mode and 25% white
with light text in dark mode. Content remains visible through
the tint with a soft 8px backdrop blur. Post actions (cards/table/editor) and admin Public
menus reuse this surface and shared highlighted-item styling; browser checks scan the post
and navigation menus in both themes. The surface has an opaque
forced-colors fallback. The bar respects the mobile safe area, reserves bottom scroll space and reveals focused controls
that would otherwise be obscured. Tests cover its viewport bounds, scrolling, menu keyboard
navigation and footer focus at 320px and 1280px. The reserved bottom space belongs to the
opaque admin shell rather than the patterned body, and footer captures verify the grid cannot
appear below the admin footer while selection is active.
Card checkboxes share a footer row with tags, aligned at the right. Tests cover single, wrapped,
expanded and missing tags at mobile and desktop widths without overlap or horizontal overflow.
Edit lives inside each post action menu in cards and tables; titles and covers remain edit links. Only the checkbox table column stays pinned;
the title and remaining columns scroll horizontally.
The shared native Checkbox uses square theme-token borders and checked/mixed indicators;
browser checks cover both themes, keyboard selection, 44px label targets and native rendering
in forced-colors mode.
Store and orchestration tests exercise isolated state, stale-ID pruning, partial outcomes,
retries and authorization
expiry. Browser tests use intercepted private APIs to check cards/table selection,
confirmation (including background refreshes that may narrow but never expand approved targets),
keyboard focus visibility beneath pinned columns, URL/page resets and failure recovery without
changing database fixtures. These tests complement the existing real authoring
and session suites; fixture-dependent skips must still be reported.

## Icon navigation and dashboard actions

`admin-dashboard-navigation.spec.ts` covers icon-only public/admin top navigation with accessible
names, hover titles and 44px targets at mobile and desktop widths in both themes. Dropdown triggers
use a purpose icon without a chevron. The mobile navigation drawer keeps labelled destinations.
Dashboard post-total cards link to all/published/draft/archived archive views. The complete writing
card opens the latest draft, or creates a new post when none exists. Clickable dashboard cards have
no resting shadow. On hover only the foreground face lifts 4px up/left; the shadow and native-link
hit area stay anchored to the original bounds, preventing hover flicker. Reduced-motion mode uses
stationary ring feedback. Informational service cards stay flat. Browser checks verify filter navigation, writing destinations, hover feedback, layout and axe.

Post-list browser checks also verify action placement inside the Title cell, open-only trigger borders, shadowless
confirmation dialogs and shared button hover lift/reset in both themes. Reduced-motion checks ensure
buttons remain stationary without a shadow; dialog axe checks cover the confirmation controls.
Navigation regressions cover hover without underlines for top navigation and breadcrumbs.

Shared interaction coverage verifies pointer-down geometry for dashboard cards, confirmation buttons,
public writing cards and public carousel controls. Public cards must still reach their article after
release; reduced-motion controls stay stationary. Informational resume cards retain their existing
focus and scroll behavior.

Public-surface browser checks distinguish static information cards from clickable writing cards.
They cover hero/social/repository controls, Stack disclosures, article code-copy controls, filled
current-nav icons, light/dark mobile/desktop views and reduced motion. Home writing-rail checks verify
8px vertical clearance and that the raised card remains inside its clipping region.

About Me checks cover mobile/desktop light/dark header hide/reveal within the sheet scroll root,
stationary top-right Close hit targets, no footer action, Escape/icon dismissal, focus restoration,
reopening, reduced motion, and unchanged window scrolling. Navigation checks verify 20px filled
active glyphs inside the existing 44px controls.

Standard action hover checks compare both foreground and background across ghost icon buttons,
Stack disclosures and resource links, verify contrast of at least 4.5:1 in both themes, and ensure
colors reset after the pointer leaves. Variant fixtures cover the same contract in both bundles.

Browser geometry assertions verify CSS hit-target minimums exactly, while allowing only 0.001px
floating-point serialization noise in transformed rectangles. Carousel comparisons wait for the
Home rail to reach its gutter before recording width, and compare each resume rail against its own
navigation gutter; the existing 1px layout tolerance is unchanged.
