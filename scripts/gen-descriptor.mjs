// Turns the Star Citizen telemetry .proto files into one JSON descriptor that the plugin
// bundles, so the installed plugin needs no .proto files on disk.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const protobuf = require('protobufjs');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const protoDir = path.join(root, 'proto');
const pb = new protobuf.Root();
pb.resolvePath = (_origin, target) => path.join(protoDir, target);
pb.loadSync('sc/game/telemetry/v1/api.proto', { keepCase: true });
pb.resolveAll();
const json = pb.toJSON({ keepComments: false });
const out = path.join(root, 'src', 'telemetry.descriptor.json');
writeFileSync(out, JSON.stringify(json));
console.log('wrote', path.relative(root, out));
