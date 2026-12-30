import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'

const requiredEnv: NodeJS.ProcessEnv = {
  DATABASE_URL: 'postgres://postgres:postgres@localhost:54329/postgres',
  SESSION_SECRET: 'test-secret',
  HOUSEHOLD_SUBJECTS: 'a,b',
  OIDC_ISSUER: 'https://idp.example.test',
  OIDC_CLIENT_ID: 'theo-client',
  OIDC_CLIENT_SECRET: 'client-secret',
  BASE_URL: 'https://theo.example.test',
}

describe('loadConfig', () => {
  it('parses required values and applies defaults', () => {
    expect(loadConfig(requiredEnv)).toEqual({
      port: 8787,
      databaseUrl: requiredEnv.DATABASE_URL,
      sessionSecret: 'test-secret',
      householdId: 'theo',
      householdSubjects: ['a', 'b'],
      oidcIssuer: 'https://idp.example.test',
      oidcClientId: 'theo-client',
      oidcClientSecret: 'client-secret',
      baseUrl: 'https://theo.example.test',
      sseTickMs: 2000,
      authBypassSubjects: [],
    })
  })

  it('parses optional overrides', () => {
    const config = loadConfig({
      ...requiredEnv,
      PORT: '9000',
      SSE_TICK_MS: '250',
      HOUSEHOLD_ID: 'theo',
    })

    expect(config).toMatchObject({ port: 9000, sseTickMs: 250, householdId: 'theo' })
  })

  it('clamps the SSE tick to a minimum of 100ms', () => {
    expect(loadConfig({ ...requiredEnv, SSE_TICK_MS: '0' }).sseTickMs).toBe(100)
    expect(loadConfig({ ...requiredEnv, SSE_TICK_MS: '99' }).sseTickMs).toBe(100)
  })

  it('throws when SESSION_SECRET is missing', () => {
    expect(() => loadConfig({ ...requiredEnv, SESSION_SECRET: undefined })).toThrow(/SESSION_SECRET/)
  })

  it('leaves auth bypass empty when NODE_ENV is unset or production', () => {
    expect(loadConfig({ ...requiredEnv, AUTH_BYPASS_SUBJECTS: 'a,b' }).authBypassSubjects).toEqual([])
    expect(loadConfig({
      ...requiredEnv,
      NODE_ENV: 'production',
      AUTH_BYPASS_SUBJECTS: 'a,b',
    }).authBypassSubjects).toEqual([])
  })

  it('enables auth bypass subjects in test and development', () => {
    for (const NODE_ENV of ['test', 'development']) {
      expect(loadConfig({
        ...requiredEnv,
        NODE_ENV,
        AUTH_BYPASS_SUBJECTS: 'a,b',
      }).authBypassSubjects).toEqual(['a', 'b'])
    }
  })
})
