import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { deleteUser, passwordSchema, readUsers, saveUser, userNameSchema } from './auth.ts'
import { readPrefs, writePrefs } from './prefs.ts'

// The accounts of the home server:
//   npm run user -- add <name>      asks for the password; replaces it if the account exists
//   npm run user -- remove <name>   also closes its sessions
//   npm run user -- list
//   npm run user -- root <name> [<id>]   the person the account sees the tree from; no id: the file's root

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const path = resolve(process.env.USERS_FILE ?? join(root, 'data', 'users.json'))
const fail = (message: string) => {
  console.error(message)
  process.exit(1)
}

/** Reads the answers without echoing them; lines already piped in wait for their question. */
function prompter() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY })
  ;(rl as unknown as { _writeToOutput(s: string): void })._writeToOutput = () => {}
  const lines = rl[Symbol.asyncIterator]()
  return {
    async ask(prompt: string) {
      process.stdout.write(prompt)
      const { value } = await lines.next()
      process.stdout.write('\n')
      return (value as string | undefined) ?? ''
    },
    close: () => rl.close(),
  }
}

const [command, name] = process.argv.slice(2)
if (command === 'list') {
  console.log((await readUsers(path)).users.map((u) => u.name).join('\n') || '(aucun compte)')
} else if (command === 'add' && name) {
  if (!userNameSchema.safeParse(name).success) fail('Nom : lettres, chiffres, . _ @ - (64 au plus).')
  const input = prompter()
  const password = await input.ask(`Mot de passe pour ${name} : `)
  if (!passwordSchema.safeParse(password).success) fail('8 caractères au moins.')
  if (await input.ask('Encore une fois : ') !== password) fail('Les deux saisies diffèrent.')
  input.close()
  await saveUser(path, name.trim(), password)
  console.log(`Compte enregistré : ${path}`)
} else if (command === 'remove' && name) {
  if (!await deleteUser(path, name)) fail(`Pas de compte "${name}".`)
  console.log(`Compte retiré : ${path}`)
} else if (command === 'root' && name) {
  if (!(await readUsers(path)).users.some((u) => u.name.toLowerCase() === name.toLowerCase())) fail(`Pas de compte "${name}".`)
  const id = process.argv[4]
  const dir = join(dirname(path), 'prefs')
  if (id) {
    const tree = join(dirname(path), 'tree.json')
    const persons = (JSON.parse(await readFile(tree, 'utf8')) as { persons?: { id: string }[] }).persons ?? []
    // The id is not echoed back: it may name a real person.
    if (!persons.some((p) => p.id === id)) fail(`Cet id ne désigne personne dans ${tree}.`)
  }
  const prefs = await readPrefs(dir, name)
  await writePrefs(dir, name, { ...prefs, root: id || undefined })
  console.log(id ? `Référence enregistrée pour ${name}.` : `Référence de ${name} remise à celle de l'arbre.`)
} else {
  fail('Usage : npm run user -- add <nom> | remove <nom> | list | root <nom> [<id>]')
}
