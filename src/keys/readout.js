'use strict';
// Readout: any one value from the game, such as speed, altitude, aUEC, CrimeStat, location or
// the tracked mission, chosen in the settings.

const svg = require('../svg');
const fields = require('../fields');
const fmt = require('../format');
const { idle, border, tint } = require('./common');
const { C } = svg;

// The tracked contract's progress and time left; the game sends its details once per revision.
function mission(view, which) {
  const c = view.contract;
  if (!c) return { value: undefined, sub: 'NO MISSION' };
  const title = (c.title || '').toUpperCase();
  if (which === 'mission') {
    const done = c.objectives_completed || 0;
    const total = c.objectives_total || 0;
    return { value: total ? `${done}/${total}` : '\u2014', sub: title, ratio: total ? done / total : undefined };
  }
  const ends = c.ends_at_unix_ms;
  if (!ends) return { value: 'NO LIMIT', sub: title, isText: true };
  // The end time is on the game's server clock, which the plugin keeps in step with.
  const left = (ends - (view.serverNow || view.now)) / 1000;
  return { value: fmt.duration(left), sub: title, warn: left < 120 };
}

// Why a value is missing: no ship or no player at all, debug info switched off, or the ship or
// player is there but this value isn't (no shields, no quantum fuel tank, and so on).
function missing(spec, fr) {
  if (spec.needsDebug) return fields.debug(fr) ? 'NO DATA' : 'DEBUG OFF';
  if (spec.group === 'Pilot') return fr.actor ? spec.none || 'NO DATA' : 'NO PLAYER';
  if (spec.group === 'Ship' || spec.group === 'Flight') return fields.vehicle(fr) ? spec.none || 'NO DATA' : 'NO SHIP';
  return spec.none || 'NO DATA';
}

module.exports = {
  id: 'readout',
  missing,
  defaults: { field: 'speed' },
  render(view) {
    const spec = fields.findReadout(view.settings.field) || fields.findReadout('speed');
    if (!view.hasFrame) return idle(view, spec.label);

    let value;
    let sub = spec.unit || '';
    let isText = !!spec.isText;
    let color = C.text;
    let ratio;
    if (spec.needs === 'contract') {
      const m = mission(view, spec.id);
      if (m.value === undefined) return idle(view, spec.label, { word: m.sub, color: C.dim });
      value = m.value;
      sub = m.sub;
      ratio = m.ratio;
      isText = !!m.isText;
      if (m.warn) color = view.tick ? C.red : C.amber;
    } else {
      const raw = spec.get(view.frame);
      if (raw === undefined || Number.isNaN(raw)) return idle(view, spec.label, { word: missing(spec, view.frame), color: C.dim });
      value = spec.text(raw);
      if (spec.id === 'crimestat' && raw > 0) color = C.red;
      if (spec.id === 'armistice') color = raw ? C.green : C.amber;
    }

    let body = svg.fitText(72, 32, spec.label, { max: 19, width: 120, fill: C.label });
    if (isText) {
      const lines = svg.wrap(String(value).toUpperCase(), 11, 3);
      const size = Math.min(26, ...lines.map((l) => svg.fitSize(l, 26, 124)));
      const top = 82 - ((lines.length - 1) * (size + 3)) / 2;
      lines.forEach((l, i) => {
        body += svg.text(72, top + i * (size + 3) + size / 3, l, { size, fill: tint(view, color) });
      });
    } else {
      body += svg.fitText(72, 92, String(value), { max: 46, width: 124, fill: tint(view, color) });
    }
    if (ratio !== undefined) body += svg.bar(22, 106, 100, 6, ratio, tint(view, C.cyan));
    const subLine = svg.wrap(sub, 18, 1)[0]; // nothing for a blank title
    if (subLine && !(spec.unit && String(value).endsWith(spec.unit))) {
      body += svg.fitText(72, 128, subLine, { max: 15, width: 120, fill: C.label });
    }
    return svg.key(body, { width: view.w, height: view.h, border: border(view) });
  },
};
