// Merkt sich im Browser, welche Nachrichten man selbst geschrieben hat,
// damit sie rechts angezeigt werden. Der Server weiß das bewusst nicht:
// Er kennt nur den IP-Hash, und Leute hinter derselben IP (WLAN, Uni-Netz)
// würden sonst gegenseitig ihre Nachrichten als "eigene" sehen.
//
// Gespeichert werden nur Nachrichten-ID und Zeitpunkt, nach 24h fliegen sie raus.

const KEY = 'simplechat.own';
const TTL_MS = 25 * 60 * 60 * 1000; // etwas länger als die 24h Sichtbarkeit

let own = read();

function read(): Map<number, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return new Map();
    const cutoff = Date.now() - TTL_MS;
    return new Map(
      raw.filter(
        (e): e is [number, number] =>
          Array.isArray(e) && typeof e[0] === 'number' && typeof e[1] === 'number' && e[1] > cutoff,
      ),
    );
  } catch {
    return new Map();
  }
}

function write(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...own]));
  } catch {
    // localStorage blockiert: dann gilt es nur für diesen Tab
  }
}

export function rememberOwn(id: number, createdAt: number): void {
  own = read(); // ggf. Änderungen aus anderen Tabs übernehmen und Altes aufräumen
  own.set(id, createdAt);
  write();
}

export function isOwn(id: number): boolean {
  return own.has(id);
}

// Andere Tabs desselben Browsers mitbekommen
window.addEventListener('storage', (event) => {
  if (event.key === KEY) own = read();
});
