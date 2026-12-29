import { createHmac } from 'node:crypto'
import { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../src/app'
import type { Config } from '../src/config'
import { startStubIdp, type StubIdp } from './stub-idp'

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
const db = new Pool({ connectionString: 'postgres://postgres:postgres@localhost:54329/postgres' })
const config: Config = {
  port: 8787,
  databaseUrl: 'postgres://postgres:postgres@localhost:54329/postgres',
  sessionSecret: 'test-secret',
  householdId: 'theo',
  householdSubjects: ['alice', 'bob'],
  oidcIssuer: 'http://127.0.0.1',
  oidcClientId: 'theo-client',
  oidcClientSecret: 'client-secret',
  baseUrl: 'https://theo.example.test',
  sseTickMs: 2000,
  authBypassSubjects: ['alice'],
}

let idp: StubIdp

beforeAll(async () => {
  idp = await startStubIdp()
  config.oidcIssuer = idp.origin
})

beforeEach(() => {
  idp.setSub('alice')
})

afterAll(async () => {
  await db.end()
  await idp.close()
})

function makeApp(overrides: Partial<Config> = {}) {
  return createApp({ db, config: { ...config, ...overrides } })
}

function makeSessionCookie(sub: string, secret = config.sessionSecret): string {
  const payload = `${sub}.${Date.now() + SESSION_MAX_AGE_SECONDS * 1000}`
  const encodedPayload = Buffer.from(payload).toString('base64url')
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${encodedPayload}.${signature}`
}

function requestWithSession(path: string, sub = 'alice') {
  return makeApp().request(path, {
    headers: { Cookie: `theo_session=${makeSessionCookie(sub)}` },
  })
}

async function beginLogin(app: ReturnType<typeof createApp>): Promise<string> {
  const response = await app.request('/auth/login')
  expect(response.status).toBe(302)
  const location = response.headers.get('location')
  expect(location).toBeTruthy()
  const state = new URL(location!).searchParams.get('state')
  expect(state).toBeTruthy()
  return state!
}

function expectSessionCookie(cookie: string | null): void {
  expect(cookie).toBeTruthy()
  expect(cookie).toContain('theo_session=')
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('Secure')
  expect(cookie).toContain('SameSite=Lax')
  expect(cookie).toContain('Path=/')
  expect(cookie).toContain(`Max-Age=${SESSION_MAX_AGE_SECONDS}`)
}

it('401 without a cookie', async () => {
  const response = await makeApp().request('/api/events')

  expect(response.status).toBe(401)
})

it('200 with a valid session cookie for an allowed subject', async () => {
  const response = await requestWithSession('/api/me')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ sub: 'alice' })
})

it('403 for a valid cookie whose sub is not in householdSubjects', async () => {
  const response = await requestWithSession('/api/me', 'mallory')

  expect(response.status).toBe(403)
})

it('401 for a tampered cookie (bad signature)', async () => {
  const cookie = makeSessionCookie('alice')
  const tampered = `${cookie.slice(0, -1)}${cookie.endsWith('A') ? 'B' : 'A'}`
  const response = await makeApp().request('/api/events', {
    headers: { Cookie: `theo_session=${tampered}` },
  })

  expect(response.status).toBe(401)
})

it('login redirects to the IdP authorize URL with state', async () => {
  const response = await makeApp().request('/auth/login')

  expect(response.status).toBe(302)
  const location = response.headers.get('location')
  expect(location).toBeTruthy()
  const authorize = new URL(location!)
  expect(authorize.origin + authorize.pathname).toBe(`${idp.origin}/authorize`)
  expect(authorize.searchParams.get('state')).toBeTruthy()
  expect(authorize.searchParams.get('client_id')).toBe(config.oidcClientId)
  expect(authorize.searchParams.get('redirect_uri')).toBe(`${config.baseUrl}/auth/callback`)
})

it('callback exchanges code and sets the session cookie', async () => {
  const app = makeApp()
  const state = await beginLogin(app)
  const response = await app.request(`/auth/callback?code=code-1&state=${encodeURIComponent(state)}`)

  expect(response.status).toBe(302)
  const cookie = response.headers.get('set-cookie')
  expectSessionCookie(cookie)

  const me = await app.request('/api/me', {
    headers: { Cookie: cookie!.split(';', 1)[0] },
  })
  expect(me.status).toBe(200)
  expect(await me.json()).toEqual({ sub: 'alice' })
})

it('callback rejects state replay without a cookie', async () => {
  const app = makeApp()
  const state = await beginLogin(app)
  const callbackPath = `/auth/callback?code=code-1&state=${encodeURIComponent(state)}`
  const first = await app.request(callbackPath)
  expect(first.status).toBe(302)

  const replay = await app.request(callbackPath)
  expect(replay.status).toBe(400)
  expect(replay.headers.get('set-cookie')).toBeNull()
})

it('callback rejects state at the 10-minute expiry boundary', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(0)
  try {
    const app = makeApp()
    const state = await beginLogin(app)
    now.mockReturnValue(10 * 60 * 1000)

    const response = await app.request(`/auth/callback?code=code-1&state=${encodeURIComponent(state)}`)
    expect(response.status).toBe(400)
    expect(response.headers.get('set-cookie')).toBeNull()
  } finally {
    now.mockRestore()
  }
})

it('callback rejects a subject outside the household with 403 and no cookie', async () => {
  const app = makeApp()
  const state = await beginLogin(app)
  idp.setSub('mallory')

  const response = await app.request(`/auth/callback?code=code-1&state=${encodeURIComponent(state)}`)

  expect(response.status).toBe(403)
  expect(response.headers.get('set-cookie')).toBeNull()
})

it('callback with an unknown state returns 400', async () => {
  const response = await makeApp().request('/auth/callback?code=code-1&state=unknown-state')

  expect(response.status).toBe(400)
  expect(response.headers.get('set-cookie')).toBeNull()

  const missingState = await makeApp().request('/auth/callback?code=code-1')
  expect(missingState.status).toBe(400)
})

it('bypass route sets a session only for listed subjects when enabled', async () => {
  const allowed = await makeApp().request('/auth/bypass?sub=alice')
  expect(allowed.status).toBe(302)
  const cookie = allowed.headers.get('set-cookie')
  expectSessionCookie(cookie)

  const me = await makeApp().request('/api/me', {
    headers: { Cookie: cookie!.split(';', 1)[0] },
  })
  expect(me.status).toBe(200)
  expect(await me.json()).toEqual({ sub: 'alice' })

  const denied = await makeApp().request('/auth/bypass?sub=mallory')
  expect(denied.status).toBe(403)
  expect(denied.headers.get('set-cookie')).toBeNull()

  const disabled = await makeApp({ authBypassSubjects: [] }).request('/auth/bypass?sub=alice')
  expect(disabled.status).toBe(404)
  expect(disabled.headers.get('set-cookie')).toBeNull()
})

it('logout clears the session cookie', async () => {
  const response = await makeApp().request('/auth/logout', { method: 'POST' })

  expect(response.status).toBe(302)
  const cookie = response.headers.get('set-cookie')
  expect(cookie).toContain('theo_session=;')
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('Secure')
  expect(cookie).toContain('SameSite=Lax')
  expect(cookie).toContain('Path=/')
  expect(cookie).toContain('Max-Age=0')
})

it('login state map evicts the oldest entry at the cap', async () => {
  vi.resetModules()
  try {
    const { createApp: createFreshApp } = await import('../src/app')
    const app = createFreshApp({ db, config })
    const firstLogin = await app.request('/auth/login')
    expect(firstLogin.status).toBe(302)
    const firstState = new URL(firstLogin.headers.get('location')!).searchParams.get('state')!

    for (let i = 0; i < 1000; i += 1) {
      const response = await app.request('/auth/login')
      expect(response.status).toBe(302)
    }

    const oldest = await app.request(`/auth/callback?code=code-1&state=${encodeURIComponent(firstState)}`)
    expect(oldest.status).toBe(400)
    expect(oldest.headers.get('set-cookie')).toBeNull()
  } finally {
    vi.resetModules()
  }
})
