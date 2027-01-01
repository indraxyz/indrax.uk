import { pathToFileURL } from "node:url"
import { getDeploymentTarget, previewName } from "../config/deployment-targets.mjs"
import { githubReader } from "./verify-release.mjs"

/** Cloudflare's own code for a Preview that does not exist. */
const PREVIEW_NOT_FOUND = 10025

/** @typedef {import("./verify-release.mjs").Read} Read */

/** @param {string} branch */
function nameOrNull(branch) {
  try {
    return previewName(branch)
  } catch {
    return null
  }
}

/**
 * Previews whose pull request is closed and whose branch is gone. Names come only from
 * this repository's recent pull requests, so staging's own Preview is never one of them.
 *
 * @param {Read} read
 * @param {string} repository
 * @returns {Promise<string[]>}
 */
export async function stalePreviews(read, repository) {
  const closed = await read("pulls?state=closed&sort=updated&direction=desc&per_page=50")
  const live = new Set()
  for (let page = 1, count = 100; count === 100; page += 1) {
    const branches = await read(`branches?per_page=100&page=${page}`)
    count = branches.length
    for (const { name } of branches) live.add(nameOrNull(name))
  }
  const names = closed
    .filter((/** @type {any} */ pull) => pull.head.repo?.full_name === repository)
    .map((/** @type {any} */ pull) => nameOrNull(pull.head.ref))
  return [...new Set(names)].filter((name) => name && !live.has(name))
}

/** Most names are already gone, so a missing Preview is a normal answer.
 * @param {{accountId?: string, token?: string, fetcher?: typeof fetch}} options
 * @param {string} name
 * @returns {Promise<boolean>} whether a Preview was deleted
 */
export async function deletePreview({ accountId, token, fetcher = fetch }, name) {
  if (!accountId || !token) throw new Error("Cloudflare credentials are missing.")
  const { workerName } = getDeploymentTarget("staging")
  const response = await fetcher(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/workers/${workerName}/previews/${encodeURIComponent(name)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    }
  )
  if (response.ok) return true
  const { errors = [] } = await response.json().catch(() => ({}))
  if (
    response.status === 404 ||
    errors.some((/** @type {any} */ error) => error.code === PREVIEW_NOT_FOUND)
  )
    return false
  throw new Error(`Could not delete Preview ${name}: HTTP ${response.status}.`)
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY ?? ""
  const read = githubReader({ repository, token: process.env.GH_TOKEN })
  const cloudflare = {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
  }
  for (const name of await stalePreviews(read, repository))
    if (await deletePreview(cloudflare, name)) console.log(`Deleted Preview ${name}.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
