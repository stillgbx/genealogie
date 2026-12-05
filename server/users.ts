import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { deleteUser, passwordSchema, readUsers, saveUser, userNameSchema } from './auth.ts'

// The accounts of the home server:
//   npm run user -- add <name>      asks for the password; replaces it if the account exists
//   npm run user -- remove <name>   also closes its sessions
//   npm run user -- list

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
} else {
  fail('Usage : npm run user -- add <nom> | remove <nom> | list')
}
