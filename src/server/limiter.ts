/**
 * Zählt Fehlversuche pro Schlüssel (z.B. IP-Hash) in einem Zeitfenster.
 * Wird für den Admin-Login genutzt: nach zu vielen falschen Passwörtern
 * ist für eine Weile Schluss. Liegt nur im Arbeitsspeicher.
 */
export class FailureLimiter {
  private readonly max: number;
  private readonly windowMs: number;
  private readonly failures = new Map<string, number[]>();

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** 0 = Versuch erlaubt, sonst Wartezeit in ms. */
  retryAfterMs(key: string, now: number): number {
    const recent = this.recent(key, now);
    if (recent.length < this.max) return 0;
    return recent[0]! + this.windowMs - now;
  }

  fail(key: string, now: number): void {
    const recent = this.recent(key, now);
    recent.push(now);
    this.failures.set(key, recent);
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  /** Abgelaufene Einträge entfernen, damit die Map nicht wächst. */
  prune(now: number): void {
    for (const key of this.failures.keys()) {
      if (this.recent(key, now).length === 0) this.failures.delete(key);
    }
  }

  private recent(key: string, now: number): number[] {
    const list = (this.failures.get(key) ?? []).filter((t) => t > now - this.windowMs);
    if (list.length) this.failures.set(key, list);
    else this.failures.delete(key);
    return list;
  }
}
