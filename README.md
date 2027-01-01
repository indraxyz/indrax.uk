# Indra Cahya Edytya — portfolio and writing

Personal home page, resume, writing archive, and single-author admin built with
React Router **8.5.5**, React, TypeScript, and Tailwind CSS v4 on Cloudflare Workers.
The public site uses Framework Mode; the admin is an independent CSR application.

## Rendering and data

| Area                                 | Rendering                                             | Data                                                          |
| ------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| Home, resume, tech stack             | SSR for SEO and initial content                       | Static feature data; recent writing cards load in the browser |
| Writing archive and series           | Public page shell; cards/results use CSR              | Writing API with TanStack Query                               |
| Published writing detail             | SSR with metadata, Article JSON-LD and sanitized HTML | Public-only database reads and revision cache                 |
| Admin dashboard, list, editor, login | Independent static CSR bundle; no React SSR           | Authenticated backend APIs                                    |
| Shared draft preview                 | CSR page with signed preview API                      | Uncached sanitized article DTO after signature verification   |
| RSS, sitemap, robots, social images  | Resource endpoints                                    | Public-only reads and server image rendering                  |

TanStack Query owns client loading/error/cache state and mutation invalidation.
Ky is the same-origin HTTP transport; requests use native Fetch underneath.
Browser validation provides feedback; API/data-layer validation and authorization
remain mandatory. Moving an editor into the browser does not make a save CPU-free.

## Stack and features

- React Router Framework Mode with Vite and the Cloudflare Vite plugin; separate
  Vite admin bundle and React Router browser routing.
- TanStack Query and Ky for writing cards, archive results, and admin data; TanStack Table
  for the admin posts table. Zustand owns admin display preferences, coordinated
  menus and current-page bulk selection; API data stays in TanStack Query.
- Neon Postgres over HTTP and Drizzle ORM; batched post/tag writes.
  See [Neon environment setup](docs/neon-environments.md) for branch separation,
  runtime permissions, migration connections, and recovery preparation.
- Better Auth with GitHub OAuth, immutable numeric-ID allowlist, database sessions,
  idle/absolute expiry and private API guards.
- Tiptap authoring with resizable images, YouTube embeds and block alignment;
  published articles use the sanitized content pipeline with lazy Shiki highlighting.
- Existing Cloudflare KV/D1 resources cache public data and article revisions;
  private admin and preview responses always use `Cache-Control: no-store`.
- Optional R2 cover and inline article image uploads, verified server-side, and consent-gated
  PostHog analytics.
  The [analytics gateway](docs/posthog-gateway.md) keeps the ingestion token server-side
  and caps event/replay forwarding through shared D1 counters.
- Shared accessible components, theme controls, print-friendly resume, lazy
  browser PDF download, contents navigation and code-copy controls.

Legacy `/blog/*`, `/blog/tag/*`, and `/rss.xml` links redirect to the corresponding
writing URLs. Search, tags, sort, publication dates and read durations share the
`/writing` archive; the right-hand filter sheet applies changes together with the same concise copy as admin.
The standalone `/writing/search` and `/writing/tags/:tag` routes are removed;
use query-based archive URLs. `/blog/search` and `/blog/tag/:tag` redirect directly
to the unified archive. The admin Posts page shares these controls, adds status filtering,
and defaults to Recently updated; all private filtering, sorting and pagination run on
the authenticated backend. Posts can be shown as cards or as a sortable table; the
choice is remembered per browser. Profile/article social cards and structured data remain server-generated.

Writing tags expand from two badges, published articles offer link copying and
anonymous emoji reactions, and admin refresh controls sync data without a page
reload. Valid changed drafts autosave every minute; published and archived edits
require manual Save. Reactions require the `0008_post_reactions` migration before
deployment. See [the interaction specification](docs/specs/writing-interactions-and-authoring.md).

## Structure

