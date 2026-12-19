// Builds the VSD Craft plugin folder and its installers.
//
//   build/com.wizardlygaming.streamdock.flightdeck.sdPlugin/   the plugin, ready to copy
//   dist/com.wizardlygaming.streamdock.flightdeck.sdPlugin      installer (ZIP bytes, no .zip)
//   dist/WizardlyFlightDeck-<version>.zip                       the same folder as a plain zip
//
// The plugin's code is bundled into one file, so it runs on VSD Craft's built-in Node 20
// with nothing to install.

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { pluginIcon, categoryIcon, actionIcon, ACTION_IDS } from './art.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const ID = 'com.wizardlygaming.streamdock.flightdeck';
const FOLDER = `${ID}.sdPlugin`;
const out = path.join(root, 'build', FOLDER);
const dist = path.join(root, 'dist');
const args = new Set(process.argv.slice(2));

const write = (rel, data) => {
  const file = path.join(out, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};

// 1. Fresh output folder.
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 2. The proto descriptor, if the .proto files are newer.
const descriptor = path.join(root, 'src', 'telemetry.descriptor.json');
const protoTime = Math.max(...['api', 'types'].map((n) => fs.statSync(path.join(root, 'proto/sc/game/telemetry/v1', `${n}.proto`)).mtimeMs));
if (!fs.existsSync(descriptor) || fs.statSync(descriptor).mtimeMs < protoTime) {
  await import('./gen-descriptor.mjs');
}

// 3. Bundle the backend.
const result = await esbuild.build({
  entryPoints: [path.join(root, 'src', 'index.js')],
  outfile: path.join(out, 'plugin', 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  minify: false,
  keepNames: true,
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  define: { 'process.env.FLIGHTDECK_VERSION': JSON.stringify(pkg.version) },
  banner: {
    js: `// Wizardly Flight Deck ${pkg.version}, built ${new Date().toISOString().slice(0, 10)}. Unofficial and independent;\n// neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games.\n// Bundled third-party code: see THIRD-PARTY-NOTICES.txt in the plugin folder.`,
  },
});

// 4. Licence notices for every bundled package.
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const all = [...input.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)];
  if (!all.length) continue;
  const last = all[all.length - 1];
  const rel = input.slice(0, last.index + 'node_modules/'.length + last[1].length);
  if (packages.has(rel)) continue;
  const dir = path.join(root, rel);
  const m = [rel, last[1]];
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const licenceFile = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  packages.set(rel, {
    name: m[1],
    version: meta.version,
    license: meta.license || '',
    text: licenceFile ? fs.readFileSync(path.join(dir, licenceFile), 'utf8').trim() : `License: ${meta.license || 'see package'}`,
  });
}
let notices = 'Wizardly Flight Deck bundles the following open source packages in plugin/index.js.\n\n';
for (const p of [...packages.values()].sort((a, b) => a.name.localeCompare(b.name))) notices += `${'='.repeat(72)}\n${p.name} ${p.version} (${p.license})\n${'='.repeat(72)}\n${p.text}\n\n`;
write('THIRD-PARTY-NOTICES.txt', notices);

// 5. Manifest, stamped with the package version.
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src', 'manifest.json'), 'utf8'));
manifest.Version = pkg.version;
write('manifest.json', JSON.stringify(manifest, null, 2) + '\n');

// 6. Language files. VSD Craft looks one up per system language, so every one it knows is
//    shipped; all carry the English text for now.
const lang = { Name: manifest.Name, Description: manifest.Description, Category: manifest.Category };
for (const a of manifest.Actions) lang[a.UUID] = { Name: a.Name, Tooltip: a.Tooltip };
lang.Localization = {};
for (const code of ['en', 'de', 'el', 'es', 'fr', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'tr', 'zh_CN', 'zh_HK']) {
  write(`${code}.json`, JSON.stringify(lang, null, 2) + '\n');
}

// 7. Artwork: the plugin and category icons, the action list icons, and each key's default
//    face, drawn by the key's own code with the plugin not yet linked.
write('static/plugin.svg', pluginIcon());
write('static/category.svg', categoryIcon());
for (const id of ACTION_IDS) write(`static/actions/${id}.svg`, actionIcon(id));
const { TYPES } = require(path.join(root, 'src', 'keys', 'index.js'));
for (const [id, mod] of Object.entries(TYPES)) {
  const view = {
    now: 0, tick: false, w: 144, h: 144, settings: { ...mod.defaults }, local: {},
    link: { state: 'preview', detail: '' }, live: false, stale: false, hasFrame: false, frame: null,
    dead: false, contract: null, actionCount: 0, actionsBlocked: false, allowed: () => true,
  };
  write(`static/keys/${id}.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n${mod.render(view)}\n`);
}
for (const a of manifest.Actions) {
  for (const p of [a.Icon, ...a.States.map((s) => s.Image)]) {
    if (!fs.existsSync(path.join(out, p))) throw new Error(`manifest points at a missing file: ${p}`);
  }
}

