import { Pool } from 'pg'
import { expect, it, vi } from 'vitest'
import { createApp } from '../src/app'
import type { Config } from '../src/config'

const config: Config = {
  port: 8787,
  databaseUrl: 'postgres://postgres:postgres@localhost:54329/postgres',
  sessionSecret: 'test-secret',
  householdId: 'theo',
  householdSubjects: ['a', 'b'],
  oidcIssuer: 'https://idp.example.test',
  oidcClientId: 'theo-client',
  oidcClientSecret: 'client-secret',
  baseUrl: 'https://theo.example.test',
  sseTickMs: 2000,
  authBypassSubjects: [],
}

it('returns 200 {ok: true} without a cookie or database query', async () => {
  const db = new Pool({ connectionString: config.databaseUrl })
  const query = vi.spyOn(db, 'query')

  try {
    const app = createApp({ db, config })
    const response = await app.request('/healthz')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(query).not.toHaveBeenCalled()
  } finally {
    await db.end()
    vi.restoreAllMocks()
  }
})
