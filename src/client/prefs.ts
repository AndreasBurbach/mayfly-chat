// Sprache und Farbschema.
//
// Klassisches Skript (kein Modul, keine imports/exports): Es wird blockierend im
// <head> geladen, damit Sprache und Farbschema feststehen, bevor die Seite
// gezeichnet wird. Dadurch flackert nichts. chat.ts und admin.ts nutzen das
// globale Objekt I18N.

type Lang = 'de' | 'en';
type ThemeChoice = 'system' | 'light' | 'dark';
type Params = Record<string, string | number | undefined>;

const DICT: Record<Lang, Record<string, string>> = {
  de: {
    brand: 'Eintagsfliege',
    'page.chat': 'Eintagsfliege – der anonyme Chat, der nach 24 Stunden alles vergisst',
    'page.privacy': 'Datenschutz – Eintagsfliege',
    'page.imprint': 'Impressum – Eintagsfliege',
    'page.admin': 'Eintagsfliege Admin',
    'meta.chat':
      'Ein offener, anonymer Chatraum ohne Anmeldung: eine Nachricht pro Minute, nach 24 Stunden ist alles weg. Keine Konten, keine Cookies, kein Tracking.',
    'meta.privacy': 'Datenschutzerklärung der Eintagsfliege: welche Daten der Chat speichert und wann sie gelöscht werden.',
    'meta.imprint': 'Impressum der Eintagsfliege, des anonymen Chats, der nach 24 Stunden alles vergisst.',

    hint: 'Der Chat, der nach 24 Stunden alles vergisst.',
    'live.one': 'live · 1 Nachricht',
    'live.many': 'live · {n} Nachrichten',
    'live.offline': 'offline',
    empty: 'Noch keine Nachrichten in den letzten 24 Stunden. Schreib die erste! (Eine pro Minute.)',
    'name.placeholder': 'Name (optional)',
    'text.label': 'Nachricht',
    'text.placeholder': 'Nachricht schreiben… (Enter sendet, Shift+Enter neue Zeile)',
    'text.placeholderShort': 'Nachricht schreiben…',
    'emoji.label': 'Emoji-Schnellauswahl',
    'emoji.insert': '{emoji} einfügen',
    send: 'Senden',
    wait: '⏳ {time}',
    'wait.label': 'Du kannst in {s} Sekunden wieder schreiben.',

    'notify.on': '🔔 Hinweise an',
    'notify.off': '🔕 Hinweise aus',
    'notify.label': 'Browser-Benachrichtigung bei neuen Nachrichten: {state}. Klicken zum Wechseln.',
    'notify.state.on': 'an',
    'notify.state.off': 'aus',
    'notify.enabled':
      'Benachrichtigungen sind an. Du bekommst höchstens eine pro Minute, solange dieser Tab im Hintergrund offen ist.',
    'notify.disabled': 'Benachrichtigungen sind aus.',
    'notify.blocked':
      'Dein Browser blockiert Benachrichtigungen für diese Seite. Du kannst sie in den Website-Einstellungen erlauben.',
    'notify.one': 'Neue Nachricht von {name}',
    'notify.many': '{n} neue Nachrichten',
    'notify.manyBody': 'Zuletzt von {name}: {text}',
    anonymous: 'Anonym',
    you: 'Du:',
    'chat.label': 'Chat',
    'chat.history': 'Nachrichtenverlauf',
    jump: '↓ Neue Nachrichten',
    quote: 'Zitieren',
    'quote.replyingTo': 'Zitat von {name}',
    'quote.cancel': 'Zitat entfernen',
    'quote.unavailable': 'Nachricht nicht mehr verfügbar',
    'quote.jump': 'Zur zitierten Nachricht springen',
    report: 'Melden',
    'report.title': 'Nachricht melden',
    'report.why': 'Warum meldest du diese Nachricht?',
    'report.placeholder': 'z.B. Beleidigung, Spam, persönliche Daten…',
    'report.note': 'Die Nachricht wird sofort für alle ausgeblendet und von uns geprüft.',
    'report.thanks': 'Danke! Die Nachricht wurde gemeldet und ausgeblendet.',
    cancel: 'Abbrechen',
    privacy: 'Datenschutz',
    imprint: 'Impressum',
    back: '← Zurück zum Chat',

    'lang.switch': 'English',
    'theme.label': 'Farbschema: {mode}. Klicken zum Wechseln.',
    'theme.system': 'Auto',
    'theme.light': 'Hell',
    'theme.dark': 'Dunkel',

    'admin.title': 'Gemeldete Nachrichten',
    'admin.password': 'Admin-Passwort',
    'admin.login': 'Anmelden',
    'admin.refresh': 'Aktualisieren',
    'admin.empty': 'Keine offenen Meldungen.',
    'admin.reports': '{n} Meldung(en):',
    'admin.unhide': 'Wieder einblenden',
    'admin.keepHidden': 'Ausgeblendet lassen',
    'admin.state.deleted': 'älter als 24h (gelöscht)',
    'admin.state.hidden': 'ausgeblendet',
    'admin.state.visible': 'sichtbar',
    'admin.reportsTitle': 'Offene Meldungen',
    'admin.allTitle': 'Alle Nachrichten der letzten 24 Stunden',
    'admin.allEmpty': 'Keine Nachrichten in den letzten 24 Stunden.',
    'admin.hide': 'Ausblenden',
    'admin.show': 'Einblenden',
    'admin.reportCount': '{n} Meldung(en)',
    'admin.retentionNote': 'Gemeldete Nachrichten werden nach 48 Stunden endgültig gelöscht, Meldungen also bitte zeitnah prüfen.',

    'error.network': 'Keine Verbindung zum Server.',
    'error.generic': 'Etwas ist schiefgelaufen. Bitte versuch es noch einmal.',
    'error.rate_limited': 'Bitte warte noch {retryAfter} Sekunden.',
    'error.text_empty': 'Die Nachricht darf nicht leer sein.',
    'error.text_too_long': 'Die Nachricht darf höchstens {max} Zeichen lang sein.',
    'error.name_too_long': 'Der Name darf höchstens {max} Zeichen lang sein.',
    'error.reason_empty': 'Bitte gib eine Begründung an.',
    'error.reason_too_long': 'Die Begründung darf höchstens {max} Zeichen lang sein.',
    'error.report_rate_limited': 'Zu viele Meldungen. Bitte versuch es später noch einmal.',
    'error.reply_not_found': 'Die zitierte Nachricht ist nicht mehr verfügbar. Das Zitat wurde entfernt.',
    'error.reply_invalid': 'Das Zitat ist ungültig.',
    'error.name_reserved': 'Dieser Name ist reserviert oder einem reservierten Namen zu ähnlich. Bitte wähl einen anderen.',
    'error.admin_locked': 'Zu viele Fehlversuche. Bitte warte {minutes} Minute(n).',
    'error.not_found': 'Nicht gefunden.',
    'error.wrong_password': 'Falsches Passwort.',
  },
  en: {
    // Englischer Name: "Mayfly" (= Eintagsfliege), im Seitentitel "Mayfly Chat" für bessere Auffindbarkeit
    brand: 'Mayfly',
    'page.chat': 'Mayfly Chat – the anonymous chat that forgets everything after 24 hours',
    'page.privacy': 'Privacy – Mayfly Chat',
    'page.imprint': 'Legal notice – Mayfly Chat',
    'page.admin': 'Mayfly Admin',
    'meta.chat':
      'An open, anonymous chat room without sign-up: one message per minute, everything is gone after 24 hours. No accounts, no cookies, no tracking.',
    'meta.privacy': 'Privacy policy of Mayfly Chat: what data the chat stores and when it is deleted.',
    'meta.imprint': 'Legal notice of Mayfly Chat, the anonymous chat that forgets everything after 24 hours.',

    hint: 'The chat that forgets everything after 24 hours.',
    'live.one': 'live · 1 message',
    'live.many': 'live · {n} messages',
    'live.offline': 'offline',
    empty: 'No messages in the last 24 hours. Write the first one! (One per minute.)',
    'name.placeholder': 'Name (optional)',
    'text.label': 'Message',
    'text.placeholder': 'Write a message… (Enter to send, Shift+Enter for a new line)',
    'text.placeholderShort': 'Write a message…',
    'emoji.label': 'Quick emojis',
    'emoji.insert': 'Insert {emoji}',
    send: 'Send',
    wait: '⏳ {time}',
    'wait.label': 'You can write again in {s} seconds.',

    'notify.on': '🔔 Alerts on',
    'notify.off': '🔕 Alerts off',
    'notify.label': 'Browser notification for new messages: {state}. Click to change.',
    'notify.state.on': 'on',
    'notify.state.off': 'off',
    'notify.enabled': 'Notifications are on. You get at most one per minute while this tab is open in the background.',
    'notify.disabled': 'Notifications are off.',
    'notify.blocked': 'Your browser blocks notifications for this site. You can allow them in the site settings.',
    'notify.one': 'New message from {name}',
    'notify.many': '{n} new messages',
    'notify.manyBody': 'Latest from {name}: {text}',
    anonymous: 'Anonymous',
    you: 'You:',
    'chat.label': 'Chat',
    'chat.history': 'Message history',
    jump: '↓ New messages',
    quote: 'Quote',
    'quote.replyingTo': 'Quoting {name}',
    'quote.cancel': 'Remove quote',
    'quote.unavailable': 'Message no longer available',
    'quote.jump': 'Jump to the quoted message',
    report: 'Report',
    'report.title': 'Report message',
    'report.why': 'Why are you reporting this message?',
    'report.placeholder': 'e.g. insults, spam, personal data…',
    'report.note': 'The message will be hidden for everyone right away and reviewed by us.',
    'report.thanks': 'Thank you! The message has been reported and hidden.',
    cancel: 'Cancel',
    privacy: 'Privacy',
    imprint: 'Legal notice',
    back: '← Back to the chat',

    'lang.switch': 'Deutsch',
    'theme.label': 'Color scheme: {mode}. Click to change.',
    'theme.system': 'Auto',
    'theme.light': 'Light',
    'theme.dark': 'Dark',

    'admin.title': 'Reported messages',
    'admin.password': 'Admin password',
    'admin.login': 'Log in',
    'admin.refresh': 'Refresh',
    'admin.empty': 'No open reports.',
    'admin.reports': '{n} report(s):',
    'admin.unhide': 'Show again',
    'admin.keepHidden': 'Keep hidden',
    'admin.state.deleted': 'older than 24h (deleted)',
    'admin.state.hidden': 'hidden',
    'admin.state.visible': 'visible',
    'admin.reportsTitle': 'Open reports',
    'admin.allTitle': 'All messages from the last 24 hours',
    'admin.allEmpty': 'No messages in the last 24 hours.',
    'admin.hide': 'Hide',
    'admin.show': 'Show',
    'admin.reportCount': '{n} report(s)',
    'admin.retentionNote': 'Reported messages are permanently deleted after 48 hours, so please review reports promptly.',

    'error.network': 'Cannot reach the server.',
    'error.generic': 'Something went wrong. Please try again.',
    'error.rate_limited': 'Please wait {retryAfter} more seconds.',
    'error.text_empty': 'The message cannot be empty.',
    'error.text_too_long': 'The message can be at most {max} characters long.',
    'error.name_too_long': 'The name can be at most {max} characters long.',
    'error.reason_empty': 'Please give a reason.',
    'error.reason_too_long': 'The reason can be at most {max} characters long.',
    'error.report_rate_limited': 'Too many reports. Please try again later.',
    'error.reply_not_found': 'The quoted message is no longer available. The quote was removed.',
    'error.reply_invalid': 'The quote is invalid.',
    'error.name_reserved': 'This name is reserved or too similar to a reserved name. Please choose another one.',
    'error.admin_locked': 'Too many failed attempts. Please wait {minutes} minute(s).',
    'error.not_found': 'Not found.',
    'error.wrong_password': 'Wrong password.',
  },
};

