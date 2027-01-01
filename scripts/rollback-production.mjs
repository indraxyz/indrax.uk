import { appendFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { getDeploymentTarget } from "../config/deployment-targets.mjs"

const VERSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
/** Cloudflare's refusal when a secret has changed since the chosen version. */
const SECRETS_CHANGED = 10220

/** @typedef {{created: string, versions: string[]}} Deployment newest first */
/** @typedef {(body?: object) => Promise<any>} Deployments reads, or creates one from `body` */

/**
 * Calls Cloudflare rather than `wrangler rollback`, which answers its own prompt with
 * yes in CI and so restores secrets that were rotated after the chosen version.
 * Responses name the author's email and this repository's logs are public, so only an
 * error's numeric codes are repeated.
 *
 * @param {{accountId?: string, token?: string, fetcher?: typeof fetch}} options
 * @returns {Deployments}
 */
export function cloudflareDeployments({ accountId, token, fetcher = fetch }) {
  if (!accountId || !token)
    throw new Error("Cloudflare credentials are missing from this environment.")
  const { workerName } = getDeploymentTarget("production")
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/deployments`
  return async (body) => {
    const response = await fetcher(url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    const { success, result, errors = [] } = await response.json().catch(() => ({}))
    if (response.ok && success) return result
    const codes = errors.map((/** @type {any} */ error) => Number(error.code))
    if (codes.includes(SECRETS_CHANGED))
      throw new Error(
        "A secret has changed since that version, and restoring it would bring the old value back. Nothing was changed. Fix forward, or roll back in the Cloudflare dashboard after reviewing the secrets."
      )
    throw new Error(
      `Cloudflare refused the request (HTTP ${response.status}, codes ${codes.join(", ") || "none"}).`
    )
  }
}

/** @param {Deployments} deployments */
export async function recentDeployments(deployments) {
  const { deployments: rows } = await deployments()
  return /** @type {Deployment[]} */ (
    rows
      .map((/** @type {any} */ row) => ({
        created: row.created_on,
        versions: row.versions.map((/** @type {any} */ version) => version.version_id),
      }))
      .sort((/** @type {Deployment} */ a, /** @type {Deployment} */ b) =>
        b.created.localeCompare(a.created)
      )
      .slice(0, 10)
  )
}

/** Only a version that has recently served all production traffic can be restored.
 * @param {Deployment[]} recent
 * @param {string} version
 */
function assertRollbackVersion(recent, version) {
  if (!VERSION.test(version)) throw new Error("Choose a full Worker version ID from the list.")
  if (recent[0]?.versions.includes(version))
    throw new Error("That version is already serving production.")
  if (!recent.some(({ versions }) => versions.length === 1 && versions[0] === version))
    throw new Error("That version is not one of the recent production deployments.")
}

/** @param {Deployment[]} recent */
function deploymentTable(recent) {
  return [
    "| Deployed | Version |",
    "| --- | --- |",
    ...recent.map(
      ({ created, versions }, index) =>
        `| ${created} | \`${versions.join("`, `")}\`${index === 0 ? " (active)" : ""} |`
    ),
    "",
  ].join("\n")
}

/**
 * @param {{version: string, reason: string, apply: boolean, deployments: Deployments, report?: (text: string) => unknown}} options
 * @returns {Promise<boolean>} whether production changed
 */
export async function rollbackProduction({ version, reason, apply, deployments, report }) {
  const recent = await recentDeployments(deployments)
  await report?.(`### Recent production deployments\n\n${deploymentTable(recent)}`)
  if (!version && !apply) return false
  assertRollbackVersion(recent, version)
  if (!apply) {
    await report?.(
      `**Check only:** \`${version}\` recently served production. Nothing was changed.\n\nA rollback does not undo Postgres, D1, KV or R2 changes: make sure this version works with the current schema. Cloudflare refuses it if a secret has changed since.\n`
    )
    return false
  }
  if (!/^[^\p{Cc}]{1,120}$/u.test(reason.trim()))
    throw new Error("Give a one-line reason of up to 120 characters.")
  await deployments({
    strategy: "percentage",
    versions: [{ version_id: version, percentage: 100 }],
    annotations: { "workers/message": reason.trim() },
  })
  const [active] = await recentDeployments(deployments)
  if (active?.versions.length !== 1 || active.versions[0] !== version)
    throw new Error("Production is not serving the requested version after the rollback.")
  await report?.(`**Rolled back:** production now serves \`${version}\`.\n`)
  return true
}

/** @param {string} text */
async function summary(text) {
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const deployments = cloudflareDeployments({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
  })
  if (process.argv[2] === "--record")
    await summary(
      `### Production before this deployment\n\n${deploymentTable((await recentDeployments(deployments)).slice(0, 1))}`
    )
  else
    await rollbackProduction({
      version: process.env.ROLLBACK_VERSION ?? "",
      reason: process.env.ROLLBACK_REASON ?? "",
      apply: process.env.ROLLBACK_APPLY === "true",
      deployments,
      report: summary,
    })
}
