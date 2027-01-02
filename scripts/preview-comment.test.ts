import { expect, it } from "vitest"
import { previewComment } from "./preview-comment.mjs"

it("links the branch's own address and its sign-in page", () => {
  const comment = previewComment("feat/card")
  expect(comment).toContain("**Preview:** https://feat-card.previews.indrax.uk\n")
  expect(comment).toContain("https://feat-card.previews.indrax.uk/admin/login\n")
})

it.each(["main", "develop", "dependabot/npm_and_yarn/vite-9"])("says nothing for %s", (branch) => {
  expect(previewComment(branch)).toBe("")
})

it("refuses a branch whose name would link to a reserved address", () => {
  expect(() => previewComment("Develop")).toThrow("cannot have")
})
