import { pathToFileURL } from "node:url"
import { hasPreview, pullRequestTarget } from "../config/deployment-targets.mjs"

/** The pull request comment for a branch, empty when it has no Preview.
 * @param {string} branch
 */
export function previewComment(branch) {
  if (!hasPreview(branch)) return ""
  const { siteUrl } = pullRequestTarget(branch)
  return `**Preview:** ${siteUrl}
**Admin sign-in:** ${siteUrl}/admin/login

Ready once the \`Workers Builds: indrax\` check passes. Each push updates the same address.
It shares staging's data, so edits made there also change staging.
`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(previewComment(process.argv[2] ?? ""))
