'use strict';
// Number and text formatting for small key faces.

const DASH = '\u2014';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function fixed(v, precision = 0) {
  if (!finite(v)) return DASH;
  const out = v.toFixed(precision);
  return out === '-0' || /^-0\.0*$/.test(out) ? out.slice(1) : out;
}

function percent(ratio) {
  if (!finite(ratio)) return DASH;
  return `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
}

// 1234 -> 1.2k, 5800000 -> 5.8M.
function compact(v, precision = 1) {
  if (!finite(v)) return DASH;
  const abs = Math.abs(v);
  const units = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ];
  for (const [size, suffix] of units) {
    if (abs >= size) {
      const scaled = v / size;
      const p = Math.abs(scaled) >= 100 ? 0 : precision;
      return `${fixed(scaled, p)}${suffix}`;
    }
  }
  return fixed(v, 0);
}

// Seconds, rounded up, as m:ss or h:mm:ss.
function duration(seconds) {
  if (!finite(seconds)) return DASH;
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

// Metres in the HUD's units: m, km, Mm, Gm.
function distance(metres) {
  if (!finite(metres)) return DASH;
  const m = Math.max(0, metres);
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 1e6) return `${fixed(m / 1e3, 1)} km`;
  if (m < 1e9) return `${fixed(m / 1e6, 2)} Mm`;
  return `${fixed(m / 1e9, 2)} Gm`;
}

function words(text) {
  return String(text || '').replace(/_/g, ' ');
}

module.exports = { DASH, finite, fixed, percent, compact, duration, distance, words };
