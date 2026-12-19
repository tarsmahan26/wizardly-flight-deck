// Writes docs/LAYOUT.md, the suggested M18 layout, from layouts/m18.js, naming each key the
// way VSD Craft's action list and the key settings name it.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { PAGES } = require('../layouts/m18.js');
const fields = require('../src/fields.js');
const actions = require('../src/actions.js');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src', 'manifest.json'), 'utf8'));
const NAMES = Object.fromEntries(manifest.Actions.map((a) => [a.UUID.split('.').pop(), a.Name]));

const nice = (s) => (s.charAt(0) + s.slice(1).toLowerCase()).replace(/\b(atc|esp|qt|hud|ptt|vtol|nav|scm)\b/gi, (w) => w.toUpperCase());
function describe(k) {
  const name = NAMES[k.type];
  const s = k.settings;
  switch (k.type) {
    case 'status': return `${name}: ${fields.STATUS[s.field].long}`;
    case 'toggle': return `${name}: ${fields.findToggle(s.field).long}`;
    case 'readout': return `${name}: ${fields.findReadout(s.field).long}`;
    case 'button': return `${name}: ${nice(actions.labelFor(s.gameAction))}`;
    case 'quantum': return `${name} (press engages the drive)`;
    case 'mode': return `${name} (press switches NAV and SCM)`;
    case 'warnings': return `${name}: all ten`;
    default: return name;
  }
}

let md = `# Suggested Stream Dock M18 layout\n\nThree pages of 5 x 3 keys. Use the M18's page buttons to switch pages. Page 1 is all you need to start; pages 2 and 3 are extras.\n\nTo set a key up in VSD Craft: drag the action from **Wizardly Flight Deck** in the action list onto the key, then pick the option shown after the colon in the key's settings panel.\n\n`;
PAGES.forEach((p, i) => {
  md += `## Page ${i + 1}: ${p.name}\n\n![Page ${i + 1}](m18-page${i + 1}-${p.name.toLowerCase().replace(/\W+/g, '-')}.png)\n\n`;
  md += `At the M18's real 64 x 64 pixels per key, blown up 3 times: [page ${i + 1} at real pixels](m18-page${i + 1}-real-pixels.png)\n\n`;
  md += '| | Column 1 | Column 2 | Column 3 | Column 4 | Column 5 |\n|---|---|---|---|---|---|\n';
  p.keys.forEach((row, r) => {
    md += `| **Row ${r + 1}** | ${row.map(describe).join(' | ')} |\n`;
  });
  md += '\n';
});
md += `Page 3's FPS, ping, server FPS and shard keys need **Game Telemetry Debug Info** set to **Yes** in the game options.\n`;
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs', 'LAYOUT.md'), md);
console.log('wrote docs/LAYOUT.md');
