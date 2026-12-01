// Language and color scheme.
//
// Classic script (not a module, no imports/exports): it is loaded blocking in the
// <head> so that the color scheme is settled before the page is painted. That way
// nothing flickers. chat.ts and admin.ts use the global I18N object.
//
// Language: every page exists once per language under its own address
// (e.g. /mayfly-chat/ = English, /eintagsfliege-chat/ = German) and is already
// rendered in that language by scripts/pages.ts. The language button switches to
// the other address. If the visitor's preferred language differs from the page,
// a small notice offers the other version (no automatic redirect).

type Lang = 'de' | 'en';
type ThemeChoice = 'system' | 'light' | 'dark';
type Params = Record<string, string | number | undefined>;

// All UI strings, generated from src/i18n/strings.json into public/js/strings.js
// (loaded right before this script).
declare const DICT: Record<Lang, Record<string, string>>;

const I18N = (() => {
  const LANG_KEY = 'simplechat.lang';
  const HINT_KEY = 'simplechat.langHint';
  const THEME_KEY = 'simplechat.theme';
  const THEMES: ThemeChoice[] = ['system', 'light', 'dark'];
  const ICONS: Record<ThemeChoice, string> = { system: '◐', light: '☀', dark: '☾' };

  // localStorage may be blocked (private mode etc.); then we just don't remember anything.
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
      // ignore
    }
  }

  /** The page's language is fixed by its address (rendered into <html lang> at build time). */
  const lang: Lang = document.documentElement.lang === 'de' ? 'de' : 'en';
  const other: Lang = lang === 'de' ? 'en' : 'de';

  /** The same page in the other language (from <meta name="alternate-page">), keeping the #hash. */
  function alternateUrl(): string {
    const target = document.querySelector<HTMLMetaElement>('meta[name="alternate-page"]')?.content;
    return target ? target + location.hash : location.href;
  }

  // Old links with ?lang=xx: go to the address of that language
  const urlLang = new URLSearchParams(location.search).get('lang');
  if (urlLang === other) location.replace(alternateUrl());

  /** Language the visitor prefers: their own earlier choice, else the first matching browser language. */
  function preferredLang(): Lang | null {
    const stored = read(LANG_KEY);
    if (stored === 'de' || stored === 'en') return stored;
    const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const tag of preferred) {
      const base = tag.toLowerCase().split('-')[0];
      if (base === 'de' || base === 'en') return base;
    }
    return null;
  }

  function readTheme(): ThemeChoice {
    const stored = read(THEME_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  }

  /** "system" sets no attribute; the CSS then decides via prefers-color-scheme. */
  function applyTheme(choice: ThemeChoice): void {
    if (choice === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', choice);
  }

  let theme = readTheme();
  applyTheme(theme);

  function t(key: string, params: Params = {}, fallback?: string): string {
    const template = DICT[lang][key] ?? fallback ?? key;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
  }

  /** Translates all elements with data-i18n (text) or data-i18n-placeholder/-aria-label/-content. */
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

  /** Small notice "This page is also available in English" if the visitor prefers the other language. */
  function showLanguageHint(): void {
    const target = preferredLang();
    if (!target || target === lang || read(HINT_KEY) === 'off') return;

    const bar = document.createElement('div');
    bar.className = 'lang-hint';
    bar.lang = target; // the notice is written in the language it offers
    bar.setAttribute('role', 'note');

    const text = document.createElement('span');
    text.textContent = DICT[target]['langHint.text']!;
    const link = document.createElement('a');
    link.href = alternateUrl();
    link.textContent = DICT[target]['langHint.action']!;
    link.addEventListener('click', () => write(LANG_KEY, target));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'lang-hint-close';
    close.textContent = '✕';
    close.setAttribute('aria-label', DICT[target]['langHint.close']!);
    close.addEventListener('click', () => {
      write(HINT_KEY, 'off'); // only stored because the visitor clicked
      bar.remove();
    });

    bar.append(text, link, close);
    document.body.prepend(bar);
  }

  function setupControls(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-action="toggle-lang"]').forEach((button) => {
      button.textContent = t('lang.switch');
      button.lang = other;
      button.addEventListener('click', () => {
        write(LANG_KEY, other); // remember the choice (only because the visitor clicked)
        location.href = alternateUrl();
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
    showLanguageHint();
  });

  return {
    lang,
    locale: lang === 'de' ? 'de-DE' : 'en-GB',
    t,
    /** Translates a server error response based on its code. */
    error(data: { code?: string; error?: string; [key: string]: unknown } | null): string {
      if (!data?.code) return t('error.generic');
      return t(`error.${data.code}`, data as Params, data.error ?? t('error.generic'));
    },
  };
})();
