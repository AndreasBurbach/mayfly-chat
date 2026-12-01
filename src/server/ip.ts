import { createHmac } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/**
 * Ermittelt die Client-IP. Hinter einem Reverse Proxy (nginx, Caddy, ...) muss
 * TRUST_PROXY=1 gesetzt sein, sonst sehen wir nur die IP des Proxys.
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  let ip = req.socket.remoteAddress ?? '';
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    const value = Array.isArray(xff) ? xff.join(',') : xff;
    if (value) {
      // Der letzte Eintrag wurde von unserem eigenen Proxy angehängt und ist nicht fälschbar.
      const parts = value.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0) ip = parts[parts.length - 1]!;
    }
  }
  return normalizeIp(ip);
}

/**
 * IPv4 bleibt wie sie ist. IPv6 wird auf das /64-Präfix gekürzt, weil Anschlüsse
 * meist ein ganzes /64-Netz bekommen und sonst einfach die Adresse wechseln könnten.
 */
export function normalizeIp(ip: string): string {
  if (ip.startsWith('::ffff:') && ip.includes('.')) return ip.slice(7);
  if (!ip.includes(':')) return ip;

  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? headGroups
      : [...headGroups, ...Array<string>(8 - headGroups.length - tailGroups.length).fill('0'), ...tailGroups];
  return groups
    .slice(0, 4)
    .map((g) => parseInt(g || '0', 16).toString(16))
    .join(':') + '::/64';
}

/** Pseudonymisiert die IP mit einem geheimen Schlüssel (HMAC), damit sie nicht im Klartext gespeichert wird. */
export function hashIp(ip: string, secret: string): string {
  return createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32);
}
