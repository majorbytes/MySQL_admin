// `output: 'standalone'` doesn't include static assets; copy them next to server.js
// so `npm start` (scripts/run.mjs) serves CSS/JS/images without a separate web server.
import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const standalone = path.join(root, '.next', 'standalone');

if (!existsSync(standalone)) {
  console.warn('postbuild: .next/standalone not found, skipping asset copy');
  process.exit(0);
}
cpSync(path.join(root, '.next', 'static'), path.join(standalone, '.next', 'static'), { recursive: true });
if (existsSync(path.join(root, 'public'))) {
  cpSync(path.join(root, 'public'), path.join(standalone, 'public'), { recursive: true });
}
console.log('postbuild: copied static assets into .next/standalone');
