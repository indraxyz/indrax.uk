import { readFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { getDeploymentTarget } from "../config/deployment-targets.mjs"

const SHA = /^[a-f0-9]{40}$/

/** @typedef {(path: string) => Promise<any>} Read */

/** Read-only GitHub client. Anything unreadable stops the release rather than passing it.
 * @param {{repository?: string, token?: string, fetcher?: typeof fetch}} options
 * @returns {Read}
 */
export function githubReader({ repository, token, fetcher = fetch }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? "") || !token)
    throw new Error("Repository and GitHub token are required to verify a release.")
  return async (path) => {
    const response = await fetcher(`https://api.github.com/repos/${repository}/${path}`, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error(`Release evidence is unavailable: HTTP ${response.status}.`)
    return response.json()
  }
}

/**
 * The exact revision must have been deployed to staging and verified there.
 *
 * GitHub marks a deployment `inactive` when a newer one replaces it, so a revision
 * that passed and was then superseded still counts. A rerun creates a new deployment,
 * and only the latest one decides: a failed rerun withdraws an earlier pass.
 *
 * @param {Read} read
 * @param {string} sha
 */
export async function verifyStaged(read, sha) {
  if (!SHA.test(sha ?? "")) throw new Error("A full release source SHA is required.")
  const deployments = await read(`deployments?environment=Preview&sha=${sha}&per_page=100`)
  const latest = deployments
    .filter((/** @type {any} */ row) => row.sha === sha && row.ref === "develop")
    .sort((/** @type {any} */ a, /** @type {any} */ b) => b.id - a.id)[0]
  if (!latest)
    throw new Error(
      `Revision ${sha.slice(0, 12)} has no staging deployment. Wait for the develop run, then rerun.`
    )
  const statuses = (await read(`deployments/${latest.id}/statuses?per_page=100`)).sort(
    (/** @type {any} */ a, /** @type {any} */ b) => b.id - a.id
  )
  const passed = statuses.find((/** @type {any} */ row) => row.state === "success")
  if (!passed || !["success", "inactive"].includes(statuses[0].state))
    throw new Error(
      `The latest staging deployment of ${sha.slice(0, 12)} is not successful. Fix or rerun it first.`
    )
  if (passed.environment_url !== getDeploymentTarget("staging").siteUrl)
    throw new Error("The staging deployment was recorded for an unexpected origin.")
  return latest.id
}

/**
 * The browser suites must have passed on the release pull request. They do not run on
 * pushes, so this is the only thing between an untested merge and production.
 *
 * @param {Read} read
 * @param {string} sha
 */
export async function verifyBrowserTested(read, sha) {
  const { check_runs: runs } = await read(`commits/${sha}/check-runs?per_page=100`)
  // The combined `e2e` check appears only once its suites end, so an earlier pass must
  // not hide suites such as `e2e (writes)` that are running again or have failed since.
  const latest = new Map(
    runs
      .filter(
        (/** @type {any} */ run) =>
          /^e2e(?: \(|$)/.test(run.name) && run.app?.slug === "github-actions"
      )
      .sort((/** @type {any} */ a, /** @type {any} */ b) => a.id - b.id)
      .map((/** @type {any} */ run) => [run.name, run.conclusion])
  )
  if (!latest.has("e2e") || [...latest.values()].some((conclusion) => conclusion !== "success"))
    throw new Error(
      `Browser tests have not passed for ${sha.slice(0, 12)}. Rerun them on the release pull request, then rerun this deployment.`
    )
}

/** A release pull request comes from this repository's develop branch, already staged.
 * @param {Read} read
 * @param {any} pullRequest
 * @param {string} repository
 */
export async function verifyReleasePullRequest(read, pullRequest, repository) {
  if (
    pullRequest?.base?.ref !== "main" ||
    pullRequest.head?.ref !== "develop" ||
    pullRequest.head.repo?.full_name !== repository
  )
    throw new Error("Only this repository's develop branch can be released into main.")
  return verifyStaged(read, pullRequest.head.sha)
}

/** The production commit is a merge whose content is exactly what was tested and staged.
 * @param {Read} read
 * @param {string} sha
 */
export async function verifyProductionCommit(read, sha) {
  if (!SHA.test(sha ?? "")) throw new Error("A full production SHA is required.")
  const commit = await read(`commits/${sha}`)
  if (commit.parents?.length !== 2)
    throw new Error("Production deploys only the merge commit of a develop-to-main release.")
  const source = await read(`commits/${commit.parents[1].sha}`)
  if (!commit.commit?.tree?.sha || source.commit?.tree?.sha !== commit.commit.tree.sha)
    throw new Error("The merged content differs from the revision verified on staging.")
  await verifyBrowserTested(read, source.sha)
  return verifyStaged(read, source.sha)
}

async function main() {
  const { GITHUB_REPOSITORY: repository = "", GH_TOKEN: token, GITHUB_SHA = "" } = process.env
  const read = githubReader({ repository, token })
  if (process.env.GITHUB_EVENT_NAME === "pull_request") {
    const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH ?? "", "utf8"))
    const id = await verifyReleasePullRequest(read, event.pull_request, repository)
    console.log(`Release source verified by staging deployment ${id}.`)
  } else {
    const id = await verifyProductionCommit(read, GITHUB_SHA)
    console.log(`Production content verified by staging deployment ${id}.`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
