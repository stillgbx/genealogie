# data/

Real family data lives here and is **never versioned** (everything in this folder except this file is gitignored).

- `tree.json`: the real tree, same format as `public/demo/tree.json` (schema: `src/model/schema.ts`).
- `media/`: photos and scanned documents referenced by the tree.

Check the file with `npm run check:data`.
