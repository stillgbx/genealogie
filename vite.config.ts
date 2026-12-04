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
// Without `data/tree.json` the app falls back to the fictitious tree in `public/demo/`.
const privateData: Plugin = {
  name: 'genealogie-private-data',
  configureServer(server) { server.middlewares.use('/data', serveData) },
  configurePreviewServer(server) { server.middlewares.use('/data', serveData) },
}
function serveData(req: { url?: string }, res: ServerResponse, next: () => void) {
  const rel = normalize(decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/'))
  const file = join(DATA_DIR, rel)
  if (!file.startsWith(DATA_DIR + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404
    res.end()
    return
  }
  if (!MIME[extname(file).toLowerCase()]) return next()
  res.setHeader('Content-Type', MIME[extname(file).toLowerCase()]!)
  res.setHeader('Cache-Control', 'no-store')
  createReadStream(file).pipe(res)
}

export default defineConfig({
  plugins: [vue(), privateData],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: Number(process.env.PORT ?? 5183) },
  build: { target: 'es2022' },
})
