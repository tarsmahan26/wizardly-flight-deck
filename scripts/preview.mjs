// Draws the suggested M18 pages as PNGs, from a demo flight, with each key drawn by the
// plugin's own code. Fonts: Barlow Semi Condensed stands in for Windows' Bahnschrift.
//   node scripts/preview.mjs <font dir> <out dir>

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

// A demo moment: flying in SCM, boost burning, a shield face knocked down.
const sim = new ShipSim();
Object.assign(sim.ship, { shields: 0.82, faces: [0.55, 1, 0.9, 0.85], health: 0.96, h2: 0.64, qt: 0.91, speed: 214.3, gear: 'RETRACTED', landed: false, lights: true, altitude: 1840, mode: 'SCM' });
sim.ship.boost = { engaged: true, output: 1, reserves: 0.58, critical: false };
sim.ship.annunciators.hit = 'MINOR_ON';
sim.ship.ifcs.ifcs_g_safe = { enabled: true, active: false }; // paused while boosting
sim.player.armistice = false;
sim.player.jurisdiction = 'Hurston Dynamics';
sim.player.hierarchy = [['stanton', 'Stanton'], ['hurston', 'Hurston']];
const frame = overTheWire(sim.frame());
// A fixed moment on a whole second plus 250 ms, so blinking parts are drawn in their "on" phase.
const NOW = Math.floor(Date.now() / 1000) * 1000 + 250;
const contract = { title: 'Escort Fuel Tank', objectives_completed: 1, objectives_total: 3, ends_at_unix_ms: NOW + 754000 };

const KEY = 144;
const GAP = 22;
const PAD = 40;
const W = PAD * 2 + KEY * 5 + GAP * 4;
const H = PAD * 2 + KEY * 3 + GAP * 2 + 70;

function page(p, index) {
  let body = `<rect x="0" y="0" width="${W}" height="${H}" fill="rgb(17,19,22)"/>`;
  body += `<rect x="10" y="10" width="${W - 20}" height="${H - 20}" rx="28" ry="28" fill="rgb(28,31,36)" stroke="rgb(52,57,64)" stroke-width="2"/>`;
  p.keys.forEach((row, r) =>
    row.forEach((k, c) => {
      const svg = draw(k.type, k.settings, { state: 'live', frame, contract, actions: ACTIONS }, { now: NOW });
      const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
      const x = PAD + c * (KEY + GAP);
      const y = PAD + r * (KEY + GAP);
      body += `<rect x="${x - 3}" y="${y - 3}" width="${KEY + 6}" height="${KEY + 6}" rx="18" ry="18" fill="rgb(8,9,11)"/>`;
      body += `<svg x="${x}" y="${y}" width="${KEY}" height="${KEY}" viewBox="0 0 144 144">${inner}</svg>`;
    }),
  );
  // The three page buttons under the screen keys, the current page lit.
  const by = PAD + KEY * 3 + GAP * 2 + 14;
  for (let i = 0; i < 3; i++) {
    const bx = W / 2 - 150 + i * 110;
    const lit = i === index;
    body += `<rect x="${bx}" y="${by}" width="80" height="34" rx="17" ry="17" fill="${lit ? 'rgb(56,200,255)' : 'rgb(46,50,56)'}"/>`;
    body += `<text x="${bx + 40}" y="${by + 23}" font-family="Bahnschrift" font-size="16" font-weight="bold" fill="${lit ? 'rgb(5,8,12)' : 'rgb(150,160,170)'}" text-anchor="middle">PAGE ${i + 1}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
}

PAGES.forEach((p, i) => {
  const svg = page(p, i);
  const png = new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Barlow Semi Condensed' }, fitTo: { mode: 'width', value: W * 2 } }).render().asPng();
  const file = path.join(outDir, `m18-page${i + 1}-${p.name.toLowerCase().replace(/\W+/g, '-')}.png`);
  fs.writeFileSync(file, png);
  console.log('wrote', file);
});
