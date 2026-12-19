'use strict';
// Fuzz: the settings panel gets broken, odd and hostile messages (settings, shared settings, the
// plugin's status reports and action lists) for every key type. It must never throw, never turn
// text into markup (no injected elements), and only ever save settings of the right kinds.
// Run `npm run build` first.
//   node test/fuzz/pi.js [messages per panel=1500] [seed=1]

const { openPanel, PREFIX, sleep } = require('../lib/panel');

const COUNT = Number(process.argv[2]) || 1500;
let seed = (Number(process.argv[3]) || 1) >>> 0;
function rng() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(rng() * list.length)];
const chance = (p) => rng() < p;

const EVIL = ['<img src=x onerror="window.__pwned=1">', '<script>window.__pwned=1</script>', '<b>bold</b>', '"><svg onload=window.__pwned=1>', 'javascript:window.__pwned=1'];
const WEIRD = [null, undefined, true, 0, -1, 1e308, NaN, '', 'x', 'constructor', '__proto__', 'toString', 'W'.repeat(3000), [], [1, 'a'], {}, { a: {} }, ...EVIL];
const TYPES = ['boost', 'status', 'toggle', 'quantum', 'mode', 'warnings', 'readout', 'button', 'link'];
const STATES = ['live', 'stale', 'starting', 'game-off', 'telemetry-off', 'no-passphrase', 'bad-passphrase', 'connecting', 'waiting', 'error', 'something-new', ...WEIRD];

function weirdAction() {
  return {
    name: chance(0.6) ? pick(['v_lights', 'v_flightready', 'v_self_destruct', 'v_invoke_ping']) : pick(WEIRD),
    label: pick(['Lights', ...WEIRD]),
    category: pick(['vehicle', 'ifcs', ...WEIRD]),
    group: pick(['Ship', 'Flight', 'Other', ...WEIRD]),
    holdable: pick([true, false, 'yes', null]),
  };
}

function randomReport() {
  if (chance(0.1)) return pick(WEIRD);
  return {
    type: chance(0.9) ? 'status' : pick(WEIRD),
    link: chance(0.85) ? { state: pick(STATES), detail: pick(['', 'not the game', 'settings', 'profile LIVE', ...WEIRD]) } : pick(WEIRD),
    port: pick([2942, 8080, '2942', ...WEIRD]),
    live: pick([true, false, ...WEIRD]),
    fromGame: pick([true, false, 'yes']),
    actionsBlocked: pick([true, false, 1]),
    ship: pick(['RSI Perseus', ...WEIRD]),
    actions: chance(0.8) ? Array.from({ length: Math.floor(rng() * 12) }, weirdAction) : pick(WEIRD),
  };
}

function randomMessage() {
  const roll = rng();
  if (roll < 0.3) return { event: 'didReceiveSettings', action: PREFIX + pick(TYPES), context: 'key-ctx', payload: chance(0.85) ? { settings: pick([{ field: pick(WEIRD) }, { press: pick(WEIRD) }, { lamp: pick(WEIRD) }, { gameAction: pick(WEIRD), label: pick(WEIRD), holdMs: pick(WEIRD) }, ...WEIRD]) } : pick(WEIRD) };
  if (roll < 0.5) return { event: 'didReceiveGlobalSettings', payload: chance(0.85) ? { settings: { passphrase: pick(['', 'secret', ...WEIRD]), port: pick([2942, '', 99999, ...WEIRD]), gameFolder: pick(['', 'D:\\Games', ...WEIRD]), debugLog: pick([true, false, ...WEIRD]) } } : pick(WEIRD) };
  if (roll < 0.95) return { event: 'sendToPropertyInspector', action: PREFIX + pick(TYPES), context: 'key-ctx', payload: randomReport() };
  return { event: pick(['somethingNew', '', null, 42, 'constructor']), payload: pick(WEIRD) };
}

(async () => {
  const problems = [];
  let delivered = 0;
  for (const type of TYPES) {
    const p = openPanel(type, chance(0.5) ? {} : { field: pick(WEIRD) });
    await sleep(5);
    p.window.__pwned = 0;
    for (let i = 0; i < COUNT; i++) {
      const msg = randomMessage();
      try {
        if (chance(0.03)) p.receiveRaw(pick(['not json', '', '{', 'null', '42', '"text"', '[]', 'true']));
        p.receive(msg);
        delivered += 1;
      } catch (err) {
        problems.push(`${type}: ${msg.event} threw ${err && err.message}\n   message: ${JSON.stringify(msg).slice(0, 300)}`);
        if (problems.length > 20) break;
      }
      // Now and then the player uses the panel too.
      if (chance(0.05)) {
        try {
          for (const id of ['field', 'press', 'gameAction', 'holdMs', 'label', 'passphrase', 'port', 'gameFolder', 'debugLog']) {
            const el = p.$(id);
            if (!el || el.hidden) continue;
            if (el.type === 'checkbox') el.checked = chance(0.5);
            else if (el.tagName === 'SELECT') el.selectedIndex = el.options.length ? Math.floor(rng() * el.options.length) : -1;
            else el.value = pick(['', '2942', '70000', 'abc', ...EVIL]);
            el.dispatchEvent(new p.window.Event(chance(0.5) ? 'change' : 'input'));
          }
          if (chance(0.3) && p.$('retry')) p.$('retry').click();
        } catch (err) {
          problems.push(`${type}: using the panel threw ${err && err.message}`);
        }
      }
    }
    await sleep(2000); // let the save timers run
    // Nothing a message carried may have become markup.
    const doc = p.window.document;
    const injected = doc.querySelectorAll('img, script, iframe, object, embed, svg, [onerror], [onload], a[href^="javascript"]');
    if (injected.length) problems.push(`${type}: ${injected.length} injected element(s), e.g. ${injected[0].outerHTML.slice(0, 120)}`);
    if (p.window.__pwned) problems.push(`${type}: a message ran script`);
    const helpHtml = doc.getElementById('help').innerHTML;
    for (const e of EVIL) if (helpHtml.includes(e)) problems.push(`${type}: help box holds raw text from a message: ${e}`);
    // What the panel saved must have the right kinds.
    for (const m of p.sent) {
      if (m.event === 'setGlobalSettings') {
        const g = m.payload || {};
        if (typeof g.passphrase !== 'string') problems.push(`${type}: saved a passphrase that is not text: ${JSON.stringify(g.passphrase)}`);
        if (!(g.port === '' || (Number.isInteger(g.port) && g.port >= 1024 && g.port <= 65535))) problems.push(`${type}: saved port ${JSON.stringify(g.port)}`);
        if (typeof g.gameFolder !== 'string') problems.push(`${type}: saved a game folder that is not text`);
        if (typeof g.debugLog !== 'boolean') problems.push(`${type}: saved debugLog ${JSON.stringify(g.debugLog)}`);
      }
      if (m.event === 'setSettings' && type === 'button') {
        const s = m.payload || {};
        if (typeof s.gameAction !== 'string' || typeof s.label !== 'string' || typeof s.holdMs !== 'number' || !Number.isFinite(s.holdMs)) problems.push(`button: saved odd settings ${JSON.stringify(s).slice(0, 200)}`);
      }
    }
    p.window.close();
  }
  const unique = [...new Set(problems)];
  console.log(`settings panel fuzz: ${delivered} messages over ${TYPES.length} key types`);
  console.log(unique.length ? unique.slice(0, 25).map((x) => 'PROBLEM: ' + x).join('\n') : 'no problems');
  process.exit(unique.length ? 1 : 0);
})();
