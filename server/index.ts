import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandler } from './app.ts'
import { createSystem } from './system.ts'

// Starts the home server:   npm run build && npm start   (or npm run serve, supervised: updates from the app)
//
// The settings below come from the environment, or from a `.env` file at the root of the clone (never
// versioned; see .env.example). The environment wins over the file.
//
//   PORT=8789            listening port
//   HOST=0.0.0.0         listening address (127.0.0.1 behind a reverse proxy on the same machine)
//   TRUST_PROXY=1        behind a reverse proxy (HTTPS): trust its X-Forwarded-For / -Proto
//   USERS_FILE           accounts file, default data/users.json (npm run user)
//   SESSION_SECRET       signs the sessions; default: generated once into data/.session-secret

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'))
const dataDir = resolve(root, 'data')
const distDir = resolve(root, 'dist')

function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  const file = join(dataDir, '.session-secret')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('base64url'), { mode: 0o600 })
  return readFileSync(file, 'utf8').trim()
}

if (!existsSync(join(distDir, 'index.html'))) {
  console.error('[server] dist/ is missing: run npm run build first')
  process.exit(1)
}
const usersFile = resolve(process.env.USERS_FILE ?? join(dataDir, 'users.json'))
if (!existsSync(usersFile)) console.warn(`[server] no accounts file (${usersFile}): create one with npm run user -- add <name>`)

// Started by server/supervisor.ts (npm run serve): an IPC channel to it, to update and to stop.
const send = process.send ? (m: object) => void process.send?.(m) : undefined
const system = createSystem(root, join(root, '.state', 'update-status.json'), send)
const handle = createHandler({ distDir, dataDir, usersFile, secret: secret(), trustProxy: process.env.TRUST_PROXY === '1', system })
const port = Number(process.env.PORT ?? 8789)
const host = process.env.HOST ?? '0.0.0.0'

const server = createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    console.error('[server]', req.method, req.url?.split('?')[0], e instanceof Error ? e.message : e)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  })
}).listen(port, host, () => {
  console.log(`[server] http://${host}:${port}${send ? ' (supervised)' : ''}`)
  send?.({ type: 'ready' })
})

function shutdown(reason: string) {
  console.log(`[server] stopping (${reason})`)
  server.close(() => process.exit(0))
  server.closeAllConnections()
}
if (send) {
  process.on('message', (m: { type?: string }) => { if (m?.type === 'shutdown') shutdown('supervisor') })
  process.on('disconnect', () => shutdown('supervisor gone'))
}
