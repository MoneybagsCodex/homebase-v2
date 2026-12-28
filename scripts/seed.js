// npm run seed          -> seed only if the DB is empty
// npm run seed -- --force -> wipe demo tables in the configured DB and re-seed
import { openDb, dbPath } from '../server/db.js';
import { seedDatabase } from '../server/seed.js';

const force = process.argv.includes('--force');
const db = openDb();
const r = seedDatabase(db, { force });
console.log(r.seeded ? `Seeded synthetic demo data into ${dbPath()}` : `Database already has data (${dbPath()}). Use "npm run seed -- --force" to wipe and re-seed.`);
db.close();
