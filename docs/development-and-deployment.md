# Development and deployment workflow

## Local development and pull requests

Use Node 22.22+ (CI uses Node 24), npm and the committed lockfile. Run `npm ci`,
copy `.env.example` to `.env.local`, and start `npm run dev`. Public routes use
React Router Framework Mode SSR; admin is an independent Vite CSR bundle. Both
share the Worker and authenticated backend APIs. Use existing feature modules,
components and validation rather than adding a second frontend or API pipeline.

The root `.env.local` configures both local targets, database tooling and preview.
Vite exposes only `SITE_URL`, `MEDIA_ORIGIN`, `ANALYTICS_ENABLED`, `SITE_UPDATED_AT`,
`ANALYTICS_TRANSPORT`, `POSTHOG_PUBLIC_KEY` and `POSTHOG_PUBLIC_HOST` through an
explicit browser allowlist. Runtime secrets stay server-only. Public settings require rebuilding both bundles. Wrangler defines
`CACHE_KV`, `APP_D1` and `MEDIA_BUCKET`; environment-specific resource IDs keep
staging and production isolated. Binding aliases are independent of the existing
resource names and their data.

Create a feature branch from current `develop`, keep docs and tests beside the
changed behavior, and open a PR into `develop`. Run `npm run check` and relevant
integration/browser coverage before review. Use the disposable loopback database
and fixture sessions described in [testing](testing.md); local tests never need
production OAuth, database or ingestion credentials. `npm run preview` builds and runs through Workerd without deploying remotely.

GitHub Actions runs these jobs:

| Job                  | Runs on                                  | Required coverage                                                                                                                                |
| -------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `check`              | Every PR, and pushes to `develop`/`main` | Formatting, lint, generated binding/route types, TypeScript, unit tests, production and staging Preview builds with deployment-target validation |
| `sql`                | Every PR, and pushes to `develop`/`main` | SQL integration against a disposable migrated and seeded database, skipped as below                                                              |
| `e2e`                | PRs into `main`                          | Chromium browser/HTTP tests, direct analytics, development hydration and isolated local R2 upload coverage                                       |
| `release-provenance` | PRs into `main`                          | The source is this repository's `develop`, and staging has verified that exact revision                                                          |

The browser suites run on release PRs only, to save runner time. A PR into `develop`
therefore merges and reaches staging without them: run the specs near your change
locally first (see [testing](testing.md)). A failure found on the release PR is fixed
through a new PR into `develop`. Every push to `develop` while a release PR is open
runs the suites again, so open it when the release is ready.

`e2e` is the combined result of the `e2e-suite` matrix in
[`release.yml`](../.github/workflows/release.yml): three shards of the browser `reads`
project, `writes` and `runtimes`. They run at the same time, each with its own runner,
database and build. Branch rules and production deploys look for `e2e` only, so suites
can be added or resharded without changing repository settings. Actions are pinned to
commit SHAs; Dependabot updates the SHA and its version comment together.

On a PR into `develop`, `sql` passes without running when every changed file is one its
tests never load: `admin/`, `app/`, `components/`, `docs/`, `e2e/`, `public/`, and any
`.css`, `.md` or `.tsx` file. Update that list in `ci.yml` if an integration test starts
to import one of them.

`dependency-review` runs on PRs only and fails when the PR itself introduces a
dependency version with a high or critical advisory. It is skipped if the repository
is private, where GitHub charges for it. `npm audit` in `check` covers
the whole lockfile and only warns. Quality jobs cancel superseded
runs. Test output, skips and retries determine what was verified; a green local
subset does not establish live OAuth, remote uploads or production readiness.

Dependency updates follow the same staging path. The
[Dependabot configuration](../.github/dependabot.yml) targets `develop` for routine
updates. React Router's runtime and dev packages share one group because they must
move together, and `posthog-js` has its own so an analytics regression does not hold
back other updates. GitHub raises security updates against the default branch
whatever `target-branch` says: retarget those PRs to `develop`, recheck the diff,
and promote through the develop-to-main release PR.

TypeScript 7 is held back by an `ignore` rule there until `typescript-eslint` supports
it. Dependabot reads its configuration from the default branch, so a change to that
file takes effect only once it is released to `main`.

Versions in `overrides` (`package.json`) are not raised by Dependabot. Recheck them
when an advisory names one: a stale pin can hold a dependency on a vulnerable version.

