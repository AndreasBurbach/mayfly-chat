// Chat-Seite: holt Nachrichten, sendet, meldet und verbindet die Komponenten.
//
// I18N kommt aus prefs.ts, das vorher im <head> geladen wird.

import { startBackground } from './background.js';
import { ChatView, type Message } from './chat-view.js';
import { setupNotifications } from './notify.js';
import { isOwn, rememberOwn } from './own.js';
import { randomName } from './random-name.js';

/**
 * Abfrage-Takt: normal alle 3 s. Passiert nichts, wird der Abstand schrittweise
 * länger (3 → 4,5 → 6,8 → 10 → 15 s). Neue Nachrichten, Tippen oder Zurückkehren
 * in den Tab setzen ihn sofort wieder auf 3 s. Spart in ruhigen Phasen die meisten Abrufe.
 */
const POLL_MIN_MS = 3000;
const POLL_MAX_MS = 15000;
const POLL_BACKOFF = 1.5;
/** Im Hintergrund wird nur abgefragt, wenn Benachrichtigungen an sind, und seltener. */
const BACKGROUND_POLL_MS = 15000;
const COOLDOWN_MS = 60 * 1000;
const MAX_TEXT = 500;
const NAME_KEY = 'simplechat.name';
const { t } = I18N;

const form = document.getElementById('compose') as HTMLFormElement;
const nameInput = document.getElementById('name') as HTMLInputElement;
const textInput = document.getElementById('text') as HTMLTextAreaElement;
const sendButton = document.getElementById('send') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLParagraphElement;
const counter = document.getElementById('counter') as HTMLSpanElement;

const dialog = document.getElementById('report-dialog') as HTMLDialogElement;
const reportForm = document.getElementById('report-form') as HTMLFormElement;
const reportQuote = document.getElementById('report-quote') as HTMLQuoteElement;
const reasonInput = document.getElementById('reason') as HTMLTextAreaElement;
const reportStatus = document.getElementById('report-status') as HTMLParagraphElement;
const reportCancel = document.getElementById('report-cancel') as HTMLButtonElement;

let pollDelay = POLL_MIN_MS;
let pollTimer: number | undefined;
let lastSeenId: number | null = null; // null = erster Ladevorgang, da wird nicht benachrichtigt
let cooldownUntil = 0;
let cooldownTimer: number | undefined;
let reportingId: number | null = null;
let quoting: Message | null = null;

const quoteBar = document.getElementById('quote-bar') as HTMLDivElement;
const quoteName = document.getElementById('quote-name') as HTMLElement;
const quoteText = document.getElementById('quote-text') as HTMLSpanElement;
const quoteCancel = document.getElementById('quote-cancel') as HTMLButtonElement;

const view = new ChatView(document.getElementById('chat')!, {
  isOwn,
  onReport: openReportDialog,
  onQuote: startQuote,
});

// ---------- Zitieren ----------
function startQuote(message: Message): void {
  quoting = message;
  quoteName.textContent = t('quote.replyingTo', { name: message.name || t('anonymous') });
  quoteText.textContent = message.text.replace(/\s+/g, ' ');
  quoteBar.hidden = false;
  form.classList.add('quoting');
  textInput.focus();
}

function cancelQuote(): void {
  quoting = null;
  quoteBar.hidden = true;
  form.classList.remove('quoting');
}

quoteCancel.addEventListener('click', () => {
  cancelQuote();
  textInput.focus();
});

const notifier = setupNotifications(
  document.getElementById('notify') as HTMLButtonElement,
  (text) => (status.textContent = text),
);

// ---------- Nickname ----------
// Wer noch keinen Namen hat, bekommt einen zufälligen Fantasienamen vorgeschlagen.
// Gespeichert wird er erst, wenn man selbst etwas tut (Namen ändern oder eine Nachricht
// senden). Vorher landet nichts im Browser-Speicher, deshalb braucht es keinen Cookie-Hinweis.
let storedName: string | null = null;
try {
  storedName = localStorage.getItem(NAME_KEY);
} catch {
  // localStorage kann blockiert sein, dann eben ohne Merken
}
nameInput.value = storedName ?? randomName(I18N.lang);

