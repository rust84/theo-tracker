import { serve } from '@hono/node-server'
import { Hono } from 'hono'

export interface StubIdp {
  origin: string
  setSub: (sub: string) => void
  close: () => Promise<void>
}

export async function startStubIdp(initialSub = 'alice'): Promise<StubIdp> {
  let sub = initialSub
  let origin = ''
  const app = new Hono()

  app.get('/.well-known/openid-configuration', (c) => c.json({
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    userinfo_endpoint: `${origin}/userinfo`,
  }))

  app.get('/authorize', (c) => {
    const redirectUri = c.req.query('redirect_uri')
    const state = c.req.query('state')
    if (!redirectUri || !state) return c.text('Bad request', 400)

    const target = new URL(redirectUri)
    target.searchParams.set('code', 'code-1')
    target.searchParams.set('state', state)
    return c.redirect(target.toString(), 302)
  })

  app.post('/token', async (c) => {
    await c.req.text()
    return c.json({ access_token: 'access-token-1', token_type: 'Bearer' })
  })

  app.get('/userinfo', (c) => c.json({ sub }))

  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 })
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Stub IdP did not bind to a TCP port')
  }
  origin = `http://127.0.0.1:${address.port}`

  return {
    origin,
    setSub: (value) => {
      sub = value
    },
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error)
        else resolve()
      })
    }),
  }
}
