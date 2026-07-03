# Quilmes Manager

Manager de fútbol retro hecho por un hincha, para hinchas de Quilmes. SPA estática
(Vite + React + TypeScript): todos los datos del juego van empaquetados en el bundle
y las partidas se guardan en el `localStorage` del navegador — no hay servidor.

## Desarrollo

```bash
npm install
npm run dev        # dev server
npm test           # suite de tests (vitest)
npm run build      # build de producción → dist/
```

## Deploy en Cloudflare Pages

El sitio vive en **https://quilmes-manager.pages.dev** (Cloudflare Pages, deploy
directo con wrangler, sin pasar por GitHub).

### Redeploy (comando único)

```bash
npm run deploy
```

Eso compila (`npm run build`) y sube `dist/` con `wrangler pages deploy`.

### Setup inicial (una sola vez)

1. Crear cuenta gratis en [Cloudflare](https://dash.cloudflare.com/sign-up)
   (puede ser con un mail que no te identifique).
2. Autenticarse y crear el proyecto:

```bash
npx wrangler login
npx wrangler pages project create quilmes-manager --production-branch=main
npm run deploy
```

El nombre del proyecto define la URL: `quilmes-manager.pages.dev`.

Notas técnicas: `vite.config.ts` usa `base: './'` (paths relativos), así que el
build sirve igual de bien desde la raíz del dominio; `public/` solo contiene
favicon e íconos y Vite los copia a `dist/` automáticamente.

### Web Analytics

Dos opciones (la primera no toca código):

- **Automática (recomendada):** en el dashboard de Cloudflare → Pages →
  `quilmes-manager` → *Metrics* → habilitar **Web Analytics**. Cloudflare inyecta
  el beacon solo en cada deploy.
- **Manual:** dashboard → *Analytics & Logs* → *Web Analytics* → *Add a site*
  (hostname `quilmes-manager.pages.dev`), copiar el snippet y pegarlo antes de
  `</body>` en `index.html`.

## Reporte de bugs (beta)

El botón "Reportar bug" (pantalla de título y escritorio) abre un formulario de
Tally pasando `version`, `temporada` y `jornada` como parámetros de URL. La URL
del formulario está en [`src/version.ts`](src/version.ts) (`TALLY_BUG_REPORT_URL`),
junto con la constante `VERSION` del juego.