function saveName(): void {
  try {
    localStorage.setItem(NAME_KEY, nameInput.value.trim());
  } catch {
    // ignorieren
  }
}
nameInput.addEventListener('change', saveName);

// ---------- Live-Anzeige in der Kopfzeile ----------
const live = document.getElementById('live') as HTMLSpanElement;
const liveText = document.getElementById('live-text') as HTMLSpanElement;
const SERVER_LIMIT = 200; // so viele Nachrichten liefert der Server höchstens

/** Grün "live · 37 Nachrichten", solange der Server antwortet, sonst grau "offline". */
function setLive(online: boolean, count = 0): void {
  live.classList.toggle('offline', !online);
  if (!online) {
    liveText.textContent = t('live.offline');
    return;
  }
  const n = count >= SERVER_LIMIT ? `${SERVER_LIMIT}+` : String(count);
  liveText.textContent = t(count === 1 ? 'live.one' : 'live.many', { n });
}

// ---------- Nachrichten laden ----------
// Der Server zählt bei jeder Änderung eine Nummer hoch (rev). Wir schicken die zuletzt
// gesehene mit; ist nichts passiert, kommt nur eine winzige Antwort ohne Nachrichten.
let revision: number | null = null;
let lastCount = 0;

/** Nächsten Abruf planen. Unsichtbarer Tab ohne Benachrichtigungen: Pause bis zur Rückkehr. */
function schedulePoll(): void {
  window.clearTimeout(pollTimer);
  pollTimer = undefined;
  if (document.hidden && !notifier.enabled()) return;
  const delay = document.hidden ? Math.max(pollDelay, BACKGROUND_POLL_MS) : pollDelay;
  pollTimer = window.setTimeout(() => void load(), delay);
}

/** Aktivität (Tippen, Zurückkehren, eigene Nachricht): sofort wieder im schnellen Takt abfragen. */
function speedUp(): void {
  if (pollDelay === POLL_MIN_MS) return;
  pollDelay = POLL_MIN_MS;
  schedulePoll();
}

function slowDown(): void {
  pollDelay = Math.min(POLL_MAX_MS, Math.round(pollDelay * POLL_BACKOFF));
}

async function load(): Promise<void> {
  try {
    const query = revision === null ? '' : `?rev=${revision}`;
    const res = await fetch(`api/messages${query}`, { cache: 'no-store' });
    if (!res.ok) {
      setLive(false);
      slowDown();
      return;
    }
    const data = (await res.json()) as
      | { rev: number; unchanged: true; retryAfter?: number }
      | { rev: number; unchanged?: false; messages: Message[]; retryAfter?: number };
    const firstLoad = revision === null;
    revision = data.rev;
    if (data.unchanged) {
      setLive(true, lastCount);
      syncCooldown(data.retryAfter ?? 0);
      slowDown();
      return;
    }
    // Es hat sich etwas getan: wieder schnell abfragen (außer beim allerersten Laden)
    if (firstLoad) slowDown();
    else pollDelay = POLL_MIN_MS;
    lastCount = data.messages.length;
    setLive(true, lastCount);

    if (lastSeenId !== null) {
      const seen = lastSeenId;
      notifier.onNewMessages(data.messages.filter((m) => m.id > seen && !isOwn(m.id)));
    }
    lastSeenId = Math.max(lastSeenId ?? 0, ...data.messages.map((m) => m.id));

    syncCooldown(data.retryAfter ?? 0);
    view.render(data.messages);
  } catch {
    // Netzwerkfehler: später erneut versuchen, mit wachsendem Abstand
    setLive(false);
    slowDown();
  } finally {
    schedulePoll();
  }
}

