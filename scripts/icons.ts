// Erzeugt die PNG-Icons für die Web-App aus public/icons/icon.svg.
// Aufruf: npm run icons   (nur nötig, wenn sich das Icon ändert)

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const dir = resolve(import.meta.dirname, '../public/icons');
const svg = readFileSync(resolve(dir, 'icon.svg'));

const sizes: Record<string, number> = {
  'icon-192.png': 192, // Android / Chrome
  'icon-512.png': 512, // Android / Chrome, Splashscreen
  'apple-touch-icon.png': 180, // iPhone / iPad Home-Bildschirm
};

for (const [file, size] of Object.entries(sizes)) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(resolve(dir, file), png);
  console.log(`${file}: ${size}×${size}, ${png.length} Bytes`);
}

// Vorschaubild für geteilte Links (Open Graph), 1200×630, mit Systemschriften gerendert
const og = readFileSync(resolve(dir, 'og-image.svg'));
const ogPng = new Resvg(og, { fitTo: { mode: 'width', value: 1200 }, font: { loadSystemFonts: true } })
  .render()
  .asPng();
writeFileSync(resolve(dir, '../og-image.png'), ogPng);
console.log(`og-image.png: 1200×630, ${ogPng.length} Bytes`);