```text
app/                                 React Router root, entry points, route configuration
app/routes/                          Public route modules, SEO loaders and colocated tests
admin/                               Independent CSR entry and admin route composition
admin/routes/{auth,dashboard,posts}/  Route modules grouped by admin area
admin/layouts/                       Protected route layout and session lifecycle
admin/auth/                          Shared session context and hook
admin/components/{auth,layout,feedback}/ Common admin UI grouped by responsibility
workers/app.ts                       Worker dispatcher: assets, APIs, resources, public SSR
features/writing/api/                Client transport contracts and backend API handler
features/writing/data/*.server.ts    Public reads, guarded admin reads and atomic mutations
features/writing/components/         Writing cards, discovery controls and article UI
features/writing/components/admin/   Editor and post-management domain UI
features/{home,resume}/               Profile data, compositions, PDF and social cards
components/layout/public-shell.tsx   Shared public layout
components/ui/                       Shared UI primitives and variants
config/site.ts                       Global SITE_URL, SITE_HOST, absoluteUrl and SOCIAL_LINKS
lib/runtime.server.ts                AsyncLocalStorage request/environment context
lib/cache.server.ts                  Public KV cache with D1 revision invalidation
lib/auth-guard.server.ts             Per-request author verification
lib/resources.server.ts              Uploads, feed, metadata and image resource dispatch
lib/db/index.server.ts               Server-only database client
lib/db/                              Drizzle schema, fixtures and local environment
config/                              Build metadata, dev middleware and environment configuration
scripts/                             Build assembly, preview runner and colocated tooling tests
scripts/preview-env.test.ts          Preview environment verification beside its implementation
test/integration/                    Real SQL/transaction/request-budget coverage
e2e/                                 Playwright browser and HTTP coverage
```

See [architecture](ARCHITECTURE.md), [migration decisions](docs/react-router-migration.md),
[testing](docs/testing.md), [database structure and relations](docs/database-structure.md),
and [Worker CPU/cache guidance](docs/worker-cpu-optimization.md).
For folder ownership, the role of Workers, Cloudflare tooling, `.env.local`,
database URLs and OAuth origins, read the
[project structure and environment guide](docs/project-structure-and-environment.md).
For D1/KV responsibilities, local file locations, inspection commands and deployed
Worker setup, read the [D1 and KV cache guide](docs/d1-kv-cache.md).

## Local development

Use Node **22.22 or newer**; CI uses Node 24. npm is the package manager.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

The development command serves public SSR through Vite and watches an independent
admin browser build in `public/admin/` (generated and ignored). To open it through a local
HTTPS proxy such as `https://indrax.uk.test`, set `DEV_PUBLIC_URL`, `DEV_HOST` and
`DEV_PORT` in `.env.local` (see `.env.example`); `npm run dev` then listens there,
allows that hostname and prints it as the public URL. Production-equivalent preview
builds both public SSR and the independent admin and runs them in Workerd:

```bash
npm run preview
```

During development, a Vite middleware reads generated admin assets directly from
disk so new chunk filenames remain available after watched rebuilds. Admin HTML
and authentication still pass through the Worker. Production serves the assembled
assets through the normal `ASSETS` binding.

Use `.env.local` as the shared local configuration for Vite, Worker bindings,
database tooling and preview. Copy `.env.example` and fill in the settings you need.
Cloudflare loads this file natively during development; remove legacy `.dev.vars`
files after migrating their values because they take precedence over dotenv files.
Local preview uses local
KV/D1 and does not provision remote resources. Public environment variables are
compiled by Vite; changing them requires rebuilding both bundles.

Put `DATABASE_URL`,
`BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and
`ALLOWED_GITHUB_ID` in `.env.local`. Keep `DIRECT_DATABASE_URL` there for Drizzle's
direct PostgreSQL connection; the Worker and seed use the HTTP `DATABASE_URL`. If the
login page says “Author access is unavailable,” check that these settings are
present there. Keep the browser host and port, `BETTER_AUTH_URL`, and the GitHub
OAuth callback `<origin>/api/auth/callback/github` consistent; `localhost` and
`127.0.0.1` are different origins.

For local development auth, set `BETTER_AUTH_URL` to the Vite browser origin.
Preview explicitly reads the root `.env.local` even though its Worker configuration
lives in `build/server`. It uses `http://127.0.0.1:<port>` for auth by default,
including custom ports; export `BETTER_AUTH_URL` to override it. Exported runtime
settings also override `.env.local`, so CI and browser tests use their isolated
database/auth fixtures. Overrides are written only to a protected temporary file
outside the build and removed when preview exits. Remote auth uses the deployed
HTTPS origin. The preview runner preserves the loopback request origin so production
routes cannot rewrite local auth/CSRF headers.

The final build step removes the local secret file generated by Cloudflare's Vite
plugin. Preview reads `.env.local` directly, so this copy is not needed in build
artifacts.

