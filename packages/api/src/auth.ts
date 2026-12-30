import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Context, Hono, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import type { Config } from './config'

declare module 'hono' {
  interface ContextVariableMap {
    sub: string
  }
}

export const SESSION_COOKIE = 'theo_session'
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

const STATE_TTL_MS = 10 * 60 * 1000
// Single-instance API: bound pending login states and evict-oldest when full.
const MAX_PENDING_STATES = 1000
const states = new Map<string, number>()
const discoveryCache = new Map<string, Promise<OidcDiscovery>>()

interface OidcDiscovery {
  authorization_endpoint: string
  token_endpoint: string
  userinfo_endpoint: string
}

type SessionResult =
  | { status: 'ok'; sub: string }
  | { status: 'invalid' }
  | { status: 'forbidden' }

function callbackUrl(config: Config): string {
  return `${config.baseUrl.replace(/\/+$/, '')}/auth/callback`
}

function consumeState(state: string): boolean {
  const issuedAt = states.get(state)
  if (issuedAt === undefined) return false

  states.delete(state)
  return Date.now() - issuedAt < STATE_TTL_MS
}

async function discover(config: Config): Promise<OidcDiscovery> {
  const issuer = config.oidcIssuer.replace(/\/+$/, '')
  const cached = discoveryCache.get(issuer)
  if (cached) return cached

  const pending = fetch(`${issuer}/.well-known/openid-configuration`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`OIDC discovery returned ${response.status}`)
      const body: unknown = await response.json()
      if (!body || typeof body !== 'object') throw new Error('Invalid OIDC discovery response')

      const discovery = body as Record<string, unknown>
      if (
        typeof discovery.authorization_endpoint !== 'string' ||
        typeof discovery.token_endpoint !== 'string' ||
        typeof discovery.userinfo_endpoint !== 'string'
      ) {
        throw new Error('Incomplete OIDC discovery response')
      }

      return {
        authorization_endpoint: discovery.authorization_endpoint,
        token_endpoint: discovery.token_endpoint,
        userinfo_endpoint: discovery.userinfo_endpoint,
      }
    })
    .catch((error: unknown) => {
      discoveryCache.delete(issuer)
      throw error
    })

  discoveryCache.set(issuer, pending)
  return pending
}

function sessionValue(sub: string, secret: string): string {
  const payload = `${sub}.${Date.now() + SESSION_MAX_AGE_SECONDS * 1000}`
  const encodedPayload = Buffer.from(payload, 'utf8').toString('base64url')
  const signature = createHmac('sha256', secret).update(payload, 'utf8').digest('base64url')
  return `${encodedPayload}.${signature}`
}

