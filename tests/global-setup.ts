// Builds dist/ for the run. The static server reads files per request, so one reused from an
// earlier run serves this build too.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default function globalSetup(): void {
  const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
  try {
    execFileSync(process.execPath, [vite, 'build'], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'pipe' });
  } catch (err) {
    // Its output only when it failed: a passing build prints a page of chunk sizes.
    const { stdout, stderr } = err as { stdout?: Buffer; stderr?: Buffer };
    process.stderr.write(`${stdout ?? ''}${stderr ?? ''}`);
    throw err;
  }
}
