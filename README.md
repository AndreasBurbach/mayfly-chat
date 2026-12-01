# Eintagsfliege / Mayfly Chat

*Der Chat, der nach 24 Stunden alles vergisst.* – *The chat that forgets everything after 24 hours.*

Auf Deutsch heißt die Seite „Eintagsfliege“, auf Englisch (Standardsprache) „Mayfly“ bzw. im Seitentitel „Mayfly Chat“. Technischer Projektname: `simplechat`.

Ein einziger, anonymer Chatraum:

- Jede Person (IP-Adresse bzw. IPv6-/64-Netz) darf **eine Nachricht pro Minute** schreiben.
- Optionaler Nickname, keine Konten, keine Cookies.
- Nachrichten können mit Begründung **gemeldet** werden und sind dann sofort ausgeblendet. Auf `/admin` kann man sie wieder einblenden oder ausgeblendet lassen.
- Nach **24 Stunden** werden Nachrichten auf `deleted` gesetzt, sind nicht mehr abrufbar, und der IP-Hash wird entfernt. Nach **48 Stunden** werden Nachrichten samt Meldungen endgültig gelöscht (`secure_delete`, d.h. in der Datei überschrieben).
- **Admin** (`/admin`): offene Meldungen bearbeiten und jede Nachricht der letzten 24h direkt aus- oder einblenden. Login nach 5 Fehlversuchen in 15 Minuten pro IP gesperrt.
- **Reservierte Namen**: „Admin“, „Fachschaft“, „Moderator“ usw. und ähnliche Schreibweisen („Adm1n“, „Fachshaft“, „A.d.m.i.n“, kyrillische Doppelgänger) sind gesperrt (Normalisierung + Damerau-Levenshtein-Distanz, `src/server/names.ts`).
- **Web-App**: kann zum Home-Bildschirm hinzugefügt werden (Manifest + Icons); auf dem iPhone ist das Voraussetzung für Benachrichtigungen.
- **Effizienter Abruf**: Der Server führt eine Änderungsnummer (`rev`). Clients schicken ihre mit und bekommen nur bei Änderungen die Nachrichtenliste, sonst eine winzige „unverändert“-Antwort.
- Datenschutzseite (`/datenschutz`) und Impressum (`/impressum`).
- **Deutsch und Englisch:** Die Sprache wird aus der Browsersprache erkannt, andere Sprachen bekommen Englisch. Man kann sie umschalten, die Wahl merkt sich der Browser im localStorage.
- **Hell/Dunkel:** Standard ist die System-/Browser-Einstellung („Auto“). Man kann auf Hell oder Dunkel umschalten.
- **Messenger-Ansicht:** Eigene Nachrichten stehen rechts, fremde links. Welche Nachrichten die eigenen sind, merkt sich der Browser im localStorage (nur IDs, 24h). Der Chat füllt den Bildschirm, gescrollt wird nur im Verlauf; wer hochgescrollt hat, bekommt „↓ Neue Nachrichten“ statt weggerissen zu werden (`src/client/chat-view.ts`).
- **Alle Geräte:** Das Layout ist für Handy (hoch und quer), Tablet, Laptop und große Monitore ausgelegt. Auf Touch-Geräten macht Enter eine neue Zeile (gesendet wird per Button), die Tippflächen sind größer und der Platzhalter ist kürzer. Mit echter Tastatur sendet Enter, Shift+Enter macht eine neue Zeile. Das Eingabefeld wächst bis etwa 5 Zeilen mit. Notch und Home-Leiste des iPhones werden berücksichtigt.
- **Hintergrund-Animation:** Blasse Eintagsfliegen steigen langsam auf (Kopf voran), ab und zu fliegt eine quer durch und hinterlässt eine verblassende Punktspur. Sie läuft mit höchstens 30 Bildern/s, pausiert in Hintergrund-Tabs und zeigt bei „Bewegung reduzieren“ nur ein Standbild. Farbe und Stärke kommen aus `--fly-rgb` / `--fly-strength` in `style.css` (`src/client/background.ts`).
- **Zitieren:** Jede Nachricht hat „Zitieren“. Das Zitat erscheint oben in der neuen Sprechblase, ein Klick darauf springt zum Original. Wird das Original gemeldet oder ist es älter als 24h, zeigt das Zitat nur noch „Nachricht nicht mehr verfügbar“ (der Server liefert dann keinen Text mehr mit). Gespeichert wird nur der Bezug (`reply_to`), die Spalte wird bei bestehenden Datenbanken automatisch nachgerüstet.
- **Emoji-Schnellauswahl:** 😊 😂 👍 ❤️ 🎉 über dem Eingabefeld, eingefügt wird an der Cursor-Position. Die Auswahl steht in `QUICK_EMOJIS` in `src/client/chat.ts`.
- **Countdown:** Der Senden-Button zeigt die Restzeit („⏳ 0:42“) mit einem Balken, der sich füllt. Die Restzeit kommt vom Server und stimmt deshalb auch nach dem Neuladen und über mehrere Tabs.
- **Browser-Benachrichtigungen (optional):** Sie werden über einen Button eingeschaltet und kommen nur, solange der Tab offen, aber im Hintergrund ist. Höchstens eine pro Minute, mehrere Nachrichten werden zusammengefasst („5 neue Nachrichten“). Eine neue Benachrichtigung ersetzt die alte. Für eigene Nachrichten gibt es keine. Es gibt keinen Push-Dienst, alles läuft lokal (`src/client/notify.ts`, Service Worker `src/sw/sw.ts` nur für den Klick und für Android). Benachrichtigungen brauchen HTTPS (oder localhost).
- **Nur Klartext:** Nachrichten werden nie als HTML, Markdown oder Links interpretiert. Der Server entfernt außerdem Steuerzeichen, unsichtbare Zeichen, Bidi-Overrides („Trojan Source“) und kürzt „Zalgo“-Text (siehe `src/server/text.ts`).

