import { pathToFileURL } from "node:url"
import { readMigrationFiles } from "drizzle-orm/migrator"

/** @typedef {{hash: string, created_at: string | number}} AppliedMigration */
/** @typedef {{hash: string, folderMillis: number}} RequiredMigration */

/**
 * Compare this revision's migrations with the ones a database has applied.
 *
 * Extra applied migrations are fine: a rolled-back Worker runs on a newer schema.
 *
 * @param {RequiredMigration[]} required
 * @param {AppliedMigration[] | null} applied
 * @returns {string[]} what is wrong, empty when the database is ready
 */
export function migrationProblems(required, applied) {
  if (!applied) return ["The database has no Drizzle migration history."]
  const hashes = new Map(applied.map((row) => [Number(row.created_at), row.hash]))
  const latest = Math.max(...hashes.keys())
  return required.flatMap(({ hash, folderMillis }, index) => {
    const name = `Migration ${String(index).padStart(4, "0")}`
    const found = hashes.get(folderMillis)
    // Drizzle applies only what is newer than the last applied migration.
    if (!found && folderMillis < latest)
      return [`${name} is older than the last applied one, so Drizzle skips it: regenerate it.`]
    if (!found) return [`${name} has not been applied.`]
    return found === hash ? [] : [`${name} was applied with different SQL.`]
  })
}

/** Reads history in a read-only transaction. Never migrates, and never logs a raw error,
 * which could carry the connection string.
 * @param {string} connectionString
 * @returns {Promise<AppliedMigration[] | null>}
 */
async function appliedMigrations(connectionString) {
  const { default: pg } = await import("pg")
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 10_000,
  })
  await client.connect()
  try {
    await client.query("begin read only")
    const table = await client.query(
      "select to_regclass('drizzle.__drizzle_migrations') is not null as found"
    )
    if (!table.rows[0].found) return null
    return (await client.query("select hash, created_at from drizzle.__drizzle_migrations")).rows
  } finally {
    await client.end()
  }
}

async function main() {
  const url = process.env.MIGRATION_CHECK_DATABASE_URL
  if (!url) {
    console.log(
      "::warning title=Migration check skipped::Add MIGRATION_CHECK_DATABASE_URL to this GitHub environment to block deploys that are ahead of the database."
    )
    return
  }
  const required = readMigrationFiles({ migrationsFolder: "drizzle" })
  let applied
  try {
    applied = await appliedMigrations(url)
  } catch {
    throw new Error("Could not read migration history. Check MIGRATION_CHECK_DATABASE_URL.")
  }
  const problems = migrationProblems(required, applied)
  if (problems.length)
    throw new Error(
      `${problems.join(" ")} Bring the database up to date, then rerun the deployment.`
    )
  console.log(`All ${required.length} migrations are applied.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