function setSessionCookie(c: Context, sub: string, secret: string): void {
  c.header(
    'Set-Cookie',
    `${SESSION_COOKIE}=${sessionValue(sub, secret)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  )
}

function clearSessionCookie(c: Context): void {
  c.header(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
  )
}

function signaturesEqual(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, 'utf8')
  const expectedBytes = Buffer.from(expected, 'utf8')
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes)
}

function authenticate(c: Context, config: Config): SessionResult {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return { status: 'invalid' }

  const parts = token.split('.')
  if (parts.length !== 2) return { status: 'invalid' }
  const [encodedPayload, signature] = parts
  if (!encodedPayload || !signature) return { status: 'invalid' }
  if (!/^[A-Za-z0-9_-]+$/.test(encodedPayload) || !/^[A-Za-z0-9_-]+$/.test(signature)) {
    return { status: 'invalid' }
  }

  let payload: string
  try {
    payload = Buffer.from(encodedPayload, 'base64url').toString('utf8')
  } catch {
    return { status: 'invalid' }
  }

  const expectedSignature = createHmac('sha256', config.sessionSecret)
    .update(payload, 'utf8')
    .digest('base64url')
  if (!signaturesEqual(signature, expectedSignature)) return { status: 'invalid' }

  const separator = payload.lastIndexOf('.')
  if (separator <= 0) return { status: 'invalid' }
  const sub = payload.slice(0, separator)
  const expiresAt = Number(payload.slice(separator + 1))
  if (!sub || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
    return { status: 'invalid' }
  }

  if (!config.householdSubjects.includes(sub)) return { status: 'forbidden' }
  return { status: 'ok', sub }
}

export function requireAuth(config: Config): MiddlewareHandler {
  return async (c, next) => {
    const session = authenticate(c, config)
    if (session.status === 'invalid') return c.json({ error: 'Unauthorized' }, 401)
    if (session.status === 'forbidden') return c.json({ error: 'Forbidden' }, 403)

    c.set('sub', session.sub)
    await next()
  }
}

export function registerAuthRoutes(app: Hono, config: Config): void {
  app.get('/auth/login', async (c) => {
    try {
      const discovery = await discover(config)
      const authorize = new URL(discovery.authorization_endpoint)
      authorize.searchParams.set('client_id', config.oidcClientId)
      authorize.searchParams.set('redirect_uri', callbackUrl(config))
      authorize.searchParams.set('response_type', 'code')
      authorize.searchParams.set('scope', 'openid')

      // Evict-oldest keeps this single-instance map bounded under login floods.
      while (states.size >= MAX_PENDING_STATES) {
        const oldestState = states.keys().next().value
        if (oldestState === undefined) break
        states.delete(oldestState)
      }
      const state = randomBytes(32).toString('base64url')
      states.set(state, Date.now())
      authorize.searchParams.set('state', state)
      return c.redirect(authorize.toString(), 302)
    } catch (error) {
      console.error('OIDC login discovery/authorize redirect failed', error)
      return c.text('OIDC discovery failed', 502)
    }
  })

  app.get('/auth/callback', async (c) => {
    const state = c.req.query('state')
    const code = c.req.query('code')
    if (!state || !code || !consumeState(state)) return c.text('Bad request', 400)

    try {
      const discovery = await discover(config)
      const tokenResponse = await fetch(discovery.token_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: callbackUrl(config),
          client_id: config.oidcClientId,
          client_secret: config.oidcClientSecret,
        }),
      })
      if (!tokenResponse.ok) return c.text('Token exchange failed', 502)

      const token: unknown = await tokenResponse.json()
      if (!token || typeof token !== 'object') return c.text('Invalid token response', 502)
      const accessToken = (token as Record<string, unknown>).access_token
      if (typeof accessToken !== 'string' || !accessToken) {
        return c.text('Invalid token response', 502)
      }

      const userinfoResponse = await fetch(discovery.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!userinfoResponse.ok) return c.text('Userinfo request failed', 502)

      const userinfo: unknown = await userinfoResponse.json()
      if (!userinfo || typeof userinfo !== 'object') return c.text('Invalid userinfo response', 502)
      const sub = (userinfo as Record<string, unknown>).sub
      if (typeof sub !== 'string' || !sub) return c.text('Invalid userinfo response', 502)
      if (!config.householdSubjects.includes(sub)) {
        console.error('subject not in household — add this sub to HOUSEHOLD_SUBJECTS', sub)
        return c.text('Forbidden', 403)
      }

      setSessionCookie(c, sub, config.sessionSecret)
      return c.redirect('/', 302)
    } catch (error) {
      console.error('OIDC token exchange/userinfo failed', error)
      return c.text('OIDC callback failed', 502)
    }
  })

  app.post('/auth/logout', (c) => {
    clearSessionCookie(c)
    return c.redirect('/', 302)
  })

  if (config.authBypassSubjects.length > 0) {
    app.get('/auth/bypass', (c) => {
      const sub = c.req.query('sub')
      if (!sub || !config.authBypassSubjects.includes(sub)) return c.text('Forbidden', 403)

      setSessionCookie(c, sub, config.sessionSecret)
      return c.redirect('/', 302)
    })
  }

  const requireApiAuth = requireAuth(config)
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/me') {
      await next()
      return
    }
    return requireApiAuth(c, next)
  })

  app.get('/api/me', (c) => {
    const session = authenticate(c, config)
    if (session.status === 'invalid') return c.json({ error: 'Unauthorized' }, 401)
    if (session.status === 'forbidden') return c.json({ error: 'Forbidden' }, 403)
    c.set('sub', session.sub)
    return c.json({ sub: session.sub })
  })
}
