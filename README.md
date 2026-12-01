# Mayfly Chat (Eintagsfliege)

*The chat that forgets everything after 24 hours.*

The app is bilingual, with one address per language:

- **English (default):** https://nolux.dev/mayfly-chat/ – called "Mayfly", page title "Mayfly Chat"
- **German:** https://nolux.dev/eintagsfliege-chat/ – called "Eintagsfliege"

Both addresses are the same chat room. Technical project name: `simplechat`.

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
- **German and English:** Each language has its own address, and every page is already rendered in its language at build time (search engines and link previews see the right language without JavaScript). The language button switches to the same page at the other address. If the visitor's browser language (or earlier choice) differs from the page, a small notice offers the other version – there is no automatic redirect.
- **Random names:** New visitors get a made-up insect name ("Swift Firefly 42" / "Flinke Libelle 42"); it is only saved once they send a message or edit the name, so nothing is written to browser storage before the user acts (no cookie banner needed).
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
src/pages/           page templates (English static text, data-i18n markers) and the manifest template
src/i18n/strings.json  all UI strings for English and German (single source)
scripts/pages.ts     renders the pages per language, manifests, sitemaps, strings.js and robots.txt (runs during npm run build)
scripts/icons.ts     generates app icons and preview images (npm run icons)
deploy/              Caddyfile, systemd service, env template and robots.txt for the server
src/client/prefs.ts  language (from the page), language notice, color scheme (classic script in <head>)
src/client/random-name.ts  random names for new visitors
src/client/chat.ts   chat page: polling, sending, reporting, countdown
src/client/chat-view.ts  component: history with its own scroll area, speech bubbles
src/client/own.ts    remembers the IDs of your own messages locally
src/client/notify.ts browser notifications with throttling
src/sw/sw.ts         service worker (only notification click)
src/client/admin.ts  admin interface
public/              CSS, icons, preview images; generated: *.html (English), de/*.html (German), js/, sw.js
```

## Getting started

```powershell
npm install
$env:ADMIN_PASSWORD = "a-long-secret-password"
npm run dev
```

The chat then runs at http://127.0.0.1:3000/ (English). Locally the server also understands the production addresses: http://127.0.0.1:3000/mayfly-chat/ and http://127.0.0.1:3000/eintagsfliege-chat/ (German).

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
| `GLOBAL_MESSAGES_PER_MINUTE` | `30` | Maximum number of messages from everyone together per minute (protects against floods from many IPs). |
| `SITE_URL_EN` / `SITE_URL_DE` | from `package.json` | Override the public address per language (normally set in `package.json` → `config.siteUrls`). |

## Operation

- A reverse proxy with HTTPS (e.g. Caddy) should run in front of it, with `TRUST_PROXY=1` set. Without this setting, all users share the proxy's IP and block each other.
- **The proxy's access logs** contain IP addresses. Turn them off or limit them to 24 hours, otherwise the privacy page is not accurate.
- Backups: back up the file `data/chat.db` (plus `-wal`/`-shm`). Warning: backups contain messages up to 48h old and must themselves be kept for a correspondingly short time.

### Addresses and languages

The public addresses are defined in **one** place: `package.json` → `"config": { "siteUrls": { "en": "https://nolux.dev/mayfly-chat", "de": "https://nolux.dev/eintagsfliege-chat" } }`. `npm run build` renders every page from `src/pages/` once per language (`public/` = English, `public/de/` = German) and generates canonical/`hreflang` links, preview URLs, one sitemap per language and `deploy/robots.txt`.

The app uses only relative paths and therefore runs in subfolders. Important: the addresses need the trailing slash (`/mayfly-chat/`); the Caddy configuration redirects automatically when it is missing. Both addresses share the same origin, so name, theme and "own messages" are shared between them in the browser.

### Caddy (recommended)

A ready-made configuration for both addresses on `nolux.dev` is in [`deploy/Caddyfile`](deploy/Caddyfile) (app in `/opt/mayfly-chat`). If something is already running on `nolux.dev`, merge the snippets and the site block into your existing configuration. Validate it with `caddy validate --config /etc/caddy/Caddyfile`.

- **HTTPS** automatically via Let's Encrypt.
- **Static files** are served by Caddy itself; Node only receives `/api/*`.
- **Compression** (zstd/gzip) for all responses, including the message list.
- **ETags**: unchanged files are not transferred again (304).
- **No access logs**: Caddy only logs access with the `log` directive, which is deliberately omitted.
- The same security headers as in the Node server.

Before starting, run `npm run build` (generates the pages, `public/js/` and `public/sw.js`), and start Node with `TRUST_PROXY=1` – the systemd service in `deploy/` does that.

### Search engines

- **Chat content is not indexed**: all API responses carry `X-Robots-Tag: noindex`, and `deploy/robots.txt` blocks `api/` and `admin` below both addresses. This file belongs at the **root of the domain** (`nolux.dev/robots.txt`), not in a subfolder – the Caddy configuration serves it there.
- **Languages**: each language has its own address, fully rendered without JavaScript; canonical and `hreflang` links (English as `x-default`) and one sitemap per language connect them. Old links with `?lang=de` / `?lang=en` lead to the matching address.
- **Description, preview image, structured data**: `<meta name="description">`, Open Graph tags with `og-image.png` / `og-image-de.png` (1200×630, generated with `npm run icons` from `public/icons/og-image.svg`) and JSON-LD (`WebApplication`) per language.
- **Google Search Console**: create properties for `https://nolux.dev/mayfly-chat/` and `https://nolux.dev/eintagsfliege-chat/` (or one for the whole domain) and submit both `sitemap.xml` files.

### Security and hardening

Built into the app:

- Plain text only (`textContent`), strict Content Security Policy, no framing, prepared SQL statements, path traversal blocked, request size limits.
- `POST` requests must be `application/json`, so other websites can't post through their visitors' browsers (form/`text/plain` requests are rejected with 415).
- Rate limits: one message per minute per IP (IPv6 per /64), a global cap for everyone together (`GLOBAL_MESSAGES_PER_MINUTE`), 10 reports per hour per IP, admin login locked after 5 failed attempts in 15 minutes.
- Malformed URLs get 400 instead of 500; an error in the cleanup job is logged without stopping the server.
- No runtime dependencies (`npm audit` for the dev tools).

Server checklist (Contabo VPS):

1. Run the app with [`deploy/mayfly-chat.service`](deploy/mayfly-chat.service): own system user, no root rights, read-only system, database in `/var/lib/mayfly-chat` (mode 0700), no outgoing network, automatic restart, memory limit.
2. Secrets in `/etc/mayfly-chat.env` (from [`deploy/mayfly-chat.env.example`](deploy/mayfly-chat.env.example)), owned by root, mode 600. Use a long random admin password: `openssl rand -base64 24`.
3. Firewall: only allow SSH, HTTP and HTTPS, e.g. `ufw allow 22,80,443/tcp && ufw enable`. Node listens on `127.0.0.1` only; never combine `HOST=0.0.0.0` with `TRUST_PROXY=1` (the IP could then be faked).
4. SSH with keys only (`PasswordAuthentication no`), no root login.
5. Automatic security updates (`unattended-upgrades`), keep Node.js ≥ 22.18 up to date.
6. Optional: restrict `/admin` to your own IP with the `mayfly_admin_lock` snippet in the Caddyfile.
7. DDoS: large attacks have to be stopped before the server (check what protection Contabo includes). A CDN like Cloudflare would help, but every visit would then go through a third party – it would have to be added to the privacy policy.

### Load

- Measured locally, the Node server handles about 17,000 requests/s. An open tab generates on average at most 1 request per 3 s.
- **Polling interval**: If nothing happens, the interval gradually increases (3 → 4.5 → 6.8 → 10 → 15 s). New messages, typing or returning to the tab reset it to 3 s immediately. Hidden tabs without notifications do not poll at all; with notifications they poll every 15 s.
- Unchanged responses are only ~50 bytes (`?rev=`); the server computes the list only once per change.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/messages?rev=` | visible messages from the last 24h (max. 200); with the current `rev` only `{ unchanged: true }` |
| POST | `/api/messages` | `{ name?, text, replyTo? }` as `application/json`; 429 with `retryAfter` when rate-limited (`rate_limited`) or the chat is too busy (`busy`) |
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
