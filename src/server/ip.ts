import { createHmac } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/**
 * Determines the client IP. Behind a reverse proxy (nginx, Caddy, ...),
 * TRUST_PROXY=1 must be set, otherwise we only see the proxy's IP.
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  let ip = req.socket.remoteAddress ?? '';
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    const value = Array.isArray(xff) ? xff.join(',') : xff;
    if (value) {
      // The last entry was appended by our own proxy and cannot be forged.
      const parts = value.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0) ip = parts[parts.length - 1]!;
    }
  }
  return normalizeIp(ip);
}

/**
 * IPv4 stays as it is. IPv6 is truncated to the /64 prefix, because connections
 * usually get a whole /64 network and could otherwise simply switch addresses.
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

/** Pseudonymizes the IP with a secret key (HMAC) so it is never stored in plain text. */
export function hashIp(ip: string, secret: string): string {
  return createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32);
}