// 8. The settings panel and the lists it offers.
for (const f of ['index.html', 'pi.css', 'pi.js']) write(`propertyInspector/${f}`, fs.readFileSync(path.join(root, 'src', 'pi', f)));
const fields = require(path.join(root, 'src', 'fields.js'));
const actions = require(path.join(root, 'src', 'actions.js'));
const piData = {
  version: pkg.version,
  readouts: fields.READOUTS.map(({ id, group, long, needs, needsDebug }) => ({ id, group, long, needs, needsDebug })),
  status: Object.entries(fields.STATUS).map(([id, s]) => ({ id, long: s.long })),
  toggles: fields.TOGGLES.map(({ id, group, long }) => ({ id, group, long })),
  lamps: fields.LAMPS.map(({ id, label, long }) => ({ id, label, long })),
  offlineActions: actions.OFFLINE_LIST.flatMap(([category, names]) =>
    names.map((name) => ({ name, category, holdable: actions.HOLDABLE.has(name), label: actions.labelFor(name), group: actions.GROUP_NAMES[category] || category })),
  ),
  labels: actions.LABELS,
  holdToConfirm: [...actions.HOLD_TO_CONFIRM],
  holdable: [...actions.HOLDABLE],
};
write('propertyInspector/pi-data.js', `/* Generated by scripts/build.mjs. */\nwindow.FD_DATA = ${JSON.stringify(piData)};\n`);

// 9. Licences and notices travel with the plugin.
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE.txt'));
fs.copyFileSync(path.join(root, 'NOTICE'), path.join(out, 'NOTICE.txt'));
for (const f of fs.readdirSync(path.join(root, 'LICENSES'))) write(`LICENSES/${f}`, fs.readFileSync(path.join(root, 'LICENSES', f)));

// 10. Installers.
if (!args.has('--no-package')) {
  fs.mkdirSync(dist, { recursive: true });
  const files = {};
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const rel = path.relative(out, full).split(path.sep).join('/');
      if (name.startsWith('.') || rel === 'plugin/log' || rel.startsWith('plugin/log/')) continue;
      if (fs.statSync(full).isDirectory()) walk(full);
      else files[`${FOLDER}/${rel}`] = [new Uint8Array(fs.readFileSync(full)), { mtime: new Date('2026-12-19T00:00:00Z') }];
    }
  };
  walk(out);
  const zip = zipSync(files, { level: 9 });
  const installer = path.join(dist, FOLDER);
  const plain = path.join(dist, `WizardlyFlightDeck-${pkg.version}.zip`);
  fs.writeFileSync(installer, zip);
  fs.writeFileSync(plain, zip);

  // Read it back: one wrapper folder, the manifest, the backend and every panel file.
  const back = unzipSync(new Uint8Array(fs.readFileSync(installer)));
  const names = Object.keys(back);
  const tops = new Set(names.map((n) => n.split('/')[0]));
  if (tops.size !== 1 || !tops.has(FOLDER)) throw new Error(`installer must hold one ${FOLDER} folder, found ${[...tops]}`);
  for (const need of ['manifest.json', 'plugin/index.js', 'propertyInspector/index.html', 'propertyInspector/pi.js', 'propertyInspector/pi-data.js', 'en.json', 'LICENSE.txt']) {
    if (!names.includes(`${FOLDER}/${need}`)) throw new Error(`installer is missing ${need}`);
  }
  const m = JSON.parse(new TextDecoder().decode(back[`${FOLDER}/manifest.json`]));
  if (m.Version !== pkg.version) throw new Error('installer manifest has the wrong version');
  console.log(`installer: ${path.relative(root, installer)} (${(zip.length / 1024).toFixed(0)} KB, ${names.length} files)`);
  console.log(`plain zip: ${path.relative(root, plain)}`);
}
console.log(`plugin folder: ${path.relative(root, out)} (backend ${(fs.statSync(path.join(out, 'plugin', 'index.js')).size / 1024).toFixed(0)} KB)`);
