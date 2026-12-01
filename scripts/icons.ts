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

// Preview images for shared links (Open Graph), 1200×630, rendered with system fonts.
// The template is English; the German version replaces the three texts.
const ogTemplate = readFileSync(resolve(dir, 'og-image.svg'), 'utf8');
const ogVariants: Record<string, [string, string][]> = {
  'og-image.png': [],
  'og-image-de.png': [
    ['>Mayfly Chat<', '>Eintagsfliege<'],
    ['>The chat that forgets everything after 24 hours.<', '>Der Chat, der nach 24 Stunden alles vergisst.<'],
    ['>anonymous · one message per minute · no tracking<', '>anonym · eine Nachricht pro Minute · kein Tracking<'],
  ],
};
for (const [file, replacements] of Object.entries(ogVariants)) {
  let svgText = ogTemplate;
  for (const [from, to] of replacements) {
    if (!svgText.includes(from)) throw new Error(`og-image.svg: text not found: ${from}`);
    svgText = svgText.replace(from, to);
  }
  const png = new Resvg(svgText, { fitTo: { mode: 'width', value: 1200 }, font: { loadSystemFonts: true } })
    .render()
    .asPng();
  writeFileSync(resolve(dir, '..', file), png);
  console.log(`${file}: 1200×630, ${png.length} bytes`);
}
