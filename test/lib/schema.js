'use strict';
// Checks a plain frame object against the real telemetry schema: every key must be a field
// of its message, and every enum value a member of its enum. Test frames that pass this use
// the game's real field names, so the plugin's readers are tested against the real schema.

const descriptor = require('../../src/telemetry.descriptor.json');

const NS = descriptor.nested.sc.nested.game.nested.telemetry.nested.v1.nested;

// Every type by short name and by Parent.Child name.
const TYPES = {};
for (const [name, t] of Object.entries(NS)) {
  TYPES[name] = t;
  if (t.nested) for (const [child, c] of Object.entries(t.nested)) TYPES[`${name}.${child}`] = c;
}

function resolve(typeName, parent) {
  const short = typeName.replace(/^sc\.game\.telemetry\.v1\./, '');
  if (parent && TYPES[`${parent}.${short}`]) return [`${parent}.${short}`, TYPES[`${parent}.${short}`]];
  if (TYPES[short]) return [short, TYPES[short]];
  return [short, null];
}

const SCALARS = new Set(['double', 'float', 'int32', 'int64', 'uint32', 'uint64', 'sint32', 'sint64', 'fixed32', 'fixed64', 'sfixed32', 'sfixed64', 'bool', 'string', 'bytes']);

function check(typeName, obj, where = typeName, parentName) {
  const [fullName, type] = resolve(typeName, parentName);
  if (!type || !type.fields) throw new Error(`${where}: unknown message type ${typeName}`);
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`${where}: expected an object`);
  for (const [key, value] of Object.entries(obj)) {
    const field = type.fields[key];
    if (!field) throw new Error(`${where}.${key}: no such field in ${fullName}`);
    if (value === undefined) continue; // not set
    const values = field.rule === 'repeated' ? value : [value];
    if (field.rule === 'repeated' && !Array.isArray(value)) throw new Error(`${where}.${key}: expected a list`);
    values.forEach((v, i) => {
      const at = field.rule === 'repeated' ? `${where}.${key}[${i}]` : `${where}.${key}`;
      if (SCALARS.has(field.type)) {
        const want = field.type === 'bool' ? 'boolean' : field.type === 'string' ? 'string' : 'number';
        if (typeof v !== want) throw new Error(`${at}: expected ${want}, got ${typeof v}`);
        return;
      }
      const [childName, child] = resolve(field.type, fullName.split('.')[0]);
      if (child && child.values) {
        if (!(v in child.values)) throw new Error(`${at}: ${v} is not a member of ${childName}`);
        return;
      }
      check(field.type, v, at, fullName.split('.')[0]);
    });
  }
  return true;
}

const checkFrame = (frame) => check('TelemetryStreamResponse', frame, 'frame');

module.exports = { check, checkFrame, TYPES };
