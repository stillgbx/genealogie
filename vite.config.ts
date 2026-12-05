import type { ServerResponse } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

const DATA_DIR = fileURLToPath(new URL('./data', import.meta.url))
const MIME: Record<string, string> = {
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf',
}

// The real tree lives in `data/` (gitignored) and is served under /data/ by the dev and preview
// servers ONLY: it is never copied into `dist`, so a build can be published without leaking it.
// Without `data/tree.json` the app falls back to the fictitious tree in `public/demo/`; `DEMO=1`
// forces that fallback, to check the interface without opening the real tree.
const privateData: Plugin = {
  name: 'genealogie-private-data',
  configureServer(server) { server.middlewares.use('/data', process.env.DEMO ? hideData : serveData) },
  configurePreviewServer(server) { server.middlewares.use('/data', process.env.DEMO ? hideData : serveData) },
}
// Vite also serves the files of the project root as they are: every /data request is answered
// here, never passed on.
function hideData(_req: unknown, res: ServerResponse) {
  res.statusCode = 404
  res.end()
}
function serveData(req: { url?: string }, res: ServerResponse) {
  const rel = normalize(decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/'))
  const file = join(DATA_DIR, rel)
  // The tree and its media only: never the accounts file, the session secret or the backups.
  const served = file === join(DATA_DIR, 'tree.json') || file.startsWith(join(DATA_DIR, 'media') + sep)
  if (!served || !MIME[extname(file).toLowerCase()] || !existsSync(file) || !statSync(file).isFile()) return hideData(req, res)
  res.setHeader('Content-Type', MIME[extname(file).toLowerCase()]!)
  res.setHeader('Cache-Control', 'no-store')
  createReadStream(file).pipe(res)
}

export default defineConfig({
  plugins: [vue(), privateData],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // data/ is reachable only through the route above, not through Vite's own file serving (/@fs/…).
  server: { port: Number(process.env.PORT ?? 5183), fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**'] } },
  build: { target: 'es2022' },
})
