// npm run reset -> deletes ONLY the configured SQLite files (HOMEBASE_DB_PATH or ./data/homebase.db) and re-seeds demo data.
import fs from 'node:fs';
import { openDb, dbPath } from '../server/db.js';
import { seedDatabase } from '../server/seed.js';

const file = dbPath();
for (const f of [file, file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
const db = openDb(file);
seedDatabase(db, { force: true });
db.close();
console.log(`Reset ${file} and re-seeded synthetic demo data.`);