## Technik

- **Backend:** Node.js ≥ 22.18, TypeScript wird direkt ausgeführt (Type Stripping), `node:http` und das eingebaute `node:sqlite`. Keine Laufzeit-Abhängigkeiten.
- **Frontend:** Plain HTML/CSS plus TypeScript (`src/client`), wird mit `tsc` nach `public/js` kompiliert. Neue Nachrichten werden alle 3 Sekunden per Polling abgefragt.
- **Datenbank:** SQLite-Datei unter `data/chat.db`.

```
src/server/main.ts   HTTP-Server, Routen, Aufräumjob
src/server/db.ts     SQLite-Schema und Abfragen
src/server/ip.ts     IP ermitteln, IPv6 kürzen, HMAC-Hash
src/server/text.ts   Eingaben in reinen Klartext umwandeln
src/server/names.ts  reservierte Namen + Ähnlichkeitsprüfung
src/server/limiter.ts  Fehlversuch-Drossel (Admin-Login)
test/*.test.ts       automatische Tests (npm test)
scripts/icons.ts     erzeugt App-Icons und Vorschaubild (npm run icons)
scripts/seo.ts       erzeugt Sprachverweise, Sitemap, robots.txt aus config.siteUrl (läuft bei npm run build)
deploy/              Caddyfile und robots.txt für den Server
src/client/prefs.ts  Sprache, Farbschema, Wörterbuch DE/EN (klassisches Skript im <head>)
src/client/chat.ts   Chat-Seite: Abruf, Senden, Melden, Countdown
src/client/chat-view.ts  Komponente: Verlauf mit eigenem Scrollbereich, Sprechblasen
src/client/own.ts    merkt sich lokal die IDs der eigenen Nachrichten
src/client/notify.ts Browser-Benachrichtigungen mit Drossel
src/sw/sw.ts         Service Worker (nur Klick auf Benachrichtigung)
src/client/admin.ts  Admin-Oberfläche
public/              HTML, CSS, kompiliertes JS
```

## Starten

```powershell
npm install
$env:ADMIN_PASSWORD = "ein-langes-geheimes-passwort"
npm run dev
```

Danach läuft der Chat auf http://127.0.0.1:3000.

## Konfiguration (Umgebungsvariablen)

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `3000` | Port |
| `HOST` | `127.0.0.1` | Adresse, auf der der Server lauscht |
| `DB_PATH` | `data/chat.db` | Pfad zur SQLite-Datei |
| `ADMIN_PASSWORD` | leer | Passwort für `/admin`. Ist es leer, ist der Admin-Bereich deaktiviert. |
| `TRUST_PROXY` | aus | Auf `1` setzen, wenn ein Reverse Proxy (nginx, Caddy) davor läuft. Dann wird die IP aus `X-Forwarded-For` genommen. |
| `RESERVED_NAMES` | leer | Zusätzliche reservierte Namen, kommagetrennt (z.B. `Andreas Burbach,HHU`). Ähnliche Schreibweisen werden mitgesperrt. |
| `IP_HASH_SECRET` | automatisch | Schlüssel für den IP-Hash. Wird sonst beim ersten Start erzeugt und in der Datenbank gespeichert. |

## Betrieb

- Davor sollte ein Reverse Proxy mit HTTPS laufen (z.B. Caddy) und `TRUST_PROXY=1` gesetzt sein. Ohne diese Einstellung haben alle Nutzer die IP des Proxys und sperren sich gegenseitig.
- **Zugriffslogs des Proxys** enthalten IP-Adressen. Schaltet sie ab oder begrenzt sie auf 24 Stunden, sonst stimmt die Datenschutzseite nicht.
- Backups: die Datei `data/chat.db` (plus `-wal`/`-shm`) sichern. Achtung: Backups enthalten Nachrichten bis zu 48h alt und müssen selbst entsprechend kurz aufbewahrt werden.

