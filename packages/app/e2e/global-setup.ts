import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const workspaceRoot = fileURLToPath(new URL('../../..', import.meta.url))
const composeFile = 'packages/api/docker-compose.test.yml'

export default function globalSetup(): void {
  execFileSync('docker', ['compose', '-f', composeFile, 'up', '-d', '--wait'], {
    cwd: workspaceRoot,
    stdio: 'inherit',
  })

  // Start each run with an empty test household so old events cannot satisfy
  // the cross-device assertions without a new sync.
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      composeFile,
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      "DO $$ BEGIN IF to_regclass('public.events') IS NOT NULL THEN TRUNCATE TABLE events, households RESTART IDENTITY CASCADE; END IF; END $$;",
    ],
    { cwd: workspaceRoot, stdio: 'inherit' },
  )
}
