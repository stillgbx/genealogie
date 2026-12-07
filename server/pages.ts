import type { IncomingMessage } from 'node:http'

// The sign-in page, shared by the app's sign-in (/login) and the OAuth authorization (/oauth/authorize).

const TEXT = {
  fr: {
    title: 'Connexion', name: 'Nom', password: 'Mot de passe', submit: 'Se connecter', wrong: 'Nom ou mot de passe incorrect.',
    locked: 'Trop d’essais : réessayez dans {n} min.', grant: '{client} demande à lire l’arbre en votre nom. Il reviendra ensuite vers {host}.',
    badClient: 'Demande d’autorisation invalide : application inconnue ou adresse de retour non déclarée.',
  },
  en: {
    title: 'Sign in', name: 'Name', password: 'Password', submit: 'Sign in', wrong: 'Wrong name or password.',
    locked: 'Too many attempts: try again in {n} min.', grant: '{client} asks to read the tree on your behalf. It will then return to {host}.',
    badClient: 'Invalid authorization request: unknown application or undeclared return address.',
  },
}
export type Lang = keyof typeof TEXT
export const langOf = (req: IncomingMessage): Lang => (/^\s*fr\b/i.test(req.headers['accept-language'] ?? 'fr') ? 'fr' : 'en')
export const text = (lang: Lang) => TEXT[lang]

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export interface LoginForm {
  action: string
  /** Carried through the form unchanged. */
  hidden: Record<string, string>
  /** Shown above the fields: who is asking. */
  notice?: string
  error?: string
  /** No fields: the request itself is refused. */
  closed?: boolean
}

export function loginPage(lang: Lang, form: LoginForm): string {
  const t = TEXT[lang]
  const hidden = Object.entries(form.hidden).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('\n  ')
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${t.title}</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body { display: grid; min-height: 100vh; margin: 0; place-items: center; font: 15px/1.45 system-ui, 'Segoe UI', Roboto, sans-serif;
    color: light-dark(#2e2a23, #ece4d2); background: light-dark(#f4efe4, #1d1a16); }
  form { display: grid; gap: 14px; width: min(320px, 90vw); padding: 28px; border: 1px solid light-dark(#d3c8b0, #4a4336);
    border-radius: 12px; background: light-dark(#fffaf0, #28241e); box-shadow: 0 6px 20px rgb(0 0 0 / 15%); }
  h1 { margin: 0 0 4px; font: 600 24px Georgia, 'Times New Roman', serif; }
  label { display: grid; gap: 4px; color: light-dark(#6f6757, #a69b86); font-size: 13px; }
  input { padding: 8px 10px; border: 1px solid light-dark(#d3c8b0, #4a4336); border-radius: 8px; font: inherit;
    color: inherit; background: light-dark(#fff, #1d1a16); }
  button { padding: 9px; border: 0; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer;
    color: light-dark(#fffaf0, #1d1a16); background: light-dark(#8a4b1f, #e0a26d); }
  :focus-visible { outline: 2px solid light-dark(#8a4b1f, #e0a26d); outline-offset: 2px; }
  p { margin: 0; overflow-wrap: anywhere; }
  .error { color: light-dark(#a8323c, #f08f97); }
</style>
</head>
<body>
<form method="post" action="${esc(form.action)}">
  <h1>${t.title}</h1>
  ${form.notice ? `<p>${esc(form.notice)}</p>` : ''}
  ${form.error ? `<p class="error" role="alert">${esc(form.error)}</p>` : ''}
  ${form.closed ? '' : `${hidden}
  <label>${t.name}<input name="name" autocomplete="username" required autofocus></label>
  <label>${t.password}<input name="password" type="password" autocomplete="current-password" required></label>
  <button>${t.submit}</button>`}
</form>
</body>
</html>`
}
