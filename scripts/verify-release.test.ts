import { expect, it, vi } from "vitest"
import {
  githubReader,
  verifyBrowserTested,
  verifyProductionCommit,
  verifyReleasePullRequest,
  verifyStaged,
} from "./verify-release.mjs"

const source = "a".repeat(40)
const merge = "b".repeat(40)
const base = "c".repeat(40)
const url = "https://develop.previews.indrax.uk"
const repository = "owner/repo"

const status = (id: number, state: string) => ({ id, state, environment_url: url })

/** Answers GitHub paths by prefix, and fails on anything the test did not expect. */
function reader(routes: Record<string, unknown>) {
  return async (path: string) => {
    const key = Object.keys(routes).find((prefix) => path.startsWith(prefix))
    if (!key) throw new Error(`Unexpected path ${path}`)
    return structuredClone(routes[key])
  }
}

const staged = (
  statuses: unknown[],
  deployments: unknown[] = [{ id: 1, sha: source, ref: "develop" }]
) => ({
  "deployments?": deployments,
  "deployments/1/statuses": statuses,
})

it("accepts a successful staging deployment of the exact revision", async () => {
  const read = reader(staged([status(2, "success"), status(1, "in_progress")]))
  await expect(verifyStaged(read, source)).resolves.toBe(1)
})

it("accepts a verified deployment that a newer one has since replaced", async () => {
  const read = reader(staged([status(3, "inactive"), status(2, "success")]))
  await expect(verifyStaged(read, source)).resolves.toBe(1)
})

it.each([
  ["failed", [status(2, "failure")]],
  ["failed after passing", [status(3, "failure"), status(2, "success")]],
  ["still running", [status(1, "in_progress")]],
  ["replaced without ever passing", [status(2, "inactive"), status(1, "in_progress")]],
  ["has no status", []],
])("rejects a staging deployment that %s", async (_name, statuses) => {
  await expect(verifyStaged(reader(staged(statuses)), source)).rejects.toThrow("not successful")
})

it("lets a failed rerun withdraw an earlier pass", async () => {
  const read = reader({
    "deployments?": [
      { id: 1, sha: source, ref: "develop" },
      { id: 2, sha: source, ref: "develop" },
    ],
    "deployments/1/statuses": [status(2, "success")],
    "deployments/2/statuses": [status(4, "failure")],
  })
  await expect(verifyStaged(read, source)).rejects.toThrow("not successful")
})

it.each([
  ["none", []],
  ["another revision", [{ id: 1, sha: base, ref: "develop" }]],
  ["another branch", [{ id: 1, sha: source, ref: "feature" }]],
])("rejects missing staging evidence: %s", async (_name, deployments) => {
  const read = reader(staged([status(1, "success")], deployments))
  await expect(verifyStaged(read, source)).rejects.toThrow("no staging deployment")
})

it("rejects a deployment recorded for another origin", async () => {
  const read = reader(staged([{ ...status(1, "success"), environment_url: "https://evil.test" }]))
  await expect(verifyStaged(read, source)).rejects.toThrow("unexpected origin")
})

const pullRequest = (head: object, baseRef = "main") => ({
  base: { ref: baseRef },
  head: { ref: "develop", sha: source, repo: { full_name: repository }, ...head },
})

it("accepts only this repository's develop branch as a release source", async () => {
  const read = reader(staged([status(1, "success")]))
  await expect(verifyReleasePullRequest(read, pullRequest({}), repository)).resolves.toBe(1)
  for (const rejected of [
    pullRequest({ ref: "hotfix" }),
    pullRequest({ repo: { full_name: "fork/repo" } }),
    pullRequest({ repo: null }),
    pullRequest({}, "develop"),
  ])
    await expect(verifyReleasePullRequest(read, rejected, repository)).rejects.toThrow("Only this")
})

const checkRun = (
  id: number,
  conclusion: string | null,
  slug = "github-actions",
  name = "e2e"
) => ({
  id,
  name,
  conclusion,
  app: { slug },
})

it.each([
  ["never ran", []],
  ["failed", [checkRun(1, "failure")]],
  ["was skipped", [checkRun(1, "skipped")]],
  ["is still running", [checkRun(1, null)]],
  ["failed on its latest run", [checkRun(2, "failure"), checkRun(1, "success")]],
  [
    "is running again after a pass",
    [checkRun(2, "success"), checkRun(3, null, "github-actions", "e2e (writes)")],
  ],
  ["was reported by another app", [checkRun(1, "success", "other-app")]],
])("rejects a release whose browser suite %s", async (_name, check_runs) => {
  const read = reader({ [`commits/${source}/check-runs`]: { check_runs } })
  await expect(verifyBrowserTested(read, source)).rejects.toThrow("Browser tests")
})

const commits = (tree = "tree", parents = [{ sha: base }, { sha: source }]) => ({
  ...staged([status(1, "success")]),
  [`commits/${source}/check-runs`]: {
    check_runs: [checkRun(2, "success"), checkRun(1, "failure")],
  },
  [`commits/${merge}`]: { sha: merge, parents, commit: { tree: { sha: "tree" } } },
  [`commits/${source}`]: { sha: source, commit: { tree: { sha: tree } } },
})

it("accepts a merge commit whose content matches the staged revision", async () => {
  await expect(verifyProductionCommit(reader(commits()), merge)).resolves.toBe(1)
})

it("blocks production when the merged revision was not browser tested", async () => {
  const routes = { ...commits(), [`commits/${source}/check-runs`]: { check_runs: [] } }
  await expect(verifyProductionCommit(reader(routes), merge)).rejects.toThrow("Browser tests")
})

it("rejects direct, squash and differing production content", async () => {
  await expect(
    verifyProductionCommit(reader(commits("tree", [{ sha: base }])), merge)
  ).rejects.toThrow("merge commit")
  await expect(verifyProductionCommit(reader(commits("other")), merge)).rejects.toThrow("differs")
})

it("stops when GitHub evidence cannot be read", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 403 }))
  const read = githubReader({ repository, token: "fixture", fetcher })
  await expect(verifyStaged(read, source)).rejects.toThrow("HTTP 403")
  expect(() => githubReader({ repository, token: "" })).toThrow("required")
})