const I18N = (() => {
  const LANG_KEY = 'simplechat.lang';
  const THEME_KEY = 'simplechat.theme';
  const THEMES: ThemeChoice[] = ['system', 'light', 'dark'];
  const ICONS: Record<ThemeChoice, string> = { system: '◐', light: '☀', dark: '☾' };

  // localStorage kann blockiert sein (privater Modus o.ä.), dann eben ohne Merken.
  function read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function write(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // ignorieren
    }
  }

  /** Sprache aus der Adresse (?lang=de / ?lang=en), z.B. für Suchmaschinen und geteilte Links. */
  const urlLang = new URLSearchParams(location.search).get('lang');
  const forcedLang: Lang | null = urlLang === 'de' || urlLang === 'en' ? urlLang : null;

  /** ?lang= in der Adresse, sonst gespeicherte Wahl, sonst erste passende Browsersprache, sonst Englisch. */
  function detectLang(): Lang {
    if (forcedLang) return forcedLang;
    const stored = read(LANG_KEY);
    if (stored === 'de' || stored === 'en') return stored;
    const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const tag of preferred) {
      const base = tag.toLowerCase().split('-')[0];
      if (base === 'de' || base === 'en') return base;
    }
    return 'en';
  }

  function readTheme(): ThemeChoice {
    const stored = read(THEME_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  }

  /** "system" setzt kein Attribut, dann entscheidet das CSS per prefers-color-scheme. */
  function applyTheme(choice: ThemeChoice): void {
    if (choice === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', choice);
  }

  const lang = detectLang();
  let theme = readTheme();
  document.documentElement.lang = lang;
  applyTheme(theme);

  // Kanonische Adresse dieser Seite: ohne sonstige Parameter, mit ?lang= nur wenn ausdrücklich gewählt.
  // So zählt jede Sprachversion für Suchmaschinen als eigene Seite (siehe hreflang im <head>).
  if (!document.querySelector('link[rel="canonical"]')) {
    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = location.origin + location.pathname + (forcedLang ? `?lang=${forcedLang}` : '');
    document.head.append(canonical);
  }

  function t(key: string, params: Params = {}, fallback?: string): string {
    const template = DICT[lang][key] ?? fallback ?? key;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
  }

  /** Übersetzt alle Elemente mit data-i18n (Text) bzw. data-i18n-placeholder/-aria-label. */
  function translateDom(): void {
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n!);
    });
    for (const attr of ['placeholder', 'aria-label', 'content']) {
      document.querySelectorAll<HTMLElement>(`[data-i18n-${attr}]`).forEach((el) => {
        el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`)!));
      });
    }
  }

  function setupControls(): void {
    const other: Lang = lang === 'de' ? 'en' : 'de';
    document.querySelectorAll<HTMLButtonElement>('[data-action="toggle-lang"]').forEach((button) => {
      button.textContent = t('lang.switch');
      button.lang = other;
      button.addEventListener('click', () => {
        write(LANG_KEY, other);
        // ?lang= aus der Adresse entfernen, sonst würde es die neue Wahl überstimmen
        const url = new URL(location.href);
        url.searchParams.delete('lang');
        location.replace(url);
      });
    });

    const themeButtons = document.querySelectorAll<HTMLButtonElement>('[data-action="toggle-theme"]');
    const label = (): void => {
      const mode = t(`theme.${theme}`);
      themeButtons.forEach((button) => {
        button.textContent = `${ICONS[theme]} ${mode}`;
        button.setAttribute('aria-label', t('theme.label', { mode }));
        button.title = t('theme.label', { mode });
      });
    };
    themeButtons.forEach((button) =>
      button.addEventListener('click', () => {
        theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
        write(THEME_KEY, theme === 'system' ? null : theme);
        applyTheme(theme);
        label();
      }),
    );
    label();
  }

  document.addEventListener('DOMContentLoaded', () => {
    translateDom();
    setupControls();
  });

  return {
    lang,
    locale: lang === 'de' ? 'de-DE' : 'en-GB',
    t,
    /** Übersetzt eine Fehlerantwort des Servers anhand ihres Codes. */
    error(data: { code?: string; error?: string; [key: string]: unknown } | null): string {
      if (!data?.code) return t('error.generic');
      return t(`error.${data.code}`, data as Params, data.error ?? t('error.generic'));
    },
  };
})();