// ---------- Senden mit 1-Minuten-Sperre und Countdown im Button ----------
function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function updateCooldown(): void {
  const leftMs = cooldownUntil - Date.now();
  if (leftMs > 0) {
    const seconds = Math.ceil(leftMs / 1000);
    sendButton.disabled = true;
    sendButton.classList.add('cooldown');
    sendButton.textContent = t('wait', { time: formatCountdown(seconds) });
    sendButton.title = t('wait.label', { s: seconds });
    sendButton.setAttribute('aria-label', sendButton.title);
    // Balken füllt sich von links, bis man wieder schreiben darf
    const progress = Math.min(100, Math.max(0, (1 - leftMs / COOLDOWN_MS) * 100));
    sendButton.style.setProperty('--progress', `${progress}%`);
  } else {
    sendButton.disabled = false;
    sendButton.classList.remove('cooldown');
    sendButton.textContent = t('send');
    sendButton.removeAttribute('title');
    sendButton.removeAttribute('aria-label');
    sendButton.style.removeProperty('--progress');
    window.clearInterval(cooldownTimer);
    cooldownTimer = undefined;
  }
}

function startCooldown(seconds: number): void {
  cooldownUntil = Date.now() + seconds * 1000;
  window.clearInterval(cooldownTimer);
  cooldownTimer = window.setInterval(updateCooldown, 250);
  updateCooldown();
}

/** Übernimmt die Restwartezeit vom Server (z.B. nach Neuladen oder aus einem anderen Tab). */
function syncCooldown(serverSeconds: number): void {
  const serverUntil = Date.now() + serverSeconds * 1000;
  const localActive = cooldownUntil > Date.now();
  if ((serverSeconds > 0 || localActive) && Math.abs(serverUntil - cooldownUntil) > 2000) {
    startCooldown(serverSeconds);
  }
}

function updateCounter(): void {
  const length = [...textInput.value].length;
  counter.textContent = `${length}/${MAX_TEXT}`;
  counter.classList.toggle('over', length > MAX_TEXT);
  counter.classList.toggle('near', length >= MAX_TEXT - 100); // auf dem Handy nur dann sichtbar
}

/** Eingabefeld wächst mit dem Text mit (Obergrenze per CSS max-height, danach scrollt es). */
function autosize(): void {
  textInput.style.height = 'auto';
  textInput.style.height = `${textInput.scrollHeight + 2}px`; // + Rahmen oben/unten
}

textInput.addEventListener('input', () => {
  updateCounter();
  autosize();
});

// ---------- Emoji-Schnellauswahl ----------
const QUICK_EMOJIS = ['😊', '😂', '👍', '❤️', '🎉'];

function insertEmoji(emoji: string): void {
  // Länge wie der Server in Zeichen (Codepoints) zählen, nicht über das Limit hinaus
  if ([...textInput.value].length + [...emoji].length > MAX_TEXT) return;
  const start = textInput.selectionStart ?? textInput.value.length;
  const end = textInput.selectionEnd ?? start;
  textInput.setRangeText(emoji, start, end, 'end'); // an der Cursor-Position bzw. statt Markierung
  textInput.focus();
  textInput.dispatchEvent(new Event('input')); // Zähler + Feldhöhe aktualisieren
}

const emojiBar = document.getElementById('emojis') as HTMLDivElement;
emojiBar.replaceChildren(
  ...QUICK_EMOJIS.map((emoji) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'emoji';
    button.textContent = emoji;
    button.title = t('emoji.insert', { emoji });
    button.setAttribute('aria-label', button.title);
    // Fokus (und damit Cursor-Position / Handy-Tastatur) im Textfeld lassen
    button.addEventListener('pointerdown', (event) => event.preventDefault());
    button.addEventListener('click', () => insertEmoji(emoji));
    return button;
  }),
);

