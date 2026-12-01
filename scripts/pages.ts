// Builds the language-specific pages and everything search engines need.
//
// Input:
// - src/pages/*.html and src/pages/manifest.webmanifest: templates (English static text,
//   elements marked with data-i18n / data-i18n-<attribute>)
// - src/i18n/strings.json: all UI strings for "en" and "de"
// - package.json "config.siteUrls": public URL per language
//   (override with the environment variables SITE_URL_EN / SITE_URL_DE)
//
// Output:
// - public/*.html, public/manifest.webmanifest, public/sitemap.xml         -> English (default)
// - public/de/*.html, public/de/manifest.webmanifest, public/de/sitemap.xml -> German
// - public/js/strings.js: the strings for the browser (classic script, defines DICT)
// - deploy/robots.txt: belongs at the ROOT of the domain
//
// Every page is fully rendered in its language, so search engines and link previews
// (WhatsApp, Signal, Discord, ...) see the right language without JavaScript.
//
// Usage: npm run pages   (also runs as part of npm run build)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Lang = 'en' | 'de';
const LANGS: Lang[] = ['en', 'de'];
const DEFAULT_LANG: Lang = 'en';
const OG_LOCALE: Record<Lang, string> = { en: 'en_US', de: 'de_DE' };
const OG_IMAGE: Record<Lang, string> = { en: 'og-image.png', de: 'og-image-de.png' };

const root = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  config?: { siteUrls?: Partial<Record<Lang, string>> };
};
const strings = JSON.parse(readFileSync(resolve(root, 'src/i18n/strings.json'), 'utf8')) as Record<
  Lang,
  Record<string, string>
>;

/** Public base URL per language, always ending in "/". */
const siteUrls = {} as Record<Lang, string>;
for (const lang of LANGS) {
  const raw = process.env[`SITE_URL_${lang.toUpperCase()}`] || pkg.config?.siteUrls?.[lang] || '';
  if (!/^https:\/\/[^/]+/.test(raw)) {
    console.error(`pages: please set package.json "config.siteUrls.${lang}" to an https:// URL.`);
    process.exit(1);
  }
  siteUrls[lang] = raw.replace(/\/+$/, '') + '/';
}

/** Output folder per language: the default language at the top level, others in a subfolder. */
const outDir = (lang: Lang): string => (lang === DEFAULT_LANG ? resolve(root, 'public') : resolve(root, 'public', lang));

interface Page {
  template: string;
  path: string; // URL path below the language base URL
  indexable: boolean;
  jsonLd?: boolean;
  priority?: string;
  changefreq?: string;
}

const pages: Page[] = [
  { template: 'index.html', path: '', indexable: true, jsonLd: true, priority: '1.0', changefreq: 'daily' },
  { template: 'datenschutz.html', path: 'datenschutz', indexable: true, priority: '0.3', changefreq: 'monthly' },
  { template: 'impressum.html', path: 'impressum', indexable: true, priority: '0.3', changefreq: 'yearly' },
  { template: 'admin.html', path: 'admin', indexable: false },
];

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string): string => escapeHtml(s).replace(/"/g, '&quot;');

function t(lang: Lang, key: string): string {
  const value = strings[lang][key];
  if (value === undefined) throw new Error(`pages: missing string "${key}" for "${lang}" in src/i18n/strings.json`);
  return value;
}

const pageUrl = (lang: Lang, page: Page): string => siteUrls[lang] + page.path;

/** Fills in the strings of one language: element text (data-i18n) and attributes (data-i18n-<attr>). */
function render(html: string, lang: Lang): string {
  let out = html.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);

  // <tag ... data-i18n="key" ...>text</tag>  (only used on elements that contain plain text).
  // data-build-text / data-build-<attr> work the same, but are only filled in here at build time
  // (for elements whose text the JavaScript controls afterwards, e.g. the send button countdown).
  out = out.replace(
    /(<([a-zA-Z][\w-]*)\b[^>]*\sdata-(?:i18n|build-text)="([^"]+)"[^>]*>)[\s\S]*?(<\/\2>)/g,
    (_match, open: string, _tag: string, key: string, close: string) => open + escapeHtml(t(lang, key)) + close,
  );

  // data-i18n-placeholder / -aria-label / -content="key" -> set or replace the attribute
  out = out.replace(/<[a-zA-Z][^>]*\sdata-(?:i18n|build)-(?:placeholder|aria-label|content)="[^"]*"[^>]*>/g, (tag) => {
    let result = tag;
    for (const attr of ['placeholder', 'aria-label', 'content']) {
      const key = new RegExp(`\\sdata-(?:i18n|build)-${attr}="([^"]+)"`).exec(result)?.[1];
      if (!key) continue;
      const value = escapeAttr(t(lang, key));
      const existing = new RegExp(`(\\s${attr}=")[^"]*(")`);
      result = existing.test(result)
        ? result.replace(existing, `$1${value}$2`)
        : result.replace(/\s*\/?>$/, (end) => ` ${attr}="${value}"${end}`);
    }
    return result;
  });
  return out;
}

