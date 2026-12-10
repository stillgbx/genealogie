import { readFile, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream as WebStream } from 'node:stream/web'
import { createMcpHandler, McpServer, type McpRequestContext } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { parseTree, type Person, type Tree } from '../src/model/schema.ts'
import { displayName, lifespan } from '../src/lib/format.ts'
import { sosaNumbers, sosaPlace } from '../src/lib/lineage.ts'
import { pruneTree } from '../src/lib/prune.ts'
import { relationsOf } from '../src/lib/relations.ts'
import { readPrefs } from './prefs.ts'

// The MCP server on `/mcp` (Streamable HTTP, stateless: one instance per request, 2025 clients served
// too): the tree, read only, for an assistant. The access token (oauth.ts) names the account; the
// tree is the one that account sees, without what its pruning hides.

const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
const fail = (message: string) => ({ content: [{ type: 'text' as const, text: message }], isError: true })

/** Lower case, without accents: `Émile` is found as `emile`. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const brief = (p: Person) => ({ id: p.id, name: displayName(p), sex: p.sex, lifespan: lifespan(p) || undefined })

function overview(tree: Tree) {
  const surnames = new Map<string, number>()
  for (const p of tree.persons) if (p.surname) surnames.set(p.surname, (surnames.get(p.surname) ?? 0) + 1)
  const years = [...tree.persons.flatMap((p) => p.events), ...tree.unions.flatMap((u) => u.events)]
    .flatMap((e) => (e.date ? [Number(e.date.value.slice(0, 4))] : []))
  const root = tree.persons.find((p) => p.id === tree.root)
  return {
    title: tree.title || undefined,
    root: root && brief(root),
    persons: tree.persons.length,
    unions: tree.unions.length,
    sources: tree.sources.length,
    years: years.length ? { from: Math.min(...years), to: Math.max(...years) } : undefined,
    surnames: [...surnames].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([surname, persons]) => ({ surname, persons })),
  }
}

function search(tree: Tree, query: string, place: string | undefined, limit: number) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const where = place ? fold(place) : undefined
  return tree.persons.filter((p) => {
    const names = fold([...p.given, p.usual ?? '', p.surname].join(' '))
    return words.every((w) => names.includes(w)) && (!where || p.events.some((e) => e.place && fold(e.place.name).includes(where)))
  }).slice(0, limit).map((p) => {
    const at = (type: string) => p.events.find((e) => e.type === type)?.place?.name
    return { ...brief(p), born: at('birth') ?? at('baptism'), died: at('death') ?? at('burial') }
  })
}

function person(tree: Tree, id: string) {
  const p = tree.persons.find((x) => x.id === id)
  if (!p) return null
  const rel = relationsOf(tree, id)
  const cited = new Set([
    ...p.events.flatMap((e) => e.sources), ...p.notes.flatMap((n) => n.sources),
    ...rel.unions.flatMap(({ union }) => [...union.events.flatMap((e) => e.sources), ...union.children.flatMap((c) => c.sources)]),
    ...tree.unions.flatMap((u) => u.children.filter((c) => c.person === id).flatMap((c) => c.sources)),
  ])
  const media = new Map(tree.media.map((m) => [m.id, m]))
  return {
    id: p.id, sex: p.sex, given: p.given, usual: p.usual, surname: p.surname, living: p.living,
    events: p.events, notes: p.notes,
    media: p.media.flatMap((m) => { const item = media.get(m); return item ? [{ id: item.id, title: item.title, date: item.date }] : [] }),
    parents: rel.parents.map((l) => ({ ...brief(l.person), relation: l.relation, uncertain: l.uncertain || undefined })),
    unions: rel.unions.map(({ union, partner, children }) => ({
      id: union.id, type: union.type, events: union.events, partner: partner && brief(partner),
      children: children.map((l) => ({ ...brief(l.person), relation: l.relation, uncertain: l.uncertain || undefined })),
    })),
    siblings: rel.siblings.map((s) => ({ ...brief(s.person), half: s.half || undefined })),
    sources: tree.sources.filter((s) => cited.has(s.id)),
  }
}

function ancestors(tree: Tree, id: string, generations: number) {
  const byId = new Map(tree.persons.map((p) => [p.id, p]))
  return [...sosaNumbers(tree, id)].flatMap(([pid, sosa]) => {
    const place = sosaPlace(sosa)
    const p = byId.get(pid)
    return p && place.generation <= generations ? [{ sosa, generation: place.generation, side: place.side, ...brief(p) }] : []
  }).sort((a, b) => a.sosa - b.sosa)
}

function descendants(tree: Tree, id: string, generations: number) {
  const byId = new Map(tree.persons.map((p) => [p.id, p]))
  const seen = new Set([id])
  const out: unknown[] = []
  let current = [id]
  for (let generation = 1; generation <= generations && current.length; generation++) {
    const next: string[] = []
    for (const u of tree.unions.filter((x) => x.partners.some((p) => current.includes(p)))) {
      for (const c of u.children) {
        const p = byId.get(c.person)
        if (!p || seen.has(c.person)) continue
        seen.add(c.person)
        next.push(c.person)
        out.push({ generation, ...brief(p), parents: u.partners, relation: c.relation })
      }
    }
    current = next
  }
  return out
}

const idSchema = z.string().min(1).max(200)

function buildServer(load: () => Promise<Tree>): McpServer {
  const server = new McpServer({ name: 'genealogie', version: '1.0.0' })
  const read = { readOnlyHint: true, openWorldHint: false }
  const unknown = (id: string) => fail(`No person with id "${id}" in this tree: find ids with search_persons.`)

  server.registerTool('get_tree_overview', {
    title: 'Tree overview',
    description: 'The family tree at a glance: its title, the root person (the one the tree centres on), how many persons, unions and sources it holds, the span of years of its events, and its most frequent surnames. A good first call.',
    inputSchema: z.object({}),
    annotations: read,
  }, async () => json(overview(await load())))

  server.registerTool('search_persons', {
    title: 'Search persons',
    description: 'Finds persons by name (given names, usual name, birth surname; case and accents ignored, every word must match) and optionally by a place where one of their events happened. Returns ids for get_person, get_ancestors and get_descendants, with lifespan and birth and death places.',
    inputSchema: z.object({
      query: z.string().max(200).describe('Words of the name, e.g. "jean fictif"; empty to match everyone (with place)'),
      place: z.string().max(200).optional().describe('Part of a place name (commune)'),
      limit: z.number().int().min(1).max(100).default(25),
    }),
    annotations: read,
  }, async ({ query, place, limit }) => json(search(await load(), query, place, limit)))

  server.registerTool('get_person', {
    title: 'Read a person',
    description: 'Everything the tree records about a person: names, events (date with its qualifier, place, detail, source ids), notes and stories, parents, unions with partner and children, siblings, and the full sources cited (type, repository, call number, URL, confidence: primary = the record itself was read, secondary = an index or transcription, unverified = family memory or someone else\'s tree). Dates are YYYY, YYYY-MM or YYYY-MM-DD, never more precise than the record.',
    inputSchema: z.object({ id: idSchema }),
    annotations: read,
  }, async ({ id }) => {
    const found = person(await load(), id)
    return found ? json(found) : unknown(id)
  })

  server.registerTool('get_ancestors', {
    title: 'Ancestors',
    description: 'The ancestors of a person (the root person by default) with their Sosa-Stradonitz number: the person is 1, the father of n is 2n, the mother 2n + 1; generation 1 = parents; side = paternal or maternal from the grandparents on.',
    inputSchema: z.object({
      id: idSchema.optional().describe('Defaults to the root person'),
      generations: z.number().int().min(1).max(20).default(6),
    }),
    annotations: read,
  }, async ({ id, generations }) => {
    const tree = await load()
    const start = id ?? tree.root
    if (!start || !tree.persons.some((p) => p.id === start)) return unknown(start ?? '')
    return json(ancestors(tree, start, generations))
  })

  server.registerTool('get_descendants', {
    title: 'Descendants',
    description: 'The descendants of a person, generation by generation (1 = children), each with the ids of the parents of the union they were born of and the kind of link (biological, adopted, foster).',
    inputSchema: z.object({ id: idSchema, generations: z.number().int().min(1).max(10).default(3) }),
    annotations: read,
  }, async ({ id, generations }) => {
    const tree = await load()
    return tree.persons.some((p) => p.id === id) ? json(descendants(tree, id, generations)) : unknown(id)
  })

  return server
}

/** The `/mcp` endpoint: `serve` answers a request whose access token named `user`. */
export function createMcp(dataDir: string) {
  const file = join(dataDir, 'tree.json')
  let cache: { mtime: number; tree: Tree } | undefined
  const loadTree = async (): Promise<Tree> => {
    const mtime = (await stat(file)).mtimeMs
    if (cache?.mtime !== mtime) {
      const parsed = parseTree(JSON.parse(await readFile(file, 'utf8')))
      if (!parsed.tree) throw new Error('data/tree.json does not validate: run npm run check:data')
      cache = { mtime, tree: parsed.tree }
    }
    return cache.tree
  }
  const userOf = (ctx: McpRequestContext) => (typeof ctx.authInfo?.extra?.user === 'string' ? ctx.authInfo.extra.user : '')
  const handler = createMcpHandler((ctx) => buildServer(async () => {
    const tree = await loadTree()
    const { cuts, root } = await readPrefs(join(dataDir, 'prefs'), userOf(ctx))
    // Seen from the account's reference person when it has one.
    const seen = root && root !== tree.root && tree.persons.some((p) => p.id === root) ? { ...tree, root } : tree
    return cuts.length ? pruneTree(seen, cuts).tree : seen
  }), { responseMode: 'json' })

  return async function serve(req: IncomingMessage, res: ServerResponse, url: URL, user: string): Promise<void> {
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined && k !== 'content-length' && k !== 'host') headers.set(k, Array.isArray(v) ? v.join(', ') : v)
    }
    let body: string | undefined
    if (req.method === 'POST') {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req as AsyncIterable<Buffer>) {
        size += chunk.length
        if (size > 1 << 20) throw new Error('body too large')
        chunks.push(chunk)
      }
      body = Buffer.concat(chunks).toString()
    }
    const request = new Request(url, { method: req.method, headers, body })
    const response = await handler.fetch(request, { authInfo: { token: '', clientId: '', scopes: [], extra: { user } } })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (response.body) Readable.fromWeb(response.body as WebStream).pipe(res)
    else res.end()
  }
}
