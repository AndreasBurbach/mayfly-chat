// Chat page: fetches, sends and reports messages and wires up the components.
//
// I18N comes from prefs.ts, which is loaded earlier in the <head>.

import { startBackground } from './background.js';
import { ChatView, type Message } from './chat-view.js';
import { setupNotifications } from './notify.js';
import { isOwn, rememberOwn } from './own.js';
import { randomName } from './random-name.js';

/**
 * Polling rate: normally every 3 s. If nothing happens, the interval grows step by step
 * (3 → 4.5 → 6.8 → 10 → 15 s). New messages, typing or returning to the tab reset it
 * to 3 s immediately. Saves most requests during quiet periods.
 */
const POLL_MIN_MS = 3000;
const POLL_MAX_MS = 15000;
const POLL_BACKOFF = 1.5;
/** In the background we only poll if notifications are on, and less often. */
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

const quoteBar = document.getElementById('quote-bar') as HTMLDivElement;
const quoteName = document.getElementById('quote-name') as HTMLElement;
const quoteText = document.getElementById('quote-text') as HTMLSpanElement;
const quoteCancel = document.getElementById('quote-cancel') as HTMLButtonElement;

let pollDelay = POLL_MIN_MS;
let pollTimer: number | undefined;
let lastSeenId: number | null = null; // null = first load, no notifications then
let cooldownUntil = 0;
let cooldownTimer: number | undefined;
let reportingId: number | null = null;
let quoting: Message | null = null;

const view = new ChatView(document.getElementById('chat')!, {
  isOwn,
  onReport: openReportDialog,
  onQuote: startQuote,
});

// ---------- Quoting ----------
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
// Anyone without a name yet gets a random made-up name suggested.
// It is only saved once the user does something themselves (changes the name or sends a
// message). Until then nothing goes into browser storage, so no cookie notice is needed.
let storedName: string | null = null;
try {
  storedName = localStorage.getItem(NAME_KEY);
} catch {
  // localStorage may be blocked; then we just don't remember it
}
nameInput.value = storedName ?? randomName(I18N.lang);

function saveName(): void {
  try {
    localStorage.setItem(NAME_KEY, nameInput.value.trim());
  } catch {
    // ignore
  }
}
nameInput.addEventListener('change', saveName);

// ---------- Live indicator in the header ----------
const live = document.getElementById('live') as HTMLSpanElement;
const liveText = document.getElementById('live-text') as HTMLSpanElement;
const SERVER_LIMIT = 200; // the most messages the server returns

/** Green "live · 37 messages" while the server responds, otherwise grey "offline". */
function setLive(online: boolean, count = 0): void {
  live.classList.toggle('offline', !online);
  if (!online) {
    liveText.textContent = t('live.offline');
    return;
  }
  const n = count >= SERVER_LIMIT ? `${SERVER_LIMIT}+` : String(count);
  liveText.textContent = t(count === 1 ? 'live.one' : 'live.many', { n });
}

// ---------- Loading messages ----------
// The server increments a number (rev) on every change. We send the last one we saw;
// if nothing has happened, we only get a tiny response without messages.
let revision: number | null = null;
let lastCount = 0;
/** Several loads can overlap (timer, sending, returning to the tab); only the newest one counts. */
let loadSeq = 0;

/** Schedule the next poll. Hidden tab without notifications: pause until the user returns. */
function schedulePoll(): void {
  window.clearTimeout(pollTimer);
  pollTimer = undefined;
  if (document.hidden && !notifier.enabled()) return;
  const delay = document.hidden ? Math.max(pollDelay, BACKGROUND_POLL_MS) : pollDelay;
  pollTimer = window.setTimeout(() => void load(), delay);
}

/** Activity (typing, returning, own message): go back to fast polling right away. */
function speedUp(): void {
  if (pollDelay === POLL_MIN_MS) return;
  pollDelay = POLL_MIN_MS;
  schedulePoll();
}

