// `npm start`: builds the frontend once if dist/ is missing, then starts the server.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
  console.log('First run: building the frontend (npm run build)...');
  const r = spawnSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) { console.error('Frontend build failed. Did you run "npm install"?'); process.exit(r.status || 1); }
}
await import('../server/index.js');
