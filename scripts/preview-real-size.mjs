// The suggested M18 pages at the M18's real key resolution: each key is drawn at 64 x 64
// pixels (what the device shows), then blown up 3x without smoothing, so the picture shows
// the real pixels. Fonts as in preview.mjs.
//   node scripts/preview-real-size.mjs <font dir> <out dir>

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const require = createRequire(import.meta.url);
const { ShipSim, ACTIONS } = require('../test/lib/sim.js');
const { overTheWire, draw } = require('../test/lib/views.js');
const { PAGES } = require('../layouts/m18.js');

const [fontDir, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const fontFiles = fs.readdirSync(fontDir).filter((f) => f.endsWith('.ttf')).map((f) => path.join(fontDir, f));
const font = { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Barlow Semi Condensed' };

// The same demo moment as preview.mjs.
const sim = new ShipSim();
Object.assign(sim.ship, { shields: 0.82, faces: [0.55, 1, 0.9, 0.85], health: 0.96, h2: 0.64, qt: 0.91, speed: 214.3, gear: 'RETRACTED', landed: false, lights: true, altitude: 1840, mode: 'SCM' });
sim.ship.boost = { engaged: true, output: 1, reserves: 0.58, critical: false };
sim.ship.annunciators.hit = 'MINOR_ON';
sim.ship.ifcs.ifcs_g_safe = { enabled: true, active: false };
sim.player.armistice = false;
sim.player.jurisdiction = 'Hurston Dynamics';
sim.player.hierarchy = [['stanton', 'Stanton'], ['hurston', 'Hurston']];
const frame = overTheWire(sim.frame());
const NOW = Math.floor(Date.now() / 1000) * 1000 + 250;
const contract = { title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: NOW + 754000 };

const DEVICE = 64; // the M18's key resolution
const ZOOM = 3;
const KEY = DEVICE * ZOOM;
const GAP = 16;
const PAD = 24;
const W = PAD * 2 + KEY * 5 + GAP * 4;
const H = PAD * 2 + KEY * 3 + GAP * 2 + 40;

PAGES.forEach((p, index) => {
  let body = `<rect x="0" y="0" width="${W}" height="${H}" fill="rgb(17,19,22)"/>`;
  p.keys.forEach((row, r) =>
    row.forEach((k, c) => {
      const svg = draw(k.type, k.settings, { state: 'live', frame, contract, actions: ACTIONS }, { now: NOW });
      const png = new Resvg(svg, { font, fitTo: { mode: 'width', value: DEVICE } }).render().asPng();
      const x = PAD + c * (KEY + GAP);
      const y = PAD + r * (KEY + GAP);
      body += `<image x="${x}" y="${y}" width="${KEY}" height="${KEY}" image-rendering="optimizeSpeed" href="data:image/png;base64,${Buffer.from(png).toString('base64')}"/>`;
    }),
  );
  body += `<text x="${W / 2}" y="${H - 18}" font-family="Barlow Semi Condensed" font-size="18" font-weight="bold" fill="rgb(150,160,170)" text-anchor="middle">Page ${index + 1}: each key at the M18's 64 x 64 pixels, shown 3x</text>`;
  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
  const out = new Resvg(page, { font, fitTo: { mode: 'width', value: W } }).render().asPng();
  const file = path.join(outDir, `m18-page${index + 1}-real-pixels.png`);
  fs.writeFileSync(file, out);
  console.log('wrote', file);
});