## Branches and deployment ownership

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) owns staging and
production. Cloudflare Workers Builds serves [pull request Previews](#pull-request-previews)
only, and does nothing for these two branches.

| Push branch | GitHub environment | Target                                 | Domain                       |
| ----------- | ------------------ | -------------------------------------- | ---------------------------- |
| `develop`   | `Preview`          | Named `develop` Preview under `indrax` | `develop.previews.indrax.uk` |
| `main`      | `Production`       | Worker `indrax`                        | `indrax.uk`, `www.indrax.uk` |

Develop always deploys the named Preview. There is no legacy Worker fallback or
cutover variable. The cutover was verified on 2026-11-07, including real GitHub
OAuth login. The retained old Worker has its Cron paused and is outside this
repository's deployment configuration. Production keeps its hourly Cron.
Staging retains its existing isolated Neon, KV, D1 and R2 resources; their legacy
resource names do not select or deploy a Worker. See the
[migration specification](workers-previews-migration-spec.md).

Before changing anything remote, the deploy job makes two checks:

- **Release evidence** (`main` only, `scripts/verify-release.mjs`): the commit is a
  two-parent merge, its content is identical to the merged `develop` revision, and the
  latest staging deployment and the latest `e2e` run of that revision succeeded. Squash, rebase and direct
  pushes do not deploy. A staging deployment that succeeded and was then replaced by
  a newer one still counts; a failed rerun does not.
- **Migrations** (`scripts/verify-migrations.mjs`): every migration in the revision is
  applied to the target database with the same SQL. It reads history in a read-only
  transaction and never migrates. It needs the `MIGRATION_CHECK_DATABASE_URL` secret
  in each GitHub environment, and stops the deploy when that is missing.

Use a separate database login for that secret, limited to reading migration history.
Run this on each database with its own password, then store the direct (not pooled)
connection string for the login as the secret:

```sql
create role migration_check login password '<generated>';
grant usage on schema drizzle to migration_check;
grant select on drizzle.__drizzle_migrations to migration_check;
```

Deployment runs only after `check` and `sql` pass and the repository/organization
variable `CLOUDFLARE_DEPLOY_ENABLED` equals `true`. An environment-scoped copy
cannot enable this job condition. Each GitHub environment supplies its own
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ANALYTICS_ENABLED` and
`MEDIA_ORIGIN`. Optional `ANALYTICS_TRANSPORT=direct` uses the public build variables
`POSTHOG_PUBLIC_KEY` and `POSTHOG_PUBLIC_HOST`; unset transport defaults to `worker`.
Runtime database, auth and PostHog secrets belong to the matching Worker or named
Preview; CI does not upload local environment files or test fixture secrets.
Preview Base secrets seed newly created Previews. Updating a Base secret does not
update the existing `develop` Preview: rotate its secret explicitly as well.

The dashboard's **Previews Base** tab is a template, not the deployed `develop`
Preview's complete configuration. Its empty bindings list does not mean the named
Preview lacks bindings: Wrangler supplies preview variables and isolated KV, D1,
R2 and rate-limit bindings from the `previews` block. Inspect the individual
`develop` Preview and its deployment evidence when checking active configuration.
Production-only analytics secrets and Preview-only maintenance secrets may differ;
database and OAuth credentials must belong to their matching environment.

In Worker mode, the deploy job initializes `analytics_quota` and `analytics_replay_sessions` in
the matching `APP_D1` using `scripts/prepare-deployment-d1.mjs` and
`config/analytics-quota.sql` before building and
deploying. Existing counters are preserved. Its token needs D1 write permission
alongside Worker/route and KV permissions. Newly provisioned D1 databases also
need the `revalidations` table as a reviewed operator step; see
[D1/KV preparation](d1-kv-cache.md#preparing-remote-d1).

Apply pending PostgreSQL migrations to the matching environment before its Worker
deployment, including before a develop merge that triggers Preview deployment.
Cover removal/deletion requires `0006_cover_cleanup`; tracked uploads and scheduled expiry
also require `0007_media_upload_lifecycle`, including its attachment-transition trigger.
CI fixture migration prepares
only the disposable test database; it does not migrate deployed Neon branches.

`npm run build:production` and `npm run build:staging` select explicit public
build targets for both public SSR and admin bundles. Staging uses
`https://develop.previews.indrax.uk` and `https://dev-media.indrax.uk`; production
uses its production origins. The target guard rejects conflicting origins and
validates generated parent Worker, domains and Preview flags, bindings, rate-limit
namespaces and cleanup capability before upload.

`npm run deploy:staging` builds and publishes the named `develop` Preview under
`indrax`. `npm run deploy` builds and publishes production. Both change remote
traffic. `npm run preview` runs locally in Workerd and does not create Cloudflare
Previews. Named Wrangler environments and the retired `dev` target are rejected.

Production, Preview deployment and manual maintenance jobs share the
non-cancelling `cloudflare-indrax` concurrency group. Before deployment, CI refuses
a revision that no longer matches its branch head. Post-deployment
security checks use the actual validated target origin. A successful staging job
also verifies the protected cleanup route and records its revision and Preview
URLs for release evidence. `scripts/deploy-staging.mjs` reads Wrangler's versioned
JSONL output and writes only allowlisted public metadata to
`build/staging-deployment.json`: parent Worker, Preview name, commit SHA, Preview
and deployment IDs, stable URL and unique deployment URL. CI archives that record
whenever the staging upload step succeeds, including if a later security,
analytics or cleanup check fails. This retains the active candidate's identity
for recovery. The record and upload summary do not prove that verification
succeeded; release evidence requires the whole deployment job to succeed.

In Worker mode, when `ANALYTICS_ENABLED=true`, `scripts/verify-analytics.mjs` also checks the live
analytics gateway's JSON and JavaScript configuration transports against PostHog.
It also checks the installed SDK's performance/dead-click scripts with JavaScript
responses, so a missing asset allowlist entry fails the deployment verification.
Each analytics endpoint has a 15-second timeout covering the request and config
body read. Timeouts and recognized transient connection failures receive up to
three attempts with one- and two-second backoff. Retries repeat only the failed
endpoint and log its public URL and attempt; HTTP errors, invalid MIME types and
invalid configuration fail immediately. A persistent transport failure still
fails CI with the endpoint and reason instead of an unlabelled exception.
It creates no synthetic events; verify consented browser event delivery in the
matching PostHog project separately. See [analytics setup](posthog-gateway.md).
A failed smoke step can follow an already active Worker deployment: inspect the
live version and failure before retrying or choosing rollback.

## Pull request Previews

Every other branch gets its own Preview at `https://<branch>.previews.indrax.uk`, built
by Cloudflare Workers Builds so that it uses no GitHub Actions minutes. Cloudflare posts
the build result on the pull request without the address, so `preview-link.yml` comments
with it once, when the pull request opens. `feat/card` becomes `feat-card`; names over 50
characters are cut and end in a hash. Branches that differ only in punctuation or case
share one.

- `scripts/cloudflare-preview.mjs` exits without deploying for `main` and `develop`.
  Names that would take a staging or production address are refused. Dependabot branches
  get no Preview, so unread dependency code never receives its secrets.
- A Preview uses staging's database, D1, R2 and KV, so an edit, upload or reaction made
  there changes staging. Cached pages are kept per site address.
- A branch with a migration that staging lacks stops before it builds. Merge it first.
- It is public and sends `noindex`. Only the allowed GitHub account can sign in.
- Sign in at the branch address. Cloudflare also gives every build its own
  `<hash>.previews.indrax.uk` address, where sign-in stops with "Invalid origin".
- It does not wait for the GitHub checks, and a failed Preview does not block a merge.
- The staging deploy deletes Previews of closed pull requests whose branch is gone.
  Remove any other with `npx wrangler preview delete --name <preview>`.

### Connect Cloudflare Workers Builds

Do this only after the scripts are on `main`. Connected earlier, Cloudflare would build
`main` with commands that do not exist there, or deploy it with its default ones.

1. Create a **separate** GitHub OAuth App for pull request Previews. Set the callback to
   `https://previews.indrax.uk/api/auth/callback/github` and turn on wildcard matching
   for it, so each branch's subdomain is accepted. Leave the staging and production Apps
   on exact callbacks.
2. In the Previews Base settings of the `indrax` Worker, set these **runtime** secrets.
   New Previews copy them once; change an existing one with
   `wrangler preview secret put <NAME> --name <preview>`.

   | Secret                                     | Value                                             |
   | ------------------------------------------ | ------------------------------------------------- |
   | `DATABASE_URL`                             | Staging's pooled connection string                |
   | `BETTER_AUTH_SECRET`                       | A new random value, not staging's or production's |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | The App from step 1                               |
   | `ALLOWED_GITHUB_ID`                        | Your numeric GitHub ID                            |

   Never put production values or `PREVIEW_MAINTENANCE_TOKEN` there.

3. In the Worker's build settings, enter the commands **before** the first build:

   | Setting                            | Value                       |
   | ---------------------------------- | --------------------------- |
   | Production branch                  | `main`                      |
   | Builds for non-production branches | On                          |
   | Build command                      | `npm run cloudflare:build`  |
   | Deploy command                     | `npm run cloudflare:deploy` |
   | Version command                    | `npm run cloudflare:deploy` |

   Cloudflare's documentation calls the last one "Preview command".

   Add the build variable `NODE_VERSION=24`, and for Previews the build secret
   `MIGRATION_CHECK_DATABASE_URL` with staging's read-only login.

4. Push a small branch. Check its address, the pull request comment and sign-in, and that
   the builds for `develop` and `main` say "Nothing to do".

Every build receives Cloudflare's build token, which can also change production. Anyone
who can push a branch can therefore use it, so keep write access to this repository
limited. To stop, disconnect the repository in Cloudflare: staging and production do not
depend on it.

## Preview bootstrap and cleanup

The Preview base domain `previews.indrax.uk` is a top-level custom-domain entry
with `previews_enabled: true` and `enabled: false`. Its stable staging URL is
`https://develop.previews.indrax.uk`. Bootstrap the domain through an authorized
trigger-only update after reviewing all routes and the production Cron:

```bash
npx wrangler triggers deploy --config wrangler.jsonc --env '' --env-file /dev/null
```

This updates trigger configuration without deploying application code. Verify the
active production version and Cron afterward. The extra hostname label still
needs verified certificate coverage. Do not enable deployments until HTTPS works. Keep
`workers_dev: false` and `preview_urls: false`; this setup uses custom Preview
hostnames rather than an additional `workers.dev` origin.

Set staging `SITE_URL` and `BETTER_AUTH_URL` to the stable origin. Add
`https://develop.previews.indrax.uk/api/auth/callback/github` as an exact callback
on the existing staging GitHub OAuth App while retaining
`https://dev.indrax.uk/api/auth/callback/github`, or use a separate Preview OAuth
App. GitHub's current [redirect URL rules](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#redirect-urls)
allow configured callbacks with individual wildcard controls; leave wildcard
matching disabled for the new exact callback. Preserve the old callback and
credentials during rollback observation.
Configure Preview-specific database/auth secrets, numeric author ID and optional
analytics token. Bind the Preview to the existing dev Neon branch, KV, D1 and R2;
no production data is copied or reset.

The 2026-11-06 bootstrap registered the Preview base domain and verified its
wildcard certificate. On 2026-11-07 the correct staging OAuth credentials were
configured, the owner confirmed real GitHub sign-in, and the develop pipeline
successfully deployed and verified the Preview, including its cleanup call.
Production code and Cron were preserved; no paid upgrade was made. Analytics
remain disabled until a staging token is explicitly supplied. See the
[cutover record](workers-previews-migration-spec.md#staging-cutover-completed--2026-11-07)
for the deployed revision, CI evidence and deferred retirement steps.

Production keeps its hourly Cron Trigger. Cloudflare does not invoke a Preview's
`scheduled()` handler. Staging calls the same shared cleanup function through
`POST /api/internal/preview/media-cleanup` with an empty JSON object and
`Authorization: Bearer <PREVIEW_MAINTENANCE_TOKEN>`. The route requires the explicit
staging capability, approved staging origin and a configured high-entropy token;
production and disabled deployments return 404. Foreign Origin headers are
rejected; machine callers may omit Origin. It never accepts an admin cookie in
place of the bearer credential.

Store the token only in the named Preview's runtime secrets and the GitHub
`Preview` environment secret. The post-deploy job runs
`node scripts/preview-maintenance.mjs`; the separately dispatched
[Preview maintenance workflow](../.github/workflows/preview-maintenance.yml) runs
`node scripts/preview-maintenance.mjs --verify-revision`. Both invoke cleanup with
a 60-second request timeout and no automatic retry. Never pass it in a URL or print
HTTP authorization headers. A failure or timeout may follow partial work; inspect
the retained cleanup state before retrying. Production's token namespace and
browser allowlist contain no maintenance credential.

To run manual maintenance, dispatch `preview-maintenance.yml` from trusted `main`
or `develop` with `expected_sha` set to the full 40-character SHA of the current
successful develop deployment. The caller verifies the SHA against current
`develop` and the latest GitHub `Preview` deployment, including its success state
and exact stable origin, before sending the maintenance credential. An unfinished,
failed or mismatched latest deployment is rejected rather than skipped for an
older successful deployment.

GitHub must first discover this workflow on the default branch, `main`, before
manual dispatch is available. Until the normal develop-to-main release publishes
it there, the Actions UI/API cannot dispatch this new workflow; cleanup still runs
after each successful develop deployment. This is a
[GitHub event requirement](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch),
not a reason to push directly to main. The caller's revision preflight has been
verified against the successful develop Preview deployment.
Both repository gates must be enabled. This protects the same target as the
post-deploy job; it does not deploy code or run cleanup on a historical revision.

The manual job uses GitHub environment `Preview` with `deployment: false`, so its
success cannot replace deployment evidence required for a release. Environment
secrets, required reviewers, wait timers and branch restrictions still apply.
This mode is incompatible with custom deployment protection rule apps; resolve
that configuration before relying on manual maintenance. It does not bypass the
existing protected environment rules.

HTTP 200 means one bounded invocation completed. It does not mean that all
pending uploads or detached-cover retries have been drained: shared references,
batch limits or retryable storage failures can leave tracked work for another run.

There is no hourly staging cleanup. Expired unattached uploads remain until the
next staging deploy or manual invocation. Check cleanup during upload tests and
before release. The old Worker Cron is paused and CI no longer targets it. Retire
that retained Worker only through an explicit later operation. Preserve its KV,
D1, R2 and Neon resources because the Preview uses them.

## Promoting develop to production

Open a release PR with head `develop` and base `main`. Review the complete release
diff and verify the current develop revision on the active staging origin (the
`develop` Preview), including GitHub
sign-in/out, save, publish/unpublish, uploads, public discovery, metadata and feeds.
Keep release readiness evidence in the PR so it stays tied to the revision.

Two repository rulesets, `Protect main` and `Protect develop`, apply to everyone and
have no bypass list. Both require a pull request and block force pushes and deletion.
No approval is required, because the repository has one maintainer.

| Branch    | Required checks                             | Also                                       |
| --------- | ------------------------------------------- | ------------------------------------------ |
| `develop` | `check`, `sql`, `dependency-review`         |                                            |
| `main`    | `check`, `sql`, `e2e`, `release-provenance` | Merge commits only; conversations resolved |

`release-provenance` is what requires the staging deployment. If it ran before staging
finished, rerun it. `main` need not be merged back into `develop` first: GitHub tests
the merge result, and the production deploy checks its content.

Rulesets are GitHub repository settings, separate from the checked-in workflows. Update
them when a job is renamed. A required check that no longer exists blocks every merge.

Before merging, confirm Production CI credentials/build variables, the production
GitHub OAuth App callback `https://indrax.uk/api/auth/callback/github`, numeric
author allowlist, database/schema, Worker secrets and isolated storage bindings.
When the latest uploaded Worker version is not active, use Wrangler's versioned
secret workflow to stage credentials without deploying traffic. Inspect the
candidate's code and all required secrets before activating it; secret presence
on an uploaded version does not prove the active version has those bindings.

Apply required PostgreSQL migrations through the matching direct migration
connection as a reviewed release step. Never seed local fixtures remotely. Record
the active known-good Worker version and a rollback plan compatible with any data
changes. The owner makes the final merge decision. Merging triggers the gated main push pipeline. There is no
automatic merge step.

After deployment, confirm the actual active version, production canonical origins,
OAuth and authoring/upload journeys, and inspect errors and CPU in Observability.

### Roll back production

The [Roll back production](../.github/workflows/rollback.yml) workflow restores a
version that recently served all production traffic, without a build or a release:

1. Run it on `main` with no inputs to list the recent deployments. The run summary of
   the failed release also names the version it replaced; after a rerun, use the first
   attempt's summary.
2. Run it with `version_id`. This only checks the version; nothing changes.
3. Run it again with a one-line `reason` and `apply` ticked. It rolls back, confirms
   the active version, then repeats the security and analytics checks. A failed check
   does not undo the rollback.

Cloudflare refuses a version when a secret has changed since, because restoring it
would bring the old value back. The workflow never overrides that: fix forward, or
review the secrets and roll back in the Cloudflare dashboard.

It waits for a deployment in progress and never overlaps one. GitHub keeps only one
waiting run, so a newer deployment can cancel a waiting rollback and the reverse:
check that yours ran. The next push to `main`
replaces the restored version, so fix the cause through `develop` before releasing.

Rollback changes Worker code/configuration; it does not undo PostgreSQL, D1, KV
or R2 changes. Check that the older version works with the current schema first. See [release context](public-site-release.md) and
[analytics setup](posthog-gateway.md) for domain-specific preparation.
