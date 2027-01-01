import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { buildTarget } from "../config/deployment-targets.mjs"
import { wranglerPath } from "./local-cache.mjs"

/** GitHub Actions owns these. Cloudflare Builds must never deploy them. */
const ACTIONS_BRANCHES = new Set(["main", "develop"])

/** Dependabot's branches run new third-party code that nobody has read yet, so they get
 * neither a Preview nor its secrets.
 * @param {string} branch
 */
const hasPreview = (branch) => !ACTIONS_BRANCHES.has(branch) && !branch.startsWith("dependabot/")

/** @typedef {{command: string, args: string[], env?: Record<string, string>}} Step */

/**
 * What Cloudflare Builds runs for a branch, empty when it has no Preview.
 *
 * @param {string} phase
 * @param {Record<string, string | undefined>} env
 * @returns {Step[]}
 */
export function previewSteps(phase, env) {
  if (phase !== "build" && phase !== "deploy") throw new Error("Choose build or deploy.")
  const branch = env.WORKERS_CI_BRANCH
  if (env.WORKERS_CI !== "1" || !branch)
    throw new Error("This command runs only inside Cloudflare Builds.")
  if (!hasPreview(branch)) return []
  const target = buildTarget({ ...env, DEPLOYMENT_TARGET: "pull-request" })
  if (!target) throw new Error("A pull request target is required.")
  const node = process.execPath
  const verify = { command: node, args: ["scripts/assert-deploy-target.mjs", "pull-request"] }
  if (phase === "deploy")
    return [
      verify,
      {
        command: node,
        args: [
          wranglerPath,
          "preview",
          "--config",
          "build/server/wrangler.json",
          "--name",
          target.previewName,
          "--var",
          `SITE_URL:${target.siteUrl}`,
          `BETTER_AUTH_URL:${target.siteUrl}`,
          // Media cleanup belongs to staging alone.
          "PREVIEW_MAINTENANCE_ENABLED:false",
        ],
      },
    ]
  if (!env.MIGRATION_CHECK_DATABASE_URL)
    throw new Error("Add MIGRATION_CHECK_DATABASE_URL to the Preview build secrets.")
  return [
    // The Preview shares staging's database, and only merged migrations are applied there.
    { command: node, args: ["scripts/verify-migrations.mjs"] },
    {
      command: "npm",
      args: ["run", "build"],
      env: { CLOUDFLARE_ENV: "", DEPLOYMENT_TARGET: "pull-request" },
    },
    verify,
  ]
}

/** @param {string} phase */
function main(phase) {
  const steps = previewSteps(phase, process.env)
  if (!steps.length) console.log("This branch has no pull request Preview. Nothing to do.")
  for (const { command, args, env } of steps) {
    const result = spawnSync(command, args, { stdio: "inherit", env: { ...process.env, ...env } })
    if (result.error) throw result.error
    if (result.status !== 0) process.exit(result.status ?? 1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv[2])
