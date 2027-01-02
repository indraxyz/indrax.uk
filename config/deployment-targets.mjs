import { createHash } from "node:crypto"

/** Public deployment identity. Never add credentials to this module or manifests. */
export const DEPLOYMENT_TARGETS = Object.freeze({
  production: Object.freeze({
    workerName: "indrax",
    previewName: undefined,
    siteUrl: "https://indrax.uk",
    mediaOrigin: "https://media.indrax.uk",
  }),
  staging: Object.freeze({
    workerName: "indrax",
    previewName: "develop",
    siteUrl: "https://develop.previews.indrax.uk",
    mediaOrigin: "https://dev-media.indrax.uk",
  }),
})

/** @param {string} name */
export function getDeploymentTarget(name) {
  if (!Object.hasOwn(DEPLOYMENT_TARGETS, name))
    throw new Error("Choose production or staging as the deployment target.")
  return DEPLOYMENT_TARGETS[/** @type {keyof typeof DEPLOYMENT_TARGETS} */ (name)]
}

/** Exact origin validation prevents a deployment response or CI input redirecting credentials.
 * @param {string} target
 * @param {string} origin
 */
export function assertTargetOrigin(target, origin) {
  if (origin !== getDeploymentTarget(target).siteUrl)
    throw new Error(`Deployment origin does not match ${target}.`)
  return origin
}

/** Names that belong to staging, production or the apex, never to a pull request. */
const RESERVED_PREVIEWS = new Set(["develop", "main", "www"])
/** A DNS label allows 63 characters, and Cloudflare prepends a deployment ID to some. */
const MAX_PREVIEW_NAME = 50

/** GitHub Actions owns these. Cloudflare Builds must never deploy them. */
const ACTIONS_BRANCHES = new Set(["main", "develop"])

/** Dependabot's branches run new third-party code that nobody has read yet, so they get
 * neither a Preview nor its secrets.
 * @param {string} branch
 */
export const hasPreview = (branch) =>
  !ACTIONS_BRANCHES.has(branch) && !branch.startsWith("dependabot/")

/** The Preview name of a feature branch, which is also its subdomain.
 * @param {string | undefined} branch
 */
export function previewName(branch) {
  const name = (branch ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  if (!name || RESERVED_PREVIEWS.has(name))
    throw new Error("This branch cannot have a pull request Preview.")
  if (name.length <= MAX_PREVIEW_NAME) return name
  // Cut names keep a hash of the whole branch, so two long names cannot share a Preview.
  const hash = createHash("sha256")
    .update(branch ?? "")
    .digest("hex")
    .slice(0, 8)
  return `${name.slice(0, MAX_PREVIEW_NAME - 9).replace(/-$/, "")}-${hash}`
}

/** A Preview of one branch: staging's resources at the branch's own address.
 * @param {string | undefined} branch
 */
export function pullRequestTarget(branch) {
  const name = previewName(branch)
  return Object.freeze({
    ...DEPLOYMENT_TARGETS.staging,
    previewName: name,
    siteUrl: `https://${name}.previews.indrax.uk`,
  })
}

/** @param {Record<string, string | undefined>} env */
export function buildTarget(env = process.env) {
  if (env.CLOUDFLARE_ENV)
    throw new Error("Named Wrangler environments are unsupported; use DEPLOYMENT_TARGET.")
  if (env.DEPLOYMENT_TARGET === "pull-request") return pullRequestTarget(env.WORKERS_CI_BRANCH)
  return env.DEPLOYMENT_TARGET ? getDeploymentTarget(env.DEPLOYMENT_TARGET) : undefined
}
