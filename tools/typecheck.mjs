// npm run typecheck: tsc over the app, the worker and Node at once, each its own program.
// Each keeps a .tsbuildinfo in node_modules/.cache/tsc (set in its tsconfig), so a rerun rechecks
// only what changed. Prints a program's errors only when it fails; exits non-zero if any did.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
const programs = ['tsconfig.json', 'tsconfig.sw.json', 'tsconfig.node.json'];

const results = await Promise.all(programs.map((p) => new Promise((done) => {
  const child = spawn(process.execPath, [tsc, '--noEmit', '-p', p], { cwd: root });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => done({ p, code, out }));
})));

const failed = results.filter((r) => r.code !== 0);
for (const r of failed) process.stderr.write(`typecheck failed (${r.p}):\n${r.out}\n`);
process.exit(failed.length ? 1 : 0);
