import { expect, it } from "vitest"
import { previewSteps } from "./cloudflare-preview.mjs"

const builds = (branch: string, env = {}) => ({
  WORKERS_CI: "1",
  WORKERS_CI_BRANCH: branch,
  MIGRATION_CHECK_DATABASE_URL: "postgres://fixture",
  ...env,
})

it.each(["main", "develop", "dependabot/npm_and_yarn/vite-9"])("does nothing for %s", (branch) => {
  expect(previewSteps("build", builds(branch))).toEqual([])
  expect(previewSteps("deploy", builds(branch))).toEqual([])
})

it("checks staging's migrations before it builds", () => {
  const steps = previewSteps("build", builds("feat/card"))
  expect(steps.map(({ args }) => args.join(" "))).toEqual([
    "scripts/verify-migrations.mjs",
    "run build",
    "scripts/assert-deploy-target.mjs pull-request",
  ])
  expect(steps[1].env).toEqual({ CLOUDFLARE_ENV: "", DEPLOYMENT_TARGET: "pull-request" })
  expect(() =>
    previewSteps("build", builds("feat/card", { MIGRATION_CHECK_DATABASE_URL: "" }))
  ).toThrow("MIGRATION_CHECK_DATABASE_URL")
})

it("deploys the branch's own Preview at its own address", () => {
  const [verify, deploy] = previewSteps("deploy", builds("feat/card"))
  expect(verify.args).toEqual(["scripts/assert-deploy-target.mjs", "pull-request"])
  expect(deploy.args.slice(1)).toEqual([
    "preview",
    "--config",
    "build/server/wrangler.json",
    "--name",
    "feat-card",
    "--var",
    "SITE_URL:https://feat-card.previews.indrax.uk",
    "BETTER_AUTH_URL:https://feat-card.previews.indrax.uk",
    "PREVIEW_MAINTENANCE_ENABLED:false",
  ])
})

it.each(["Develop", "develop/", "main-", "WWW", "///"])(
  "refuses %j, which would take a reserved address",
  (branch) => {
    for (const phase of ["build", "deploy"])
      expect(() => previewSteps(phase, builds(branch))).toThrow("cannot have")
  }
)

it("runs only inside Cloudflare Builds", () => {
  expect(() => previewSteps("deploy", builds("feat/card", { WORKERS_CI: undefined }))).toThrow(
    "only inside"
  )
  expect(() => previewSteps("deploy", builds(""))).toThrow("only inside")
  expect(() => previewSteps("publish", builds("feat/card"))).toThrow("Choose")
})
