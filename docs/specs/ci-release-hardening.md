# CI and release hardening

Date: 2027-01-01. Delivered in separate pull requests into `develop`.

## Problem

- Production deployed any commit on `main`, whether or not staging had run it.
- Nothing noticed a Worker shipping ahead of its database migrations.
- Undoing a release needed a local Wrangler session.
- Scheduled dependency updates targeted `main` and could not install on their own.
- The browser suites took about 16 minutes on every pull request and again on every push.

## Decisions

- **Browser suites run on release pull requests only.** They cost most of the runner
  time. A regression can therefore reach staging, but production refuses a revision
  whose `e2e` result did not pass. They live in their own workflow because a skipped
  job reports its name, and a skipped required check counts as passed.
- **SQL integration stays on every pull request.** It takes about two minutes and
  covers what mocked tests cannot.
- **Releases are merge commits.** The merge must have the same content as the tested
  and staged `develop` revision, so `main` need not be merged back first.
- **The migration check only reads.** Applying migrations remains a reviewed step.
- **Rollback is manual.** An automatic rollback could restore code that does not work
  with a database that has already been migrated.
- **Actions are pinned to commit SHAs**, and Dependabot raises new ones.

Current behavior is described in
[development and deployment](../development-and-deployment.md) and
[testing](../testing.md).
