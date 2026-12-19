'use strict';
// Shapes frames the way the game's encoder sends them. Proto3 leaves out a plain field that
// holds its zero value (0, false, '', an enum's first member, an empty list), but protobufjs
// sends any field that is set, zero or not. So the fake game strips those zeros before it
// sends a frame, and the plugin sees what it would see from Star Citizen. An `optional` field
// and a message keep their presence, zero or not, exactly as on the real wire.

// The same protobufjs that the plugin decodes with (the copy inside @grpc/proto-loader).
const protobuf = require(require.resolve('protobufjs', { paths: [require.resolve('@grpc/proto-loader')] }));
const descriptor = require('../../src/telemetry.descriptor.json');

const root = protobuf.Root.fromJSON(descriptor);
root.resolveAll();
const FRAME = root.lookupType('sc.game.telemetry.v1.TelemetryStreamResponse');

function isZero(field, value) {
  if (field.resolvedType instanceof protobuf.Enum) {
    const values = field.resolvedType.values;
    return value === 0 || values[value] === 0;
  }
  switch (field.type) {
    case 'string':
      return value === '';
    case 'bool':
      return value === false;
    default:
      return Number(value) === 0;
  }
}

function strip(type, obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    const field = type.fields[key];
    if (!field) throw new Error(`${type.name} has no field ${key}`);
    if (value === undefined || value === null) continue;
    const sub = field.resolvedType instanceof protobuf.Type ? field.resolvedType : null;
    if (field.repeated) {
      if (!value.length) continue;
      out[key] = sub ? value.map((v) => strip(sub, v)) : [...value];
    } else if (sub) {
      out[key] = strip(sub, value);
    } else if (field.partOf || !isZero(field, value)) {
      out[key] = value;
    }
  }
  return out;
}

// A frame as the game would encode it.
const gameShaped = (frame) => strip(FRAME, frame);

module.exports = { gameShaped, strip, root };
