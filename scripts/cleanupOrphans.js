import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import mongoose from 'mongoose';
import { config, validateR2Config } from '../src/config.js';
import { connectDB } from '../src/db/index.js';
import { deleteObject, r2 } from '../src/lib/r2.js';
import { TopicItem } from '../src/models/topicItem.model.js';
import { UploadReservation } from '../src/models/uploadReservation.model.js';

// Limpieza de objetos huérfanos en R2: objetos bajo walls/ que no
// tienen TopicItem ni reserva pending asociada (subidas abandonadas,
// borrados que fallaron, etc.).
//
//   node scripts/cleanupOrphans.js            → solo lista (dry-run)
//   node scripts/cleanupOrphans.js --apply    → borra de verdad
//
// npm run cleanup:orphans        (dry-run por defecto)

const apply = process.argv.includes('--apply');

validateR2Config();
await connectDB();

// 1) Listar TODOS los objetos del bucket bajo walls/ (paginado).
const keys = [];
let token;
do {
  const page = await r2.send(
    new ListObjectsV2Command({
      Bucket: config.r2.bucket,
      Prefix: 'walls/',
      ContinuationToken: token,
    }),
  );
  for (const obj of page.Contents ?? []) keys.push({ key: obj.Key, size: obj.Size });
  token = page.NextContinuationToken;
} while (token);

// 2) Keys "vivas": las de los ítems + reservas aún pendientes.
const [items, pending] = await Promise.all([
  TopicItem.find({ fileKey: { $ne: null } }).select('fileKey').lean(),
  UploadReservation.find({ status: 'pending' }).select('key').lean(),
]);
const alive = new Set([
  ...items.map((i) => i.fileKey),
  ...pending.map((r) => r.key),
]);

const orphans = keys.filter((k) => !alive.has(k.key));

console.log(`Objetos en R2 bajo walls/: ${keys.length}`);
console.log(`Con referencia en Mongo:     ${alive.size}`);
console.log(`Huérfanos:                   ${orphans.length}`);

for (const o of orphans) {
  console.log(`  ${apply ? 'BORRADO ' : 'dry-run '} ${o.key} (${o.size} bytes)`);
  if (apply) await deleteObject(o.key);
}

if (!apply && orphans.length > 0) {
  console.log('\nModo dry-run: nada se borró. Re-ejecuta con --apply para borrar.');
}

await mongoose.disconnect();
