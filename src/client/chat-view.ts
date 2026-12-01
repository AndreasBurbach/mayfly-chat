// ChatView: shows the message history in its own scroll area.
//
// - own messages on the right, others on the left (as usual in messengers)
// - stays "stuck" to the bottom as long as you are at the bottom
// - if you have scrolled up, you are not yanked away but see a
//   "↓ New messages" button
//
// I18N comes from prefs.ts, which is loaded earlier in the <head>.

/** Quoted message; text/name only while the original is visible. */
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

/** How close (in px) you must be to the bottom edge to count as "at the bottom". */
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
  /** Are we currently at the bottom? Then we stay there on new messages / resizes too. */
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
    // If the area shrinks (mobile keyboard opens, input grows, window is
    // resized, device is rotated), the newest message stays visible.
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

  /** Jumps to the (quoted) message and briefly highlights it. */
  scrollToMessage(id: number): void {
    const li = this.list.querySelector<HTMLLIElement>(`li[data-id="${id}"]`);
    if (!li) return;
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    li.classList.remove('flash');
    void li.offsetWidth; // restart the animation in case it is still running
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
      // for screen readers: "You:" before the name; visually the right-hand position is enough
      const who = document.createElement('span');
      who.className = 'sr-only';
      who.textContent = t('you');
      meta.append(who);
    }
    // The name sits above every speech bubble, including your own
    const author = document.createElement('strong');
    author.dir = 'auto'; // isolate text direction so RTL text doesn't scramble the layout
    author.textContent = m.name || t('anonymous');
    meta.append(author);

    const time = document.createElement('time');
    time.dateTime = new Date(m.createdAt).toISOString();
    time.textContent = this.formatTime(m.createdAt);
    meta.append(time);

    // Actions: quote (always), report (only on other people's messages)
    const actions = document.createElement('span');
    actions.className = 'msg-actions';
    actions.append(this.actionButton('reply', t('quote'), m.id));
    if (!own) actions.append(this.actionButton('report', t('report'), m.id));
    meta.append(actions);

    li.append(meta);
    if (m.replyTo) li.append(this.renderQuote(m.replyTo));

    // Plain text only: textContent instead of innerHTML; HTML/Markdown/links are never interpreted.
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

  /** Quote block at the top of the speech bubble; clicking it jumps to the original. */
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
