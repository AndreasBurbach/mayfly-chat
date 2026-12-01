// Optional browser notifications for new messages.
//
// - only if the user turns them on (and the browser allows it)
// - only while the chat tab is open but in the background
// - at most one notification per minute; anything arriving in between is
//   summarized ("5 new messages")
// - all notifications share the same tag, so a new one replaces the old one
// - everything happens locally in the browser; there is no push service and the
//   server knows nothing about it
//
// I18N comes from prefs.ts, which is loaded earlier in the <head>.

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

  // Without HTTPS (except localhost) or in very old browsers there are no notifications.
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
      // ignore
    }
  }

  function updateButton(): void {
    const state = t(enabled ? 'notify.state.on' : 'notify.state.off');
    button.textContent = t(enabled ? 'notify.on' : 'notify.off');
    button.title = t('notify.label', { state });
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(enabled));
  }

  // Chrome on Android can only show notifications through a service worker.
  // Our service worker (sw.js) does nothing except focus the tab on click.
  async function registerWorker(): Promise<void> {
    if (!('serviceWorker' in navigator)) return;
    try {
      await navigator.serviceWorker.register('sw.js');
    } catch {
      // then we just go without a service worker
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
      // Showing failed (e.g. permission revoked in the meantime); not a problem
    }
  }

  async function closeShown(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      const shown = (await registration?.getNotifications({ tag: TAG })) ?? [];
      shown.forEach((n) => n.close());
    } catch {
      // ignore
    }
  }

  function shorten(text: string, max: number): string {
    const chars = [...text.replace(/\s+/g, ' ').trim()];
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  }

  function resetPending(): void {
    pending = 0;
    latest = null;
  }

  function flush(): void {
    timer = undefined;
    if (!enabled || !document.hidden || pending === 0 || !latest) {
      resetPending();
      return;
    }
    const name = shorten(latest.name || t('anonymous'), 30);
    if (pending === 1) {
      void display(t('notify.one', { name }), shorten(latest.text, 120));
    } else {
      void display(t('notify.many', { n: pending }), t('notify.manyBody', { name, text: shorten(latest.text, 80) }));
    }
    lastShown = Date.now();
    resetPending();
  }

  function onNewMessages(messages: ChatMessage[]): void {
    if (!enabled || !document.hidden || messages.length === 0) return;
    pending += messages.length;
    latest = messages[messages.length - 1]!;
    if (timer !== undefined) return; // already scheduled; these are counted in

    const wait = lastShown + MIN_INTERVAL_MS - Date.now();
    if (wait <= 0) flush();
    else timer = window.setTimeout(flush, wait);
  }

  // Whoever comes back to the tab has seen everything: reset the counter, close the notification.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    resetPending();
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
