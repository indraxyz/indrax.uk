import { expect, it, vi } from "vitest"
import { cloudflareDeployments, rollbackProduction } from "./rollback-production.mjs"

const active = "aaaaaaaa-1111-4111-8111-111111111111"
const previous = "bbbbbbbb-2222-4222-8222-222222222222"
const gradual = "cccccccc-3333-4333-8333-333333333333"
const unknown = "dddddddd-4444-4444-8444-444444444444"

const deployment = (created_on: string, ...ids: string[]) => ({
  created_on,
  author_email: "author@example.test",
  versions: ids.map((version_id) => ({ version_id, percentage: 100 / ids.length })),
})

type Failure = { status: number; code: number }

/** Stands in for Cloudflare: creating a deployment makes its version the active one. */
function cloudflare({ applies = true, failure }: { applies?: boolean; failure?: Failure } = {}) {
  const rows = [
    deployment("2027-01-01T00:00:00Z", gradual, previous),
    deployment("2027-01-03T00:00:00Z", active),
    deployment("2027-01-02T00:00:00Z", previous),
  ]
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === "POST") {
      if (failure)
        return Response.json(
          { success: false, errors: [{ code: failure.code, message: "author@example.test" }] },
          { status: failure.status }
        )
      const { versions } = JSON.parse(String(init.body))
      if (applies) rows.push(deployment("2027-01-04T00:00:00Z", versions[0].version_id))
    }
    return Response.json({ success: true, errors: [], result: { deployments: rows } })
  })
  return {
    deployments: cloudflareDeployments({
      accountId: "account",
      token: "token",
      fetcher: fetcher as unknown as typeof fetch,
    }),
    rollbacks: () => fetcher.mock.calls.filter(([, init]) => init.method === "POST"),
  }
}

it.each(["", previous])("changes nothing unless applied (version %j)", async (version) => {
  const { deployments, rollbacks } = cloudflare()
  const report = vi.fn()
  await expect(
    rollbackProduction({ version, reason: "", apply: false, deployments, report })
  ).resolves.toBe(false)
  expect(rollbacks()).toEqual([])
  const text = report.mock.calls.flat().join("\n")
  expect(text).toContain(`\`${active}\` (active)`)
  expect(text).not.toContain("author@example.test")
})

it.each([
  ["", "full Worker version ID"],
  ["latest", "full Worker version ID"],
  [`${previous}; echo unsafe`, "full Worker version ID"],
  [active, "already serving"],
  [unknown, "not one of the recent"],
])("refuses to restore %j", async (version, message) => {
  const { deployments, rollbacks } = cloudflare()
  await expect(
    rollbackProduction({ version, reason: "Bad release", apply: true, deployments })
  ).rejects.toThrow(message)
  expect(rollbacks()).toEqual([])
})

it("refuses a version that only served part of the traffic", async () => {
  const { deployments, rollbacks } = cloudflare()
  await expect(
    rollbackProduction({ version: gradual, reason: "Bad release", apply: true, deployments })
  ).rejects.toThrow("not one of the recent")
  expect(rollbacks()).toEqual([])
})

it.each(["", "  ", "two\nlines", "x".repeat(121)])("refuses the reason %j", async (reason) => {
  const { deployments, rollbacks } = cloudflare()
  await expect(
    rollbackProduction({ version: previous, reason, apply: true, deployments })
  ).rejects.toThrow("reason")
  expect(rollbacks()).toEqual([])
})

it("rolls the production Worker back once, without forcing it", async () => {
  const { deployments, rollbacks } = cloudflare()
  await expect(
    rollbackProduction({ version: previous, reason: " Bad release ", apply: true, deployments })
  ).resolves.toBe(true)
  expect(rollbacks()).toHaveLength(1)
  const [url, init] = rollbacks()[0]
  expect(new URL(url).pathname).toMatch(/\/workers\/scripts\/indrax\/deployments$/)
  expect(new URL(url).search).toBe("")
  expect(JSON.parse(String(init.body))).toEqual({
    strategy: "percentage",
    versions: [{ version_id: previous, percentage: 100 }],
    annotations: { "workers/message": "Bad release" },
  })
})

it("does not bring back secrets that were rotated since", async () => {
  const { deployments } = cloudflare({ failure: { status: 400, code: 10220 } })
  await expect(
    rollbackProduction({ version: previous, reason: "Bad release", apply: true, deployments })
  ).rejects.toThrow("A secret has changed")
})

it("fails when the active version did not change", async () => {
  const { deployments } = cloudflare({ applies: false })
  await expect(
    rollbackProduction({ version: previous, reason: "Bad release", apply: true, deployments })
  ).rejects.toThrow("not serving the requested version")
})

it("reports a refusal without repeating Cloudflare's message", async () => {
  const { deployments } = cloudflare({ failure: { status: 403, code: 10000 } })
  const error = await rollbackProduction({
    version: previous,
    reason: "Bad release",
    apply: true,
    deployments,
  }).catch((reason: Error) => reason)
  expect(String(error)).toContain("HTTP 403, codes 10000")
  expect(String(error)).not.toContain("author@example.test")
})
