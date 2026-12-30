import { serve } from '@hono/node-server'
import { createApp } from './app'
import { loadConfig } from './config'
import { createPool } from './db'
import { runMigrations } from './migrate'

const config = loadConfig(process.env)
const db = createPool(config)

await runMigrations(db)

const app = createApp({ db, config })
serve({ fetch: app.fetch, port: config.port })
console.log(`theo-api listening on :${config.port}`)
