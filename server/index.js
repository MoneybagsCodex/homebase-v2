// HomeBase v2 server. Binds to 127.0.0.1 only. Seeds demo data on first run (empty DB).
import fs from 'node:fs';
import path from 'node:path';
import { openDb, dbPath, ROOT } from './db.js';
import { seedDatabase } from './seed.js';
import { createApp } from './app.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 3460);
const file = dbPath();
const db = openDb(file);
const { seeded } = seedDatabase(db);
if (seeded) console.log(`Seeded synthetic demo data into ${file}`);

const uploadDir = path.join(path.dirname(file), 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const app = createApp(db, { uploadDir, distDir: path.join(ROOT, 'dist') });
const server = app.listen(PORT, HOST, () => console.log(`HomeBase v2 listening on http://${HOST}:${PORT}  (db: ${file})`));
const stop = () => server.close(() => { db.close(); process.exit(0); });
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
