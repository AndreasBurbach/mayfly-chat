// Erzeugt alles, was für Suchmaschinen die vollständige Adresse der Seite braucht:
//
// - im <head> von index/datenschutz/impressum (zwischen seo:start und seo:end):
//   Sprachverweise (hreflang), Vorschau-Adressen (og:url, og:image), strukturierte Daten
// - public/sitemap.xml
// - deploy/robots.txt (gehört an die Wurzel der Domain!) und, falls die Seite direkt
//   an der Domain-Wurzel läuft, zusätzlich public/robots.txt
//
// Die Adresse steht in package.json unter "config.siteUrl" (oder Umgebungsvariable SITE_URL).
// Aufruf: npm run seo   (läuft auch bei npm run build mit)

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { config?: { siteUrl?: string } };
const siteUrl = (process.env.SITE_URL || pkg.config?.siteUrl || '').replace(/\/+$/, '');
if (!/^https:\/\/[^/]+/.test(siteUrl)) {
  console.error('seo: Bitte in package.json "config": { "siteUrl": "https://..." } eintragen.');
  process.exit(1);
}
const base = siteUrl + '/';
const basePath = new URL(base).pathname; // z.B. "/eintagsfliege-chat/"
const today = new Date().toISOString().slice(0, 10);

const pages = [
  { file: 'index.html', path: '', priority: '1.0', changefreq: 'daily', jsonLd: true },
  { file: 'datenschutz.html', path: 'datenschutz', priority: '0.3', changefreq: 'monthly', jsonLd: false },
  { file: 'impressum.html', path: 'impressum', priority: '0.3', changefreq: 'yearly', jsonLd: false },
];

const url = (path: string, lang?: 'de' | 'en') => base + path + (lang ? `?lang=${lang}` : '');
const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function headBlock(page: (typeof pages)[number]): string {
  const lines = [
    // Englisch ist Standard (x-default), Deutsch und Englisch zusätzlich als eigene Adressen
    `<link rel="alternate" hreflang="en" href="${escapeAttr(url(page.path, 'en'))}">`,
    `<link rel="alternate" hreflang="de" href="${escapeAttr(url(page.path, 'de'))}">`,
    `<link rel="alternate" hreflang="x-default" href="${escapeAttr(url(page.path))}">`,
    `<meta property="og:url" content="${escapeAttr(url(page.path))}">`,
    `<meta property="og:image" content="${escapeAttr(base + 'og-image.png')}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="Mayfly Chat – the chat that forgets everything after 24 hours">`,
  ];
  if (page.jsonLd) {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Mayfly Chat',
      alternateName: ['Mayfly', 'Eintagsfliege'],
      url: base,
      description:
        'An open, anonymous chat room without sign-up: one message per minute, everything is gone after 24 hours.',
      inLanguage: ['en', 'de'],
      applicationCategory: 'CommunicationApplication',
      operatingSystem: 'Any',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      image: base + 'og-image.png',
    };
    // Datenblock, wird nicht ausgeführt (deshalb mit der Content-Security-Policy vereinbar)
    lines.push(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
  }
  return lines.map((l) => '  ' + l).join('\n');
}

for (const page of pages) {
  const file = resolve(root, 'public', page.file);
  const html = readFileSync(file, 'utf8');
  const start = html.indexOf('<!-- seo:start');
  const startEnd = html.indexOf('-->', start) + 3;
  const end = html.indexOf('<!-- seo:end -->');
  if (start < 0 || end < 0) throw new Error(`seo: Markierungen fehlen in ${page.file}`);
  const updated = html.slice(0, startEnd) + '\n' + headBlock(page) + '\n  ' + html.slice(end);
  if (updated !== html) writeFileSync(file, updated, 'utf8');
}

// Sitemap mit beiden Sprachversionen je Seite
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pages
  .map(
    (p) => `  <url>
    <loc>${url(p.path)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${escapeAttr(url(p.path, 'en'))}"/>
    <xhtml:link rel="alternate" hreflang="de" href="${escapeAttr(url(p.path, 'de'))}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeAttr(url(p.path))}"/>
  </url>`,
  )
  .join('\n')}
</urlset>
`;
writeFileSync(resolve(root, 'public', 'sitemap.xml'), sitemap, 'utf8');

// robots.txt: Chat-Inhalte (API) und Admin nicht indexieren
const robots = `# Mayfly Chat / Eintagsfliege – Regeln für Suchmaschinen.
# Diese Datei gehört an die WURZEL der Domain (${new URL(base).origin}/robots.txt).
# Gibt es dort schon eine robots.txt, die Zeilen unten in die bestehende übernehmen.

User-agent: *
Disallow: ${basePath}api/
Disallow: ${basePath}admin

Sitemap: ${base}sitemap.xml
`;
writeFileSync(resolve(root, 'deploy', 'robots.txt'), robots, 'utf8');
if (basePath === '/') writeFileSync(resolve(root, 'public', 'robots.txt'), robots, 'utf8');

console.log(`seo: ${base} → head-Blöcke, public/sitemap.xml, deploy/robots.txt aktualisiert`);
