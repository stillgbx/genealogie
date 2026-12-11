# AGENTS.md

Guidance for coding agents working in this repository. `CLAUDE.md` imports this file.

## What this is

A single-page app (Vue 3, Vue Router, Pinia, vue-i18n, Vite, Vitest, TypeScript) that displays a family tree from one JSON file, plus the research workflow that fills that file from public records.

The repository holds the technique only. The real family data lives in `data/` and is never versioned.

## 1. Personal data: the hard rule

Nothing that identifies the owner or their family goes into anything versioned: code, tests, fixtures, docs, commit messages, branch names.

- **Never**: real surnames or given names, dates and places of real events, addresses, photos, record transcriptions, URLs of a real person's record, or a fragment of `data/tree.json` pasted as an example.
- **Instead**: the invented family of `public/demo/tree.json` (surnames such as Fictif, Exemple, Démo; communes such as Villefictive), `example.org` URLs, placeholder call numbers.
- Real values stay in `data/` (gitignored) and in the untracked `.private-denylist`.
- `scripts/check-private.mjs` refuses a commit or a commit message that adds a file under `data/`, a surname of the real tree, or a denylist value. A refused commit is fixed by removing the value, never by bypassing the hook (`--no-verify`) or by weakening the script.
- Do not print real data in logs or error messages: the scripts name the place (file, path), never the value.
- Do not send real names to an outside service unless the owner asked for that lookup in the conversation.
- Do not change `.gitignore`, `.githooks/` or `scripts/check-private.mjs` in a way that loosens these rules without the owner's explicit request.

## 2. Commands

| Command | Use |
| --- | --- |
| `npm run dev` | dev server (port 5183, or `PORT`) |
| `npm test` | Vitest, once |
| `npm run typecheck` | `vue-tsc` |
| `npm run lint` | ESLint |
| `npm run build` | static build in `dist/` |
| `npm run check:data` | validate `data/tree.json` and the demo tree |
| `npm run geocode` | fill `lat`/`lon` of places from their INSEE code (sends only the codes to geo.api.gouv.fr) |
| `npm run check:private` | scan tracked files for personal data |
| `npm start` | home server: `dist/` and the real tree behind a sign-in (`server/`) |
| `npm run serve` | the home server under its supervisor (restarts, updates from the app); started with Windows by `scripts/install-task.ps1` |
| `npm run user -- add <name>` | create an account of the home server, or change its password; `root <name> [<id>]` sets its reference person |

Before calling a change done: `npm run typecheck && npm run lint && npm test`. A UI change is also checked in the browser on the demo tree: `DEMO=1` (launch configuration `genealogie-demo`) keeps the dev server from serving `data/`.

## 3. Architecture

- `src/model/schema.ts`: the tree format (zod) and `parseTree`, which also checks references, duplicate ids and ancestry cycles. The single source of truth for the format; scripts import it directly (Node strips the types, so the file uses erasable TypeScript only).
- `src/lib/layout.ts`: positions computed by ELK (layered) on a graph where unions are nodes: partner → union → child. Blended families need no special case. In the browser ELK runs in a web worker; `src/lib/layoutCache.ts` keeps the last layouts in IndexedDB (bump `LAYOUT_VERSION` when a change moves the cards). `TreeCanvas` renders only the cards and links near the screen.
- `src/lib/relations.ts`: parents, unions, children and siblings of a person, derived from the unions.
- `src/components/TreeCanvas.vue` + `src/composables/usePanZoom.ts`: an HTML layer (cards are links) over an SVG of edges, moved by one CSS transform.
- `src/components/PersonPanel.vue`: the detail of the selected person, addressed by the route `/person/:id`. Closing it only hides it (`view.panel`): the selection and its sides stay, a button where its close button stood brings it back, Esc deselects (`TreeView.vue`).
- `src/stores/tree.ts`: loads `/data/tree.json` (served by the dev server only, see `vite.config.ts`), else the demo tree.
- `src/lib/lineage.ts` + `src/stores/view.ts`: the direct-line view, the paternal/maternal sides, Sosa numbers.
- `src/lib/prune.ts` + `src/stores/prune.ts`: pruning, the links each reader hides (a cut is a person and a union); what they part from the root is hidden from the canvas, the map and the search. `unverifiedPersons` + `withoutPersons` drive the "Unverified" switch (other people's trees; family memory does not count). Cuts, the account's reference person (which replaces `tree.root` in `src/stores/tree.ts`) the toolbar switches and the settings (language, appearance, theme, layout; `src/stores/settings.ts`, which also keeps them in localStorage for the first paint) are kept per account in `data/prefs/` through `/api/prefs` (`server/prefs.ts`, `src/stores/prefs.ts`), in localStorage without the home server.
- `src/lib/geo.ts`, `src/components/PlaceMap.vue`, `PlacesView.vue`: the maps. The basemap (`world-atlas`) is bundled and drawn in SVG with the theme's colours; nothing is fetched from a map service.
- `server/`: the home server (Node `http`, no framework). Accounts in `data/users.json` (scrypt), sessions as signed cookies; it serves `data/tree.json` and `data/media/` only. Files there are erasable TypeScript run by Node directly.
- `server/mcp.ts` + `server/oauth.ts`: the tree, read only, to an assistant on `/mcp` (MCP SDK, stateless), as the token's account sees it (its pruning applied). The server is its own OAuth 2.1 authorization server: dynamic registration with a signed client id (nothing stored), signed access tokens, rotated refresh tokens whose grants are in `data/oauth-grants.json`; the sign-in page is shared with `/login` (`server/pages.ts`).
- `server/supervisor.ts`, `server/system.ts`, `src/components/ServerVersion.vue`: the running commit and the update from the app. The server asks its supervisor over IPC; the supervisor fetches, fast-forwards, builds, restarts, rolls back on failure, and writes its progress to `.state/update-status.json`.
- `src/stores/settings.ts`, `src/themes/`, `src/styles/app.css`, `index.html`: language, appearance and theme. Colours are `light-dark()` pairs; the appearance is pinned through `<meta name="color-scheme">`, set before the first paint by the inline script of `index.html`.

## 4. Conventions

- TypeScript strict; `@/` is `src/`. Tests sit next to the code as `*.test.ts`.
- Every user-visible string goes through vue-i18n, in both `fr.json` and `en.json` (a test compares their keys).
- A format change goes in `schema.ts` first, with a test and an update of the demo tree. Keep the format backward compatible or bump `version` and migrate.
- Code and comments in English; the README is in French.
- Minimum code that solves the problem; no speculative options.

## 5. Research workflow

When asked to research ancestors and fill `data/tree.json`, edit the file by following the `arbre` skill (`.claude/skills/arbre/SKILL.md`: backup, ids, sources, validation). In short:

- Every fact carries a source. Record the repository, the call number or view, the URL and the consultation date.
- Set `confidence` honestly: `primary` only when the record itself was read, `secondary` for an index or a transcript, `unverified` for family memory and other people's online trees.
- Never invent or guess a fact to fill a gap. An uncertain date uses a qualifier (`about`, `before`, `after`, `between`); an unknown stays absent.
- A namesake is not a match: confirm an identification by at least two concordant elements (date, place, spouse, parents) and say so when it rests on one.
- Run `npm run check:data` after each edit of the file.