// ---------- Tastatur & Platzhalter je nach Gerät ----------
// Mit echter Tastatur (Maus/Trackpad): Enter sendet, Shift+Enter = neue Zeile.
// Auf Touch-Geräten (Handy, Tablet) gibt es kein Shift: Enter = neue Zeile, gesendet wird per Button.
const hardwareKeyboard = matchMedia('(hover: hover) and (pointer: fine)');
// Der lange Platzhalter mit Tastatur-Hinweis passt nur in breite Desktop-Fenster.
// (In flachen Fenstern teilt sich das Textfeld die Zeile mit Name und Emojis, da wäre er zu lang.)
const longPlaceholder = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 560px) and (min-height: 521px)');

function updateInputMode(): void {
  textInput.placeholder = t(longPlaceholder.matches ? 'text.placeholder' : 'text.placeholderShort');
  textInput.enterKeyHint = hardwareKeyboard.matches ? 'send' : 'enter';
}
hardwareKeyboard.addEventListener('change', updateInputMode);
longPlaceholder.addEventListener('change', updateInputMode);

async function readError(res: Response): Promise<string> {
  const data = (await res.json().catch(() => null)) as Parameters<typeof I18N.error>[0];
  return I18N.error(data);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (sendButton.disabled) return;
  status.textContent = '';
  sendButton.disabled = true;
  try {
    const res = await fetch('api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameInput.value, text: textInput.value, replyTo: quoting?.id ?? null }),
    });
    if (res.ok) {
      const data = (await res.json()) as { message: Message; retryAfter?: number };
      rememberOwn(data.message.id, data.message.createdAt);
      saveName(); // ab jetzt den (ggf. zufälligen) Namen behalten
      cancelQuote();
      textInput.value = '';
      updateCounter();
      autosize();
      startCooldown(data.retryAfter ?? 60);
      await load();
      view.scrollToBottom(true);
      return;
    }
    const retryAfter = Number(res.headers.get('Retry-After'));
    const error = (await res.json().catch(() => null)) as Parameters<typeof I18N.error>[0];
    if (error?.code === 'reply_not_found') cancelQuote(); // Original inzwischen gemeldet/abgelaufen
    status.textContent = I18N.error(error);
    if (res.status === 429 && retryAfter > 0) startCooldown(retryAfter);
    else sendButton.disabled = false;
  } catch {
    status.textContent = t('error.network');
    sendButton.disabled = false;
  }
});

// Mit Hardware-Tastatur: Enter sendet, Shift+Enter macht eine neue Zeile, Escape bricht ein Zitat ab
textInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && quoting) {
    event.preventDefault();
    cancelQuote();
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && hardwareKeyboard.matches) {
    event.preventDefault();
    form.requestSubmit();
  }
});

// ---------- Melden ----------
function openReportDialog(message: Message): void {
  reportingId = message.id;
  reportQuote.textContent = message.text;
  reasonInput.value = '';
  reportStatus.textContent = '';
  dialog.showModal();
  reasonInput.focus();
}

reportCancel.addEventListener('click', () => dialog.close());

reportForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (reportingId === null) return;
  reportStatus.textContent = '';
  try {
    const res = await fetch(`api/messages/${reportingId}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reasonInput.value }),
    });
    if (res.ok || res.status === 404) {
      dialog.close();
      status.textContent = t('report.thanks');
      await load();
    } else {
      reportStatus.textContent = await readError(res);
    }
  } catch {
    reportStatus.textContent = t('error.network');
  }
});

// ---------- Start ----------
startBackground(document.querySelector('.chat-bg-anim') as HTMLCanvasElement);
sendButton.textContent = t('send');
updateInputMode();
updateCounter();
void load();
// Wer tippt, ist aktiv: neue Antworten sollen schnell erscheinen
textInput.addEventListener('input', speedUp);
textInput.addEventListener('focus', speedUp);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    schedulePoll(); // ggf. pausieren bzw. auf Hintergrund-Takt gehen
    return;
  }
  pollDelay = POLL_MIN_MS;
  void load(); // Zurück im Tab: sofort aktualisieren
});
