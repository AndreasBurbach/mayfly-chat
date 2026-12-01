# Mayfly Chat (Eintagsfliege)

*The chat that forgets everything after 24 hours.*

The app is bilingual: English (the default language) and German. In English it is called "Mayfly", with "Mayfly Chat" as the page title; in German it is called "Eintagsfliege". Technical project name: `simplechat`.

A single, anonymous chat room:

- Each person (IP address or IPv6 /64 network) may post **one message per minute**.
- Optional nickname, no accounts, no cookies.
- Messages can be **reported** with a reason and are then hidden immediately. On `/admin` they can be shown again or kept hidden.
- After **24 hours**, messages are set to `deleted`, can no longer be retrieved, and the IP hash is removed. After **48 hours**, messages and their reports are permanently deleted (`secure_delete`, i.e. overwritten in the file).
- **Admin** (`/admin`): handle open reports and hide or unhide any message from the last 24h directly. Login is locked per IP after 5 failed attempts within 15 minutes.
- **Reserved names**: "Admin", "Fachschaft" (student council), "Moderator", etc. and similar spellings ("Adm1n", "Fachshaft", "A.d.m.i.n", Cyrillic look-alikes) are blocked (normalization + Damerau-Levenshtein distance, `src/server/names.ts`).
- **Web app**: can be added to the home screen (manifest + icons); on the iPhone this is required for notifications.
- **Efficient polling**: The server keeps a revision number (`rev`). Clients send theirs along and only receive the message list when something has changed; otherwise they get a tiny "unchanged" response.
- Privacy page (`/datenschutz`) and legal notice / Impressum (`/impressum`).
- **German and English:** The language is detected from the browser language; other languages get English. It can be switched, and the browser remembers the choice in localStorage.
- **Light/dark:** The default follows the system/browser setting ("Auto"). It can be switched to light or dark.
- **Messenger view:** Your own messages appear on the right, others' on the left. The browser remembers which messages are your own in localStorage (IDs only, 24h). The chat fills the screen and only the message history scrolls; if you have scrolled up, you get "↓ New messages" instead of being yanked down (`src/client/chat-view.ts`).
- **All devices:** The layout is designed for phones (portrait and landscape), tablets, laptops and large monitors. On touch devices, Enter inserts a new line (sending is done with the button), tap targets are larger and the placeholder is shorter. With a physical keyboard, Enter sends and Shift+Enter inserts a new line. The input field grows up to about 5 lines. The iPhone's notch and home indicator are taken into account.
- **Background animation:** Faint mayflies slowly rise (head first); now and then one flies across and leaves a fading dotted trail. It runs at no more than 30 frames/s, pauses in background tabs and shows only a still image when "reduce motion" is enabled. Color and intensity come from `--fly-rgb` / `--fly-strength` in `style.css` (`src/client/background.ts`).
- **Quoting:** Every message has a "Quote" action. The quote appears at the top of the new speech bubble; clicking it jumps to the original. If the original is reported or older than 24h, the quote only shows "Message no longer available" (the server then no longer sends its text). Only the reference (`reply_to`) is stored; the column is added automatically to existing databases.
- **Quick emoji picker:** 😊 😂 👍 ❤️ 🎉 above the input field, inserted at the cursor position. The selection is defined in `QUICK_EMOJIS` in `src/client/chat.ts`.
- **Countdown:** The send button shows the remaining time ("⏳ 0:42") with a bar that fills up. The remaining time comes from the server, so it stays correct after reloading and across multiple tabs.
- **Browser notifications (optional):** They are turned on with a button and only arrive while the tab is open but in the background. At most one per minute; multiple messages are combined ("5 new messages"). A new notification replaces the old one. There are none for your own messages. There is no push service; everything runs locally (`src/client/notify.ts`, service worker `src/sw/sw.ts` only for the click and for Android). Notifications require HTTPS (or localhost).
- **Plain text only:** Messages are never interpreted as HTML, Markdown or links. The server also removes control characters, invisible characters and bidi overrides ("Trojan Source") and trims "Zalgo" text (see `src/server/text.ts`).

## Technology

- **Backend:** Node.js ≥ 22.18, TypeScript is run directly (type stripping), `node:http` and the built-in `node:sqlite`. No runtime dependencies.
- **Frontend:** Plain HTML/CSS plus TypeScript (`src/client`), compiled with `tsc` into `public/js`. New messages are fetched by polling every 3 seconds.
- **Database:** SQLite file at `data/chat.db`.

```
src/server/main.ts   HTTP server, routes, cleanup job
src/server/db.ts     SQLite schema and queries
src/server/ip.ts     determine IP, shorten IPv6, HMAC hash
src/server/text.ts   convert input into pure plain text
src/server/names.ts  reserved names + similarity check
src/server/limiter.ts  failed-attempt throttle (admin login)
test/*.test.ts       automated tests (npm test)
scripts/icons.ts     generates app icons and preview image (npm run icons)
scripts/seo.ts       generates language links, sitemap, robots.txt from config.siteUrl (runs during npm run build)
deploy/              Caddyfile and robots.txt for the server
src/client/prefs.ts  language, color scheme, DE/EN dictionary (classic script in <head>)
src/client/chat.ts   chat page: polling, sending, reporting, countdown
src/client/chat-view.ts  component: history with its own scroll area, speech bubbles
src/client/own.ts    remembers the IDs of your own messages locally
src/client/notify.ts browser notifications with throttling
src/sw/sw.ts         service worker (only notification click)
src/client/admin.ts  admin interface
public/              HTML, CSS, compiled JS
```

