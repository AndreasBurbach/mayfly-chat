// Optionale Browser-Benachrichtigungen bei neuen Nachrichten.
//
// - nur wenn der Nutzer es einschaltet (und der Browser es erlaubt)
// - nur solange der Chat-Tab offen, aber im Hintergrund ist
// - höchstens eine Benachrichtigung pro Minute; was dazwischen kommt, wird
//   zusammengefasst ("5 neue Nachrichten")
// - alle Benachrichtigungen haben denselben Tag, eine neue ersetzt also die alte
// - alles passiert lokal im Browser, es gibt keinen Push-Dienst und der Server
//   erfährt nichts davon
//
// I18N kommt aus prefs.ts, das vorher im <head> geladen wird.

export interface ChatMessage {
  name: string;
  text: string;
}

export interface Notifier {
  enabled(): boolean;
  onNewMessages(messages: ChatMessage[]): void;
}

const STORAGE_KEY = 'simplechat.notify';
const MIN_INTERVAL_MS = 60 * 1000;
const TAG = 'simplechat-new-messages';

export function setupNotifications(button: HTMLButtonElement, showStatus: (text: string) => void): Notifier {
  const { t } = I18N;

  // Ohne HTTPS (außer localhost) oder in sehr alten Browsern gibt es keine Benachrichtigungen.
  if (!('Notification' in window) || !window.isSecureContext) {
    button.hidden = true;
    return { enabled: () => false, onNewMessages: () => {} };
  }

  let enabled = readPref() && Notification.permission === 'granted';
  let pending = 0;
  let latest: ChatMessage | null = null;
  let lastShown = 0;
  let timer: number | undefined;

  function readPref(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function writePref(on: boolean): void {
    try {
      if (on) localStorage.setItem(STORAGE_KEY, '1');
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignorieren
    }
  }

  function updateButton(): void {
    const state = t(enabled ? 'notify.state.on' : 'notify.state.off');
    button.textContent = t(enabled ? 'notify.on' : 'notify.off');
    button.title = t('notify.label', { state });
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(enabled));
  }

  // Android-Chrome kann Benachrichtigungen nur über einen Service Worker anzeigen.
  // Unser Service Worker (sw.js) macht nichts anderes, als bei Klick den Tab zu fokussieren.
  async function registerWorker(): Promise<void> {
    if (!('serviceWorker' in navigator)) return;
    try {
      await navigator.serviceWorker.register('sw.js');
    } catch {
      // dann eben ohne Service Worker
    }
  }

  async function display(title: string, body: string): Promise<void> {
    const options: NotificationOptions = { body, tag: TAG, lang: I18N.lang };
    try {
      const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      if (registration) {
        await registration.showNotification(title, options);
        return;
      }
      const notification = new Notification(title, options);
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    } catch {
      // Anzeigen fehlgeschlagen (z.B. Berechtigung inzwischen entzogen), nicht schlimm
    }
  }

  async function closeShown(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      const shown = (await registration?.getNotifications({ tag: TAG })) ?? [];
      shown.forEach((n) => n.close());
    } catch {
      // ignorieren
    }
  }

  function shorten(text: string, max: number): string {
    const chars = [...text.replace(/\s+/g, ' ').trim()];
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  }

  function flush(): void {
    timer = undefined;
    if (!enabled || !document.hidden || pending === 0 || !latest) {
      pending = 0;
      latest = null;
      return;
    }
    const name = shorten(latest.name || t('anonymous'), 30);
    if (pending === 1) {
      void display(t('notify.one', { name }), shorten(latest.text, 120));
    } else {
      void display(t('notify.many', { n: pending }), t('notify.manyBody', { name, text: shorten(latest.text, 80) }));
    }
    lastShown = Date.now();
    pending = 0;
    latest = null;
  }

  function onNewMessages(messages: ChatMessage[]): void {
    if (!enabled || !document.hidden || messages.length === 0) return;
    pending += messages.length;
    latest = messages[messages.length - 1]!;
    if (timer !== undefined) return; // schon eingeplant, wird mitgezählt

    const wait = lastShown + MIN_INTERVAL_MS - Date.now();
    if (wait <= 0) flush();
    else timer = window.setTimeout(flush, wait);
  }

  // Wer zurück in den Tab kommt, hat alles gesehen: Zähler zurücksetzen, Benachrichtigung schließen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    pending = 0;
    latest = null;
    window.clearTimeout(timer);
    timer = undefined;
    void closeShown();
  });

  button.addEventListener('click', async () => {
    if (enabled) {
      enabled = false;
      writePref(false);
      updateButton();
      showStatus(t('notify.disabled'));
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      showStatus(t('notify.blocked'));
      return;
    }
    await registerWorker();
    enabled = true;
    writePref(true);
    updateButton();
    showStatus(t('notify.enabled'));
  });

  if (enabled) void registerWorker();
  updateButton();
  return { enabled: () => enabled, onNewMessages };
}
