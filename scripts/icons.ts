// Generates the PNG icons for the web app from public/icons/icon.svg.
// Usage: npm run icons   (only needed when the icon changes)

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const dir = resolve(import.meta.dirname, '../public/icons');
const svg = readFileSync(resolve(dir, 'icon.svg'));

const sizes: Record<string, number> = {
  'icon-192.png': 192, // Android / Chrome
  'icon-512.png': 512, // Android / Chrome, splash screen
  'apple-touch-icon.png': 180, // iPhone / iPad home screen
};

for (const [file, size] of Object.entries(sizes)) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(resolve(dir, file), png);
  console.log(`${file}: ${size}×${size}, ${png.length} bytes`);
}

// Preview image for shared links (Open Graph), 1200×630, rendered with system fonts
const og = readFileSync(resolve(dir, 'og-image.svg'));
const ogPng = new Resvg(og, { fitTo: { mode: 'width', value: 1200 }, font: { loadSystemFonts: true } })
  .render()
  .asPng();
writeFileSync(resolve(dir, '../og-image.png'), ogPng);
console.log(`og-image.png: 1200×630, ${ogPng.length} bytes`);
