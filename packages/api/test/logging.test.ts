import { Pool } from 'pg'
import { expect, it, vi } from 'vitest'
import { createApp } from '../src/app'
import type { Config } from '../src/config'

const config: Config = {
  port: 8787,
  databaseUrl: 'postgres://postgres:postgres@localhost:54329/postgres',
  sessionSecret: 'test-secret',
  householdId: 'theo',
  householdSubjects: ['alice'],
  oidcIssuer: 'https://idp.example.test',
  oidcClientId: 'theo-client',
  oidcClientSecret: 'client-secret',
  baseUrl: 'https://theo.example.test',
  sseTickMs: 2000,
  authBypassSubjects: ['alice'],
}

it('logs one line per non-probe request, with the subject when authenticated', async () => {
  const db = new Pool({ connectionString: config.databaseUrl })
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})

  try {
    const app = createApp({ db, config })

    await app.request('/healthz')
    expect(log).not.toHaveBeenCalled()

    const unauthed = await app.request('/api/events?since=0')
    expect(unauthed.status).toBe(401)
    expect(log).toHaveBeenCalledTimes(1)
    const line = String(log.mock.calls[0][0])
    expect(line).toContain('GET /api/events')
    expect(line).toContain('401')
    expect(line).toMatch(/\b\d+ms\b/)
    expect(line).not.toContain('sub=')

    const bypass = await app.request('/auth/bypass?sub=alice')
    const cookie = (bypass.headers.get('set-cookie') ?? '').split(';')[0]
    await app.request('/api/me', { headers: { cookie } })
    const authedLine = String(log.mock.calls[log.mock.calls.length - 1][0])
    expect(authedLine).toContain('GET /api/me')
    expect(authedLine).toContain('sub=alice')
  } finally {
    await db.end()
    vi.restoreAllMocks()
  }
})
