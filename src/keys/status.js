'use strict';
// Ship Status: shields, hull, hydrogen fuel or quantum fuel as a ring that turns amber, then
// red and blinking as it drops. The shield key also shows each shield face.

const svg = require('../svg');
const fields = require('../fields');
const { idle, border, tint, own } = require('./common');
const { C } = svg;

function levelColor(v, spec) {
  if (v <= spec.danger) return C.red;
  if (v <= spec.warn) return C.amber;
  return C.green;
}

// Front, back, left, right as four arcs around a dot (the ship), seen from above, each
// coloured by that face's strength.
function faces(list, cx, cy, view) {
  if (!list || list.length < 2) return '';
  const col = (v) => tint(view, v <= 0.25 ? C.red : v <= 0.5 ? C.amber : C.green);
  const r = 12;
  const arcOpts = (v) => ({ stroke: col(v), strokeWidth: 5, cap: 'butt' });
  let out = svg.circle(cx, cy, 3, { fill: C.label });
  if (list.length >= 4) {
    out += svg.arc(cx, cy, r, -34, 34, arcOpts(list[0]));
    out += svg.arc(cx, cy, r, 146, 214, arcOpts(list[1]));
    out += svg.arc(cx, cy, r, 236, 304, arcOpts(list[2]));
    out += svg.arc(cx, cy, r, 56, 124, arcOpts(list[3]));
  } else {
    out += svg.arc(cx, cy, r, -76, 76, arcOpts(list[0]));
    out += svg.arc(cx, cy, r, 104, 256, arcOpts(list[1]));
  }
  return out;
}

module.exports = {
  id: 'status',
  defaults: { field: 'shields' },
  render(view) {
    const spec = own(fields.STATUS, view.settings.field) || fields.STATUS.shields;
    if (!view.hasFrame) return idle(view, spec.label);
    if (!fields.vehicle(view.frame)) return idle(view, spec.label, { word: 'NO SHIP', color: C.dim });
    const v = spec.get(view.frame);
    if (v === undefined || !Number.isFinite(v)) return idle(view, spec.label, { word: spec.none || 'NO DATA', color: C.dim });

    const level = Math.max(0, Math.min(1, v));
    let color = levelColor(level, spec);
    const critical = level <= spec.danger;
    if (critical && view.tick && !view.stale) color = '#7a1d1d';
    color = tint(view, color);

    const isShield = spec === fields.STATUS.shields;
    const faceList = isShield ? fields.shieldFaces(view.frame) : null;
    const showFaces = faceList && faceList.length >= 2;
    const body =
      svg.ring(72, 70, 50, level, color, { width: 10 }) +
      svg.fitText(72, showFaces ? 78 : 84, `${Math.round(level * 100)}%`, { max: showFaces ? 32 : 36, width: 74, fill: tint(view, C.text) }) +
      (showFaces ? faces(faceList, 72, 101, view) : '') +
      svg.fitText(72, 131, spec.label, { max: 18, width: 110, fill: critical ? color : C.label });
    return svg.key(body, { width: view.w, height: view.h, border: border(view, critical ? color : C.edge) });
  },
};