## Getting started

```powershell
npm install
$env:ADMIN_PASSWORD = "a-long-secret-password"
npm run dev
```

The chat then runs at http://127.0.0.1:3000.

## Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port |
| `HOST` | `127.0.0.1` | Address the server listens on |
| `DB_PATH` | `data/chat.db` | Path to the SQLite file |
| `ADMIN_PASSWORD` | empty | Password for `/admin`. If it is empty, the admin area is disabled. |
| `TRUST_PROXY` | off | Set to `1` when running behind a reverse proxy (nginx, Caddy). The IP is then taken from `X-Forwarded-For`. |
| `RESERVED_NAMES` | empty | Additional reserved names, comma-separated (e.g. `Andreas Burbach,HHU`). Similar spellings are blocked as well. |
| `IP_HASH_SECRET` | automatic | Key for the IP hash. Otherwise it is generated on first start and stored in the database. |

## Operation

- A reverse proxy with HTTPS (e.g. Caddy) should run in front of it, with `TRUST_PROXY=1` set. Without this setting, all users share the proxy's IP and block each other.
- **The proxy's access logs** contain IP addresses. Turn them off or limit them to 24 hours, otherwise the privacy page is not accurate.
- Backups: back up the file `data/chat.db` (plus `-wal`/`-shm`). Warning: backups contain messages up to 48h old and must themselves be kept for a correspondingly short time.

### Address and subfolder

The public address is defined in **one** place: `package.json` → `"config": { "siteUrl": "https://nolux.dev/eintagsfliege-chat" }` (or the environment variable `SITE_URL`). `npm run build` uses it to generate language links, preview URLs, `public/sitemap.xml` and `deploy/robots.txt`.

The app uses only relative paths and therefore also runs in a subfolder. Important: the address needs the trailing slash (`/eintagsfliege-chat/`); the Caddy configuration redirects automatically when it is missing.

### Caddy (recommended)

A ready-made configuration for `nolux.dev/eintagsfliege-chat/` is in [`deploy/Caddyfile`](deploy/Caddyfile). Just adjust the path to the `public` folder; if something is already running on `nolux.dev`, merge the content into the existing block.

- **HTTPS** automatically via Let's Encrypt.
- **Static files** are served by Caddy itself; Node only receives `/api/*`.
- **Compression** (zstd/gzip) for all responses, including the message list.
- **ETags**: unchanged files are not transferred again (304).
- **No access logs**: Caddy only logs access with the `log` directive, which is deliberately omitted.
- The same security headers as in the Node server.

Before starting, run `npm run build` (generates `public/js/` and `public/sw.js`), and start Node with `TRUST_PROXY=1`.

### Search engines

- **Chat content is not indexed**: all API responses carry `X-Robots-Tag: noindex`, and `deploy/robots.txt` blocks `/eintagsfliege-chat/api/` and `/admin`. This file belongs at the **root of the domain** (`nolux.dev/robots.txt`), not in the subfolder – the Caddy configuration serves it there.
- **Languages**: The default is English (page without JavaScript, link preview, address without parameters). `?lang=de` / `?lang=en` force a language; `hreflang` links and the sitemap list both versions. Visitors with JavaScript still get their browser language.
- **Description, preview image, structured data**: `<meta name="description">`, Open Graph tags with `og-image.png` (1200×630, generated with `npm run icons` from `public/icons/og-image.svg`) and JSON-LD (`WebApplication`).
- **Google Search Console**: create a property for `https://nolux.dev/eintagsfliege-chat/` and submit `sitemap.xml`.

### Load

- Measured locally, the Node server handles about 17,000 requests/s. An open tab generates on average at most 1 request per 3 s.
- **Polling interval**: If nothing happens, the interval gradually increases (3 → 4.5 → 6.8 → 10 → 15 s). New messages, typing or returning to the tab reset it to 3 s immediately. Hidden tabs without notifications do not poll at all; with notifications they poll every 15 s.
- Unchanged responses are only ~50 bytes (`?rev=`); the server computes the list only once per change.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/messages?rev=` | visible messages from the last 24h (max. 200); with the current `rev` only `{ unchanged: true }` |
| POST | `/api/messages` | `{ name?, text, replyTo? }`, when rate-limited 429 with `retryAfter` |
| POST | `/api/messages/:id/report` | `{ reason }`, hides immediately |
| GET | `/api/admin/reports` | open reports (header `Authorization: Bearer <ADMIN_PASSWORD>`) |
| POST | `/api/admin/messages/:id/resolve` | `{ action: "unhide" \| "keep-hidden" }` |
| GET | `/api/admin/messages` | all messages from the last 24h, including hidden ones |
| POST | `/api/admin/messages/:id/hidden` | `{ hidden: true \| false }`, hide/unhide directly |

## Tests

```powershell
npm test
```

Tests the database (rate limit, 24h/48h, reports, quotes, migration), plain-text filter, IP shortening, reserved names, login throttle, and starts the real server once with a throwaway database for HTTP tests.

## License

MIT, see [LICENSE](LICENSE).