function slowDown(): void {
  pollDelay = Math.min(POLL_MAX_MS, Math.round(pollDelay * POLL_BACKOFF));
}

async function load(): Promise<void> {
  const seq = ++loadSeq;
  try {
    const query = revision === null ? '' : `?rev=${revision}`;
    const res = await fetch(`api/messages${query}`, { cache: 'no-store' });
    if (seq !== loadSeq) return;
    if (!res.ok) {
      setLive(false);
      slowDown();
      return;
    }
    const data = (await res.json()) as
      | { rev: number; unchanged: true; retryAfter?: number }
      | { rev: number; unchanged?: false; messages: Message[]; retryAfter?: number };
    if (seq !== loadSeq) return;
    const firstLoad = revision === null;
    revision = data.rev;
    if (data.unchanged) {
      setLive(true, lastCount);
      syncCooldown(data.retryAfter ?? 0);
      slowDown();
      return;
    }
    // Something changed: poll quickly again (except on the very first load)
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
    if (seq !== loadSeq) return;
    // Network error: try again later, with a growing interval
    setLive(false);
    slowDown();
  } finally {
    schedulePoll();
  }
}

// ---------- Sending with a 1-minute cooldown and a countdown in the button ----------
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
    // The bar fills from the left until the user may write again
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

/** Adopts the remaining wait time from the server (e.g. after a reload or from another tab). */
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
  counter.classList.toggle('near', length >= MAX_TEXT - 100); // only visible on mobile at that point
}

/** The input grows with the text (capped by CSS max-height, after that it scrolls). */
function autosize(): void {
  textInput.style.height = 'auto';
  textInput.style.height = `${textInput.scrollHeight + 2}px`; // + top/bottom border
}

textInput.addEventListener('input', () => {
  updateCounter();
  autosize();
});

// ---------- Quick emoji picker ----------
const QUICK_EMOJIS = ['😊', '😂', '👍', '❤️', '🎉'];

function insertEmoji(emoji: string): void {
  // Count length in characters (code points) like the server does; don't exceed the limit
  if ([...textInput.value].length + [...emoji].length > MAX_TEXT) return;
  const start = textInput.selectionStart ?? textInput.value.length;
  const end = textInput.selectionEnd ?? start;
  textInput.setRangeText(emoji, start, end, 'end'); // at the cursor position, or replacing the selection
  textInput.focus();
  textInput.dispatchEvent(new Event('input')); // update counter + field height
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
    // Keep focus (and thus cursor position / mobile keyboard) in the text field
    button.addEventListener('pointerdown', (event) => event.preventDefault());
    button.addEventListener('click', () => insertEmoji(emoji));
    return button;
  }),
);

// ---------- Keyboard & placeholder depending on the device ----------
// With a real keyboard (mouse/trackpad): Enter sends, Shift+Enter = new line.
// Touch devices (phone, tablet) have no Shift: Enter = new line, sending is done via the button.
const hardwareKeyboard = matchMedia('(hover: hover) and (pointer: fine)');
// The long placeholder with the keyboard hint only fits in wide desktop windows.
// (In short windows the text field shares its row with the name and emojis, so it would be too long.)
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
      saveName(); // from now on keep the (possibly random) name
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
    if (error?.code === 'reply_not_found') cancelQuote(); // original has since been reported/expired
    status.textContent = I18N.error(error);
    if (res.status === 429 && retryAfter > 0) startCooldown(retryAfter);
    else sendButton.disabled = false;
  } catch {
    status.textContent = t('error.network');
    sendButton.disabled = false;
  }
});

// With a hardware keyboard: Enter sends, Shift+Enter inserts a new line, Escape cancels a quote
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

// ---------- Reporting ----------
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
// Someone typing is active: new replies should appear quickly
textInput.addEventListener('input', speedUp);
textInput.addEventListener('focus', speedUp);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    schedulePoll(); // pause or switch to the background rate as needed
    return;
  }
  pollDelay = POLL_MIN_MS;
  void load(); // Back in the tab: refresh immediately
});
