import { expect, it } from "vitest"
import {
  assertTargetOrigin,
  buildTarget,
  getDeploymentTarget,
  previewName,
} from "./deployment-targets.mjs"

it("names one parent Worker for production and staging without a legacy dev target", () => {
  expect(getDeploymentTarget("production").workerName).toBe("indrax")
  expect(getDeploymentTarget("staging")).toMatchObject({
    workerName: "indrax",
    previewName: "develop",
    siteUrl: "https://develop.previews.indrax.uk",
  })
  expect(() => getDeploymentTarget("dev")).toThrow("Choose production or staging")
})

it.each(["https://indrax.uk", "https://develop.previews.indrax.uk/", "https://evil.test"])(
  "refuses a staging origin other than its exact stable URL: %s",
  (origin) => expect(() => assertTargetOrigin("staging", origin)).toThrow("origin")
)

it("rejects unknown targets and conflicting inherited Wrangler environments", () => {
  expect(() => getDeploymentTarget("preview")).toThrow("Choose")
  expect(() => buildTarget({ DEPLOYMENT_TARGET: "staging", CLOUDFLARE_ENV: "dev" })).toThrow(
    "unsupported"
  )
  expect(buildTarget({})).toBeUndefined()
  expect(buildTarget({ DEPLOYMENT_TARGET: "production" })).toBe(getDeploymentTarget("production"))
})

it("rejects a named Wrangler environment even for local builds", () => {
  expect(() => buildTarget({ CLOUDFLARE_ENV: "dev" })).toThrow("unsupported")
  expect(() => buildTarget({ DEPLOYMENT_TARGET: "dev" })).toThrow("Choose")
})

it("gives each pull request branch its own address on staging's resources", () => {
  expect(
    buildTarget({ DEPLOYMENT_TARGET: "pull-request", WORKERS_CI_BRANCH: "feat/Card_UI" })
  ).toEqual({
    ...getDeploymentTarget("staging"),
    previewName: "feat-card-ui",
    siteUrl: "https://feat-card-ui.previews.indrax.uk",
  })
  expect(() => buildTarget({ DEPLOYMENT_TARGET: "pull-request" })).toThrow("cannot have")
})

it("keeps long branch names valid and distinct", () => {
  const long = "dependabot/npm_and_yarn/develop/production-dependencies-"
  const names = [previewName(`${long}1`), previewName(`${long}2`)]
  expect(new Set(names).size).toBe(2)
  for (const name of names) expect(name).toMatch(/^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])$/)
})
