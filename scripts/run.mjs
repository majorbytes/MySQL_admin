#!/usr/bin/env node
// Starts the app on the port/host from the env file.
//   node scripts/run.mjs dev     → next dev (reads .env.local, then .env)
//   node scripts/run.mjs start   → production standalone server (reads .env.production.local, .env.local, .env)
//
// Why a wrapper: Next.js picks the HTTP port before it reads .env files, so a PORT
// in .env is ignored by `next start`. This script loads the env file first.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] ?? 'start';
if (mode !== 'dev' && mode !== 'start') {
  console.error(`Unknown mode "${mode}". Use "dev" or "start".`);
  process.exit(1);
}

// Earlier files win: process.loadEnvFile never overwrites a variable that is already set,
// so real environment variables (systemd, shell exports) take precedence over all files.
const envFiles = mode === 'dev' ? ['.env.local', '.env'] : ['.env.production.local', '.env.local', '.env'];
for (const f of envFiles) {
  const p = path.join(root, f);
  if (existsSync(p)) process.loadEnvFile(p);
}

const port = process.env.APP_PORT || '3000';
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  console.error(`APP_PORT must be a number between 1 and 65535 (got "${port}").`);
  process.exit(1);
}
// Don't use HOSTNAME here: Linux shells set it to the machine name, which would make the
// server bind to the wrong interface.
const host = process.env.APP_HOST || '0.0.0.0';

let cmd;
let args;
const env = { ...process.env, PORT: port, HOSTNAME: host };
// The standalone server changes into .next/standalone (wiped by every build): keep the settings
// store (bookmarks, Designer layouts) next to the project instead.
env.DATA_DIR = path.resolve(root, process.env.DATA_DIR || 'data');

if (mode === 'dev') {
  cmd = process.execPath;
  args = [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', port, '-H', host];
} else {
  const server = path.join(root, '.next', 'standalone', 'server.js');
  if (!existsSync(server)) {
    console.error('No production build found. Run "npm run build" first.');
    process.exit(1);
  }
  cmd = process.execPath;
  args = [server];
  env.NODE_ENV = 'production';
}

console.log(`> Squeal Admin (${mode}) on http://${host}:${port}`);
const child = spawn(cmd, args, { cwd: root, env, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
