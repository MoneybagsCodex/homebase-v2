// Usage: npm run import -- <kind> <file.csv>
//   kinds: oura-readiness | oura-sleep | oura-activity | day-logs | labs | snapshots | transactions | accounts
// Backs up the configured DB first (<db>.backup.db), then upserts rows idempotently. Header names = column names.
import fs from 'node:fs';
import { openDb, dbPath } from '../server/db.js';
import { importCsv, KINDS } from '../server/importer.js';

const [kind, file] = process.argv.slice(2);
if (!kind || !file) {
  console.error(`Usage: npm run import -- <kind> <file.csv>\nKinds: ${Object.keys(KINDS).join(', ')}`);
  process.exit(1);
}
const db = openDb();
const backup = dbPath().replace(/\.db$/, '') + '.backup.db';
await db.backup(backup);
console.log(`Backup written: ${backup}`);
try {
  const r = importCsv(db, kind, fs.readFileSync(file, 'utf8'));
  console.log(`${r.table}: ${r.inserted} inserted, ${r.updated} updated`);
} catch (e) {
  console.error('Import failed (nothing was written):', e.message);
  process.exitCode = 1;
}
db.close();
