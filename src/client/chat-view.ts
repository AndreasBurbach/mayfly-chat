// ChatView: zeigt den Nachrichtenverlauf in einem eigenen Scrollbereich an.
//
// - eigene Nachrichten rechts, fremde links (wie bei Messengern üblich)
// - bleibt unten "kleben", solange man unten ist
// - wer hochgescrollt hat, wird nicht weggerissen, sondern sieht einen
//   Button "↓ Neue Nachrichten"
//
// I18N kommt aus prefs.ts, das vorher im <head> geladen wird.

/** Zitierte Nachricht; Text/Name nur, solange das Original sichtbar ist. */
export type QuotedMessage = { id: number; available: true; name: string; text: string } | { id: number; available: false };

export interface Message {
  id: number;
  name: string;
  text: string;
  createdAt: number;
  replyTo?: QuotedMessage | null;
}

export interface ChatViewOptions {
  isOwn: (id: number) => boolean;
  onReport: (message: Message) => void;
  onQuote: (message: Message) => void;
}

/** Wie nah (in px) man am unteren Rand sein muss, um als "unten" zu gelten. */
const STICKY_THRESHOLD = 80;

export class ChatView {
  private readonly scroller: HTMLElement;
  private readonly list: HTMLOListElement;
  private readonly empty: HTMLElement;
  private readonly jump: HTMLButtonElement;
  private readonly options: ChatViewOptions;
  private readonly byId = new Map<number, Message>();
  private lastRendered = '';
  private lastId = 0;
  private firstRender = true;
  /** Ist man gerade unten? Dann bleibt man auch bei neuen Nachrichten / Größenänderung unten. */
  private stick = true;

  private readonly timeFormat = new Intl.DateTimeFormat(I18N.locale, { hour: '2-digit', minute: '2-digit' });
  private readonly dayTimeFormat = new Intl.DateTimeFormat(I18N.locale, {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  constructor(root: HTMLElement, options: ChatViewOptions) {
    this.options = options;
    this.scroller = root.querySelector('.chat-scroll')!;
    this.list = root.querySelector('.messages')!;
    this.empty = root.querySelector('.empty')!;
    this.jump = root.querySelector('.jump')!;

    this.jump.addEventListener('click', () => this.scrollToBottom(true));
    this.scroller.addEventListener('scroll', () => {
      this.stick = this.isNearBottom();
      if (this.stick) this.jump.hidden = true;
    });
    // Wird der Bereich kleiner (Handy-Tastatur geht auf, Eingabefeld wächst, Fenster
    // wird verkleinert, Drehen), bleibt die neueste Nachricht sichtbar.
    new ResizeObserver(() => {
      if (this.stick) this.scroller.scrollTop = this.scroller.scrollHeight;
    }).observe(this.scroller);
    this.list.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-id]');
      if (!button) return;
      const id = Number(button.dataset.id);
      if (button.classList.contains('quote')) {
        this.scrollToMessage(id);
        return;
      }
      const message = this.byId.get(id);
      if (!message) return;
      if (button.classList.contains('report')) this.options.onReport(message);
      if (button.classList.contains('reply')) this.options.onQuote(message);
    });
  }

  isNearBottom(): boolean {
    const s = this.scroller;
    return s.scrollHeight - s.scrollTop - s.clientHeight <= STICKY_THRESHOLD;
  }

  scrollToBottom(smooth = false): void {
    this.stick = true;
    this.scroller.scrollTo({ top: this.scroller.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    this.jump.hidden = true;
  }

  /** Springt zur (zitierten) Nachricht und hebt sie kurz hervor. */
  scrollToMessage(id: number): void {
    const li = this.list.querySelector<HTMLLIElement>(`li[data-id="${id}"]`);
    if (!li) return;
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    li.classList.remove('flash');
    void li.offsetWidth; // Animation neu starten, falls sie gerade noch läuft
    li.classList.add('flash');
    window.setTimeout(() => li.classList.remove('flash'), 1600);
  }

  render(messages: Message[]): void {
    const key = JSON.stringify(messages);
    if (key === this.lastRendered) return;
    this.lastRendered = key;

    const wasNearBottom = this.stick;
    const newestId = messages.length ? messages[messages.length - 1]!.id : 0;
    const hasNew = newestId > this.lastId;
    const newestIsOwn = hasNew && this.options.isOwn(newestId);
    this.lastId = Math.max(this.lastId, newestId);

    this.byId.clear();
    for (const m of messages) this.byId.set(m.id, m);
    this.list.replaceChildren(...messages.map((m) => this.renderMessage(m)));
    this.empty.hidden = messages.length > 0;

    if (this.firstRender || wasNearBottom || newestIsOwn) {
      this.scrollToBottom();
    } else if (hasNew) {
      this.jump.hidden = false;
    }
    this.firstRender = false;
  }

  private renderMessage(m: Message): HTMLLIElement {
    const own = this.options.isOwn(m.id);
    const li = document.createElement('li');
    li.className = own ? 'message own' : 'message';
    li.dataset.id = String(m.id);

    const meta = document.createElement('div');
    meta.className = 'meta';

    if (own) {
      // für Screenreader: "Du:" vor dem Namen, optisch reicht die Position rechts
      const who = document.createElement('span');
      who.className = 'sr-only';
      who.textContent = t('you');
      meta.append(who);
    }
    // Name steht über jeder Sprechblase, auch über den eigenen
    const author = document.createElement('strong');
    author.dir = 'auto'; // Schreibrichtung isolieren, damit RTL-Text das Layout nicht verdreht
    author.textContent = m.name || t('anonymous');
    meta.append(author);

    const time = document.createElement('time');
    time.dateTime = new Date(m.createdAt).toISOString();
    time.textContent = this.formatTime(m.createdAt);
    meta.append(time);

    // Aktionen: Zitieren (immer), Melden (nur bei fremden Nachrichten)
    const actions = document.createElement('span');
    actions.className = 'msg-actions';
    actions.append(this.actionButton('reply', t('quote'), m.id));
    if (!own) actions.append(this.actionButton('report', t('report'), m.id));
    meta.append(actions);

    li.append(meta);
    if (m.replyTo) li.append(this.renderQuote(m.replyTo));

    // Nur Klartext: textContent statt innerHTML, HTML/Markdown/Links werden nie interpretiert.
    const text = document.createElement('p');
    text.className = 'text';
    text.dir = 'auto';
    text.textContent = m.text;

    li.append(text);
    return li;
  }

  private actionButton(kind: 'reply' | 'report', label: string, id: number): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `action ${kind}`;
    button.textContent = label;
    button.dataset.id = String(id);
    return button;
  }

  /** Zitat-Block oben in der Sprechblase; Klick springt zum Original. */
  private renderQuote(quote: QuotedMessage): HTMLElement {
    if (!quote.available) {
      const gone = document.createElement('div');
      gone.className = 'quote unavailable';
      gone.textContent = t('quote.unavailable');
      return gone;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quote';
    button.dataset.id = String(quote.id);
    button.title = t('quote.jump');

    const name = document.createElement('strong');
    name.dir = 'auto';
    name.textContent = quote.name || t('anonymous');
    const text = document.createElement('span');
    text.dir = 'auto';
    text.textContent = quote.text;

    button.append(name, text);
    return button;
  }

  private formatTime(ms: number): string {
    const d = new Date(ms);
    return d.toDateString() === new Date().toDateString() ? this.timeFormat.format(d) : this.dayTimeFormat.format(d);
  }
}

function t(key: string, params?: Record<string, string | number>): string {
  return I18N.t(key, params);
}
