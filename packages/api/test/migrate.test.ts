import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../src/migrate'

const databaseUrl = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:54329/postgres'
const databaseName = `theo_migrate_${randomUUID().replaceAll('-', '')}`

describe('runMigrations', () => {
  let admin: Pool | undefined
  let db: Pool | undefined
  let databaseCreated = false

  beforeAll(async () => {
    admin = new Pool({ connectionString: databaseUrl })
    await admin.query(`CREATE DATABASE "${databaseName}"`)
    databaseCreated = true

    const url = new URL(databaseUrl)
    url.pathname = `/${databaseName}`
    db = new Pool({ connectionString: url.toString() })
    await runMigrations(db)
  })

  afterAll(async () => {
    try {
      await db?.end()
    } finally {
      if (admin && databaseCreated) {
        await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`)
        await admin.end()
      }
    }
  })

  it('creates the events and households tables', async () => {
    const result = await db!.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('events', 'households')
    `)

    expect(result.rows.map((row) => row.table_name).sort()).toEqual(['events', 'households'])
  })

  it('adds a nullable replaces_id column to events', async () => {
    const result = await db!.query<{ column_name: string; is_nullable: string }>(`
      SELECT column_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'events'
        AND column_name = 'replaces_id'
    `)

    expect(result.rows).toEqual([{ column_name: 'replaces_id', is_nullable: 'YES' }])
  })

  it('does not reapply migrations on a second run', async () => {
    const before = await db!.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM schema_migrations',
    )
    expect(before.rows[0].count).toBeGreaterThan(0)

    await runMigrations(db!)

    const after = await db!.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM schema_migrations',
    )
    expect(after.rows[0].count).toBe(before.rows[0].count)
  })

  it("allows 'sleep' in the events type check", async () => {
    const result = await db!.query<{ constraint_definition: string }>(`
      SELECT pg_get_constraintdef(oid) AS constraint_definition
      FROM pg_constraint
      WHERE conname = 'events_type_check'
    `)
    expect(result.rows[0]?.constraint_definition).toContain("'sleep'")
  })
})