/** Head tags that need full URLs: canonical, language versions, link preview, structured data. */
function headBlock(page: Page, lang: Lang): string {
  const other: Lang = lang === 'en' ? 'de' : 'en';
  const own = new URL(pageUrl(lang, page));
  const alt = new URL(pageUrl(other, page));
  // Where the language button leads: same page in the other language (path only if same origin)
  const lines = [`<meta name="alternate-page" content="${escapeAttr(alt.origin === own.origin ? alt.pathname : alt.href)}">`];

  if (page.indexable) {
    lines.push(
      `<link rel="canonical" href="${escapeAttr(own.href)}">`,
      ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${escapeAttr(pageUrl(l, page))}">`),
      `<link rel="alternate" hreflang="x-default" href="${escapeAttr(pageUrl(DEFAULT_LANG, page))}">`,
      `<meta property="og:url" content="${escapeAttr(own.href)}">`,
      `<meta property="og:locale" content="${OG_LOCALE[lang]}">`,
      `<meta property="og:locale:alternate" content="${OG_LOCALE[other]}">`,
      `<meta property="og:image" content="${escapeAttr(siteUrls[lang] + OG_IMAGE[lang])}">`,
      `<meta property="og:image:width" content="1200">`,
      `<meta property="og:image:height" content="630">`,
      `<meta property="og:image:alt" content="${escapeAttr(t(lang, 'og.imageAlt'))}">`,
    );
  }
  if (page.jsonLd) {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: t(lang, 'app.name'),
      alternateName: [t(other, 'app.name'), t(lang, 'app.shortName')].filter((n) => n !== t(lang, 'app.name')),
      url: own.href,
      description: t(lang, 'meta.chat'),
      inLanguage: lang,
      applicationCategory: 'CommunicationApplication',
      operatingSystem: 'Any',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      image: siteUrls[lang] + OG_IMAGE[lang],
    };
    // Data block, not executed (therefore compatible with the Content Security Policy)
    lines.push(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
  }
  return lines.map((line) => '  ' + line).join('\n');
}

function insertHeadBlock(html: string, block: string, template: string): string {
  const start = html.indexOf('<!-- seo:start');
  const startEnd = html.indexOf('-->', start) + 3;
  const end = html.indexOf('<!-- seo:end -->');
  if (start < 0 || end < 0) throw new Error(`pages: seo markers missing in src/pages/${template}`);
  return html.slice(0, startEnd) + '\n' + block + '\n  ' + html.slice(end);
}

// ---------- Pages ----------
for (const lang of LANGS) {
  mkdirSync(outDir(lang), { recursive: true });
  for (const page of pages) {
    const template = readFileSync(resolve(root, 'src/pages', page.template), 'utf8');
    const html = insertHeadBlock(render(template, lang), headBlock(page, lang), page.template);
    writeFileSync(resolve(outDir(lang), page.template), html, 'utf8');
  }

  // Web app manifest per language (name on the home screen)
  const manifest = JSON.parse(readFileSync(resolve(root, 'src/pages/manifest.webmanifest'), 'utf8')) as Record<string, unknown>;
  Object.assign(manifest, {
    name: t(lang, 'app.name'),
    short_name: t(lang, 'app.shortName'),
    description: t(lang, 'hint'),
    lang,
  });
  writeFileSync(resolve(outDir(lang), 'manifest.webmanifest'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // Sitemap per language (a sitemap may only list URLs below its own folder)
  const today = new Date().toISOString().slice(0, 10);
  const urls = pages
    .filter((p) => p.indexable)
    .map(
      (p) => `  <url>
    <loc>${escapeHtml(pageUrl(lang, p))}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
${LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${escapeAttr(pageUrl(l, p))}"/>`).join('\n')}
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeAttr(pageUrl(DEFAULT_LANG, p))}"/>
  </url>`,
    )
    .join('\n');
  writeFileSync(
    resolve(outDir(lang), 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`,
    'utf8',
  );
}

// ---------- Strings for the browser ----------
mkdirSync(resolve(root, 'public/js'), { recursive: true });
writeFileSync(
  resolve(root, 'public/js/strings.js'),
  `// Generated from src/i18n/strings.json by scripts/pages.ts – do not edit.\nconst DICT = ${JSON.stringify(strings)};\n`,
  'utf8',
);

// ---------- robots.txt ----------
const origins = new Set(LANGS.map((l) => new URL(siteUrls[l]).origin));
const robots = `# Mayfly Chat / Eintagsfliege – rules for search engines.
# This file belongs at the ROOT of the domain (${[...origins].map((o) => `${o}/robots.txt`).join(', ')}).
# If a robots.txt already exists there, copy the lines below into the existing one.
# Chat content (API) and the admin page must not be indexed.

User-agent: *
${LANGS.map((l) => {
  const base = new URL(siteUrls[l]).pathname;
  return `Disallow: ${base}api/\nDisallow: ${base}admin`;
}).join('\n')}

${LANGS.map((l) => `Sitemap: ${siteUrls[l]}sitemap.xml`).join('\n')}
`;
mkdirSync(resolve(root, 'deploy'), { recursive: true });
writeFileSync(resolve(root, 'deploy', 'robots.txt'), robots, 'utf8');
if (LANGS.some((l) => new URL(siteUrls[l]).pathname === '/')) writeFileSync(resolve(root, 'public', 'robots.txt'), robots, 'utf8');

console.log(`pages: ${LANGS.map((l) => `${l} → ${siteUrls[l]}`).join(', ')} – pages, manifests, sitemaps, strings.js, deploy/robots.txt`);
