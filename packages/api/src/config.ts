export interface Config {
  port: number
  databaseUrl: string
  sessionSecret: string
  householdId: string
  householdSubjects: string[]
  oidcIssuer: string
  oidcClientId: string
  oidcClientSecret: string
  baseUrl: string
  sseTickMs: number
  authBypassSubjects: string[]
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

function list(value: string | undefined): string[] {
  return value?.split(',').map((item) => item.trim()).filter(Boolean) ?? []
}

function numberValue(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) {
    throw new Error(`${name} must be a number`)
  }
  return parsed
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const bypassEnabled = env.NODE_ENV === 'test' || env.NODE_ENV === 'development'

  return {
    port: numberValue(env.PORT, 8787, 'PORT'),
    databaseUrl: required(env, 'DATABASE_URL'),
    sessionSecret: required(env, 'SESSION_SECRET'),
    householdId: env.HOUSEHOLD_ID || 'theo',
    householdSubjects: list(required(env, 'HOUSEHOLD_SUBJECTS')),
    oidcIssuer: required(env, 'OIDC_ISSUER'),
    oidcClientId: required(env, 'OIDC_CLIENT_ID'),
    oidcClientSecret: required(env, 'OIDC_CLIENT_SECRET'),
    baseUrl: required(env, 'BASE_URL'),
    sseTickMs: Math.max(100, numberValue(env.SSE_TICK_MS, 2000, 'SSE_TICK_MS')),
    authBypassSubjects: bypassEnabled ? list(env.AUTH_BYPASS_SUBJECTS) : [],
  }
}
