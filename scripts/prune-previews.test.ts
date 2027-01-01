import { expect, it, vi } from "vitest"
import { deletePreview, stalePreviews } from "./prune-previews.mjs"

const repository = "owner/site"
const pull = (ref: string, full_name: string | null = repository) => ({
  head: { ref, repo: full_name ? { full_name } : null },
})
const reader = (pulls: object[], pages: string[][]) => async (path: string) => {
  if (path.startsWith("pulls?state=closed")) return pulls
  const page = Number(/page=(\d+)$/.exec(path)?.[1])
  return pages[page - 1].map((name) => ({ name }))
}

it("selects only this repository's closed pull requests whose branch is gone", async () => {
  const pulls = [
    pull("feat/merged"),
    pull("feat/merged"),
    pull("feat/reopened"),
    pull("feat/other-fork", "someone/site"),
    pull("feat/deleted-fork", null),
  ]
  const read = reader(pulls, [["main", "develop", "feat/reopened"]])
  await expect(stalePreviews(read, repository)).resolves.toEqual(["feat-merged"])
})

it("never selects staging, even for a branch whose name resembles it", async () => {
  const read = reader([pull("develop"), pull("Develop"), pull("main")], [["feat/x"]])
  await expect(stalePreviews(read, repository)).resolves.toEqual([])
})

it("keeps a Preview that another live branch shares, on any page", async () => {
  const first = Array.from({ length: 100 }, (_, index) => `old/${index}`)
  const read = reader([pull("feat/card")], [first, ["feat-card"]])
  await expect(stalePreviews(read, repository)).resolves.toEqual([])
})

it("deletes by name, ignores a missing Preview and reports other failures", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ errors: [{ code: 10025 }] }, { status: 400 }))
    .mockResolvedValueOnce(new Response("private detail", { status: 403 }))
  const options = { accountId: "account", token: "token", fetcher }
  await expect(deletePreview(options, "feat-card")).resolves.toBe(true)
  expect(new URL(fetcher.mock.calls[0][0]).pathname).toMatch(
    /\/workers\/workers\/indrax\/previews\/feat-card$/
  )
  expect(fetcher.mock.calls[0][1].method).toBe("DELETE")
  await expect(deletePreview(options, "feat-card")).resolves.toBe(false)
  await expect(deletePreview(options, "feat-card")).resolves.toBe(false)
  await expect(deletePreview(options, "feat-card")).rejects.toThrow("HTTP 403")
})