Vite embeds only `SITE_URL`, `SITE_UPDATED_AT`, `MEDIA_ORIGIN`, and
`ANALYTICS_ENABLED`, `ANALYTICS_TRANSPORT`, `POSTHOG_PUBLIC_KEY` and `POSTHOG_PUBLIC_HOST`
through an explicit allowlist. Only the explicitly public project key is embedded
for direct analytics; database URLs, runtime project tokens and OAuth secrets stay server-only.

| Setting                                                         | Purpose                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------- |
| `SITE_URL`                                                      | Canonical origin; defaults to `https://indrax.uk`           |
| `SITE_UPDATED_AT`                                               | Optional `YYYY-MM-DD` override; otherwise Git revision date |
| `ANALYTICS_ENABLED`                                             | Build-time flag for consent-gated analytics                 |
| `ANALYTICS_TRANSPORT`                                           | Build-time `worker` (default) or `direct`                   |
| `POSTHOG_PUBLIC_KEY`, `POSTHOG_PUBLIC_HOST`                     | Public build values used only for direct analytics          |
| `POSTHOG_PROJECT_TOKEN`, `POSTHOG_HOST`                         | Runtime-only ingestion credential and regional upstream     |
| `MEDIA_ORIGIN`                                                  | HTTPS origin allowed for cover images                       |
| `DATABASE_URL`                                                  | Server-only Neon HTTP connection; absent is supported       |
| `DIRECT_DATABASE_URL`                                           | Plain Postgres connection for migration tooling             |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`                         | Server session/preview signing and callback origin          |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ALLOWED_GITHUB_ID` | GitHub single-author authentication                         |
| `MEDIA_BUCKET` (Wrangler binding)                               | Environment-specific R2 Standard storage; no S3 credentials |

When upgrading from the previous variable names, remove the Next.js public prefix
from local environment keys and GitHub `Preview`/`Production` build variables.
CI reads `ANALYTICS_ENABLED`, `MEDIA_ORIGIN` and the optional analytics transport/public
key settings; preserve existing values when switching transport.
The next Worker deployment applies `SITE_URL` and `MEDIA_ORIGIN` from Wrangler.
Keep the current runtime bindings until that deployment.

Without a database, static profile pages remain available and public writing
lists are empty. Without auth configuration, signing in is unavailable and
private operations remain closed. The admin shell alone never grants access.

R2 setup, free-tier limits and verification are documented in [R2 uploads](docs/r2-uploads.md).

### Local database and author configuration

```bash
npm run db:up
npm run db:migrate
npm run db:seed
npm run db:studio
```

Compose exposes the Neon-compatible HTTP proxy on `4444` and plain Postgres on
`55432`. Use the example local URLs from `.env.example`; this preserves the same
HTTP driver in local and deployed Workers. The seed is idempotent by fixture slug
and does not erase unrelated posts. Use disposable databases for integration and
browser tests.

Create a GitHub OAuth App with `<origin>/api/auth/callback/github`, configure its
client credentials and your **numeric GitHub ID**, and generate the signing secret
with `openssl rand -base64 32`. Apply migrations before login. Set `BETTER_AUTH_URL`
to the matching origin. Account linking is disabled; allowlist/session checks run
on each private request.

## Checks and testing

```bash
npm run check
TEST_DATABASE_URL='<isolated-loopback-HTTP-URL>' npm run test:integration
npm run test:e2e
npx playwright show-report
```

`check` covers format, lint, Wrangler binding/React Router route type generation, TypeScript and
unit tests. Integration tests require an explicit loopback database and check
actual SQL round trips and rollback. Playwright builds the production application
and serves it through Wrangler/Workerd, with read cases before write cases.
Fixture-dependent tests may skip without local database/auth configuration.
See [the test guide](docs/testing.md) for setup, reports and coverage limits.

For 25 additional local writing samples, run the seed with an explicit local URL:

```bash
DATABASE_URL='postgres://indrax:indrax@127.0.0.1:4444/indrax?sslmode=require' npm run db:seed -- --pagination
```

The optional samples are idempotent and restricted to loopback databases. Browse
`/writing?tag=pagination-demo` or `/writing?q=pagination%20demo` for
10 / 10 / 5 results. The archive also includes the two original published fixtures,
giving 10 / 10 / 7 results. Configure `DATABASE_URL` in `.env.local` to use this
database for the Worker and seed. See [release preparation and optimization proposals](docs/public-site-release.md).

