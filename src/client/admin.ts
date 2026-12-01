export {}; // treat as a module (own scope, loaded with type="module")

// I18N comes from prefs.ts, which is loaded earlier in the <head>.

interface ReportedMessage {
  id: number;
  name: string;
  text: string;
  createdAt: number;
  hidden: boolean;
  deleted: boolean;
  reports: { id: number; reason: string; createdAt: number }[];
}

interface AdminMessage {
  id: number;
  name: string;
  text: string;
  createdAt: number;
  hidden: boolean;
  reports: number;
}

const { t } = I18N;

const loginForm = document.getElementById('login') as HTMLFormElement;
const passwordInput = document.getElementById('password') as HTMLInputElement;
const loginStatus = document.getElementById('login-status') as HTMLParagraphElement;
const panel = document.getElementById('panel') as HTMLElement;
const reportList = document.getElementById('reports') as HTMLUListElement;
const reportEmpty = document.getElementById('empty') as HTMLParagraphElement;
const allList = document.getElementById('all') as HTMLUListElement;
const allEmpty = document.getElementById('all-empty') as HTMLParagraphElement;
const refresh = document.getElementById('refresh') as HTMLButtonElement;

// Password is kept in memory only; after a reload it must be entered again.
// Stored as its UTF-8 bytes, because a header may only contain characters up to U+00FF.
let password = '';

function headerSafe(text: string): string {
  return String.fromCharCode(...new TextEncoder().encode(text));
}

const dateTime = new Intl.DateTimeFormat(I18N.locale, { dateStyle: 'short', timeStyle: 'short' });

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${password}` },
  });
}

async function readError(res: Response): Promise<string> {
  const data = (await res.json().catch(() => null)) as Parameters<typeof I18N.error>[0];
  return I18N.error(data);
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function messageBody(m: { id: number; name: string; createdAt: number }, state: string, text: string): HTMLElement[] {
  const meta = document.createElement('p');
  meta.className = 'meta';
  meta.textContent = `#${m.id} · ${m.name || t('anonymous')} · ${dateTime.format(m.createdAt)} · ${state}`;
  const quote = document.createElement('blockquote');
  quote.dir = 'auto';
  quote.textContent = text;
  return [meta, quote];
}

function reportState(m: ReportedMessage): string {
  if (m.deleted) return t('admin.state.deleted');
  if (m.hidden) return t('admin.state.hidden');
  return t('admin.state.visible');
}

function renderReports(messages: ReportedMessage[]): void {
  reportEmpty.hidden = messages.length > 0;
  reportList.replaceChildren(
    ...messages.map((m) => {
      const li = document.createElement('li');
      li.className = 'card';

      const heading = document.createElement('p');
      heading.className = 'label';
      heading.textContent = t('admin.reports', { n: m.reports.length });

      const reasons = document.createElement('ul');
      reasons.className = 'reasons';
      for (const r of m.reports) {
        const item = document.createElement('li');
        item.dir = 'auto';
        item.textContent = `${dateTime.format(r.createdAt)}: ${r.reason}`;
        reasons.append(item);
      }

      const actions = document.createElement('div');
      actions.className = 'actions';
      const unhide = button(t('admin.unhide'), '', () => void resolveReports(m.id, 'unhide'));
      unhide.disabled = m.deleted;
      const keep = button(t('admin.keepHidden'), 'danger', () => void resolveReports(m.id, 'keep-hidden'));
      actions.append(unhide, keep);

      li.append(...messageBody(m, reportState(m), m.text), heading, reasons, actions);
      return li;
    }),
  );
}

function renderAll(messages: AdminMessage[]): void {
  allEmpty.hidden = messages.length > 0;
  allList.replaceChildren(
    ...messages.map((m) => {
      const li = document.createElement('li');
      li.className = m.hidden ? 'card is-hidden' : 'card';
      let state = t(`admin.state.${m.hidden ? 'hidden' : 'visible'}`);
      if (m.reports > 0) state += ` · ${t('admin.reportCount', { n: m.reports })}`;

      const actions = document.createElement('div');
      actions.className = 'actions';
      actions.append(
        m.hidden
          ? button(t('admin.show'), '', () => void setHidden(m.id, false))
          : button(t('admin.hide'), 'danger', () => void setHidden(m.id, true)),
      );

      li.append(...messageBody(m, state, m.text), actions);
      return li;
    }),
  );
}

async function load(): Promise<boolean> {
  try {
    // One after the other, so a wrong password only counts once as a failed attempt
    const reports = await api('api/admin/reports');
    if (!reports.ok) {
      loginStatus.textContent = await readError(reports);
      return false;
    }
    const all = await api('api/admin/messages');
    if (!all.ok) {
      loginStatus.textContent = await readError(all);
      return false;
    }
    renderReports(((await reports.json()) as { messages: ReportedMessage[] }).messages);
    renderAll(((await all.json()) as { messages: AdminMessage[] }).messages);
    return true;
  } catch {
    loginStatus.textContent = t('error.network');
    return false;
  }
}

async function resolveReports(id: number, action: 'unhide' | 'keep-hidden'): Promise<void> {
  const res = await api(`api/admin/messages/${id}/resolve`, { method: 'POST', body: JSON.stringify({ action }) });
  if (!res.ok) alert(await readError(res));
  await load();
}

async function setHidden(id: number, hidden: boolean): Promise<void> {
  const res = await api(`api/admin/messages/${id}/hidden`, { method: 'POST', body: JSON.stringify({ hidden }) });
  if (!res.ok) alert(await readError(res));
  await load();
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  password = headerSafe(passwordInput.value);
  loginStatus.textContent = '';
  if (await load()) {
    loginForm.hidden = true;
    panel.hidden = false;
  }
});

refresh.addEventListener('click', () => void load());
