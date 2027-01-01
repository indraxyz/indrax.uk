import { expect, it } from "vitest"
import { migrationProblems } from "./verify-migrations.mjs"

const required = [
  { hash: "one", folderMillis: 1 },
  { hash: "two", folderMillis: 2 },
]

it("accepts matching history, including newer migrations after a rollback", () => {
  const applied = [
    { hash: "one", created_at: "1" },
    { hash: "two", created_at: "2" },
  ]
  expect(migrationProblems(required, applied)).toEqual([])
  expect(migrationProblems(required, [...applied, { hash: "three", created_at: "3" }])).toEqual([])
})

it("names pending and altered migrations", () => {
  expect(migrationProblems(required, [{ hash: "edited", created_at: "1" }])).toEqual([
    "Migration 0000 was applied with different SQL.",
    "Migration 0001 has not been applied.",
  ])
})

it("rejects a database that was never migrated", () => {
  expect(migrationProblems(required, null)).toHaveLength(1)
  expect(migrationProblems(required, [])).toHaveLength(2)
})

it("explains a migration that Drizzle would skip", () => {
  expect(migrationProblems(required, [{ hash: "two", created_at: "2" }])).toEqual([
    expect.stringContaining("Migration 0000 is older than the last applied one"),
  ])
})
