// Remembers in the browser which messages you wrote yourself, so they are
// shown on the right. The server deliberately doesn't know this: it only
// knows the IP hash, and people behind the same IP (Wi-Fi, university network)
// would otherwise see each other's messages as their "own".
//
// Only the message ID and timestamp are stored; they are dropped after 24h.

const KEY = 'simplechat.own';
const TTL_MS = 25 * 60 * 60 * 1000; // a bit longer than the 24h visibility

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
    // localStorage blocked: then it only applies to this tab
  }
}

export function rememberOwn(id: number, createdAt: number): void {
  own = read(); // pick up changes from other tabs and clean out old entries
  own.set(id, createdAt);
  write();
}

export function isOwn(id: number): boolean {
  return own.has(id);
}

// Keep track of other tabs in the same browser
window.addEventListener('storage', (event) => {
  if (event.key === KEY) own = read();
});