### Adresse und Unterordner

Die öffentliche Adresse steht an **einer** Stelle: `package.json` → `"config": { "siteUrl": "https://nolux.dev/eintagsfliege-chat" }` (oder Umgebungsvariable `SITE_URL`). `npm run build` erzeugt daraus Sprachverweise, Vorschau-Adressen, `public/sitemap.xml` und `deploy/robots.txt`.

Die App verwendet nur relative Pfade und läuft deshalb auch in einem Unterordner. Wichtig: Die Adresse braucht den Schrägstrich am Ende (`/eintagsfliege-chat/`); die Caddy-Konfiguration leitet ohne Schrägstrich automatisch um.

### Caddy (empfohlen)

Eine fertige Konfiguration für `nolux.dev/eintagsfliege-chat/` liegt in [`deploy/Caddyfile`](deploy/Caddyfile). Nur den Pfad zum `public`-Ordner anpassen; läuft auf `nolux.dev` schon etwas, den Inhalt in den bestehenden Block übernehmen.

- **HTTPS** automatisch über Let's Encrypt.
- **Statische Dateien** liefert Caddy selbst aus, Node bekommt nur `/api/*`.
- **Komprimierung** (zstd/gzip) für alle Antworten, auch die Nachrichtenliste.
- **ETags**: Unveränderte Dateien werden nicht erneut übertragen (304).
- **Keine Zugriffslogs**: Caddy loggt Zugriffe nur mit der Direktive `log`, die bewusst fehlt.
- Dieselben Sicherheits-Header wie im Node-Server.

Vor dem Start `npm run build` ausführen (erzeugt `public/js/` und `public/sw.js`), Node mit `TRUST_PROXY=1` starten.

### Suchmaschinen

- **Chatinhalte werden nicht indexiert**: alle API-Antworten tragen `X-Robots-Tag: noindex`, und `deploy/robots.txt` sperrt `/eintagsfliege-chat/api/` und `/admin`. Diese Datei gehört an die **Wurzel der Domain** (`nolux.dev/robots.txt`), nicht in den Unterordner – die Caddy-Konfiguration liefert sie dort aus.
- **Sprachen**: Standard ist Englisch (Seite ohne JavaScript, Link-Vorschau, Adresse ohne Parameter). `?lang=de` / `?lang=en` erzwingen eine Sprache; `hreflang`-Verweise und die Sitemap nennen beide Versionen. Besucher mit JavaScript bekommen weiterhin ihre Browsersprache.
- **Beschreibung, Vorschaubild, strukturierte Daten**: `<meta name="description">`, Open-Graph-Tags mit `og-image.png` (1200×630, erzeugt mit `npm run icons` aus `public/icons/og-image.svg`) und JSON-LD (`WebApplication`).
- **Google Search Console**: Eigenschaft für `https://nolux.dev/eintagsfliege-chat/` anlegen und `sitemap.xml` einreichen.

### Last

- Lokal gemessen schafft der Node-Server ca. 17.000 Abrufe/s. Ein offener Tab erzeugt im Schnitt höchstens 1 Abruf pro 3 s.
- **Abfrage-Takt**: Passiert nichts, wird der Abstand schrittweise größer (3 → 4,5 → 6,8 → 10 → 15 s). Neue Nachrichten, Tippen oder die Rückkehr in den Tab setzen ihn sofort auf 3 s zurück. Unsichtbare Tabs ohne Benachrichtigungen fragen gar nicht ab, mit Benachrichtigungen alle 15 s.
- Unveränderte Abrufe sind nur ~50 Bytes groß (`?rev=`), die Liste berechnet der Server nur einmal pro Änderung.

## API

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/api/messages?rev=` | sichtbare Nachrichten der letzten 24h (max. 200); mit aktueller `rev` nur `{ unchanged: true }` |
| POST | `/api/messages` | `{ name?, text, replyTo? }`, bei Sperre 429 mit `retryAfter` |
| POST | `/api/messages/:id/report` | `{ reason }`, blendet sofort aus |
| GET | `/api/admin/reports` | offene Meldungen (Header `Authorization: Bearer <ADMIN_PASSWORD>`) |
| POST | `/api/admin/messages/:id/resolve` | `{ action: "unhide" \| "keep-hidden" }` |
| GET | `/api/admin/messages` | alle Nachrichten der letzten 24h inkl. ausgeblendeter |
| POST | `/api/admin/messages/:id/hidden` | `{ hidden: true \| false }`, direkt aus-/einblenden |

## Tests

```powershell
npm test
```

Testet Datenbank (Sperre, 24h/48h, Meldungen, Zitate, Migration), Klartext-Filter, IP-Kürzung, reservierte Namen, Login-Drossel und startet den echten Server einmal mit einer Wegwerf-Datenbank für HTTP-Tests.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