## Delivery

See [development and deployment workflow](docs/development-and-deployment.md) for
feature PRs, staging promotion, required release review and production verification.

GitHub Actions is the deployment owner. Both quality jobs must pass; deployment
runs only on enabled pushes to `develop`/`main`. Cloudflare Workers Builds gives every
other branch a [pull request Preview](docs/development-and-deployment.md#pull-request-previews)
and deploys neither target. Deployments have two targets:

| Branch    | GitHub environment | Target                                 | Domain                       |
| --------- | ------------------ | -------------------------------------- | ---------------------------- |
| `develop` | Preview            | Named `develop` Preview under `indrax` | `develop.previews.indrax.uk` |
| `main`    | Production         | `indrax` Worker                        | `indrax.uk`, `www.indrax.uk` |

`CLOUDFLARE_DEPLOY_ENABLED=true` enables deployment. Develop always targets the
named Preview; there is no legacy Worker fallback or cutover variable. Prepare
Preview DNS/TLS, runtime secrets, staging OAuth and the maintenance token before
enabling deployments. This job gate must be a repository or organization variable.
See the [complete migration specification](docs/workers-previews-migration-spec.md).

`npm run build:production` and `npm run build:staging` build both frontends with
explicit target origins. Deployment uses the generated Worker configuration and
assembled assets, with assertions for parent Worker, routes/Preview flags, origins,
KV/D1/R2, rate-limit namespaces and cleanup capability. `npm run preview` runs locally in Workerd.

Deploy commands change remote traffic and require a release decision:

```bash
npm run deploy:staging # named develop Preview under indrax
npm run deploy         # production
```

Each GitHub environment supplies `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and
public build variables. Runtime secrets belong separately to production and the
named Preview. Base secrets initialize new Previews; rotate the existing Preview's
secrets explicitly. No local environment files or fixture credentials are uploaded.
Staging continues to use existing dev Neon, KV, D1 and R2 resources. Both site and
media are public, with application GitHub authentication for author operations and
noindex on staging. See [authentication](docs/cloudflare-access.md).

Production keeps its hourly cleanup Cron. Previews use the same cleanup function
through a protected test route invoked after deployment or by manual maintenance;
there is no hourly Preview schedule. Deployment and maintenance share the `cloudflare-indrax`
concurrency group. The [manual maintenance workflow](.github/workflows/preview-maintenance.yml)
requires the full current successful develop SHA and verifies GitHub deployment
evidence before calling cleanup; it creates no replacement deployment record. Retire the old dev Worker only after acceptance and a
successful release cycle, preserving the resources now used by the Preview.

The deploy job prepares `analytics_quota` and `analytics_replay_sessions` in the
matching `APP_D1` before deploying, preserving existing counters. New environments
also need the cache `revalidations` table initialized. PostgreSQL migrations remain
a reviewed release step; CI migration/seeding targets only its throwaway local
database.
Repository checks cannot prove runtime secrets, database isolation, environment
protection rules or the Workers Builds commands; verify those in the target
account before a production release.

Promote current `develop` through a release PR into `main`. Main requires
resolved review conversations, GitHub Actions `check`/`sql`/`e2e` checks and a verified
staging deployment (`release-provenance`), for everyone including administrators, and
blocks force pushes and deletion. Production deploys only a merge commit whose content
browser tests and staging have verified. The owner reviews the release before merging; merging
triggers the Production pipeline. These controls are GitHub repository settings. To undo a
release, see [Roll back production](docs/development-and-deployment.md#roll-back-production).

Invocation logs redact URL query strings to protect OAuth codes and preview tokens.
Automatic HTTP traces are disabled because PostHog configuration URLs contain the
server ingestion token in their path; see [analytics gateway](docs/posthog-gateway.md).
Inspect CPU time separately from wall time in Observability. No local test or
framework migration guarantees that every request fits Workers Free's CPU budget.

## Customization

Resume data and project evidence live under `features/resume/data/`; verify stack
claims against [portfolio source evidence](docs/portfolio-sources.md). Shared styles
live in `app/globals.css`, UI primitives in `components/ui`, and feature composition
stays beside its data. The revision date comes from Git metadata unless overridden.

Author: [Indra Cahya Edytya](https://github.com/indraxyz).
