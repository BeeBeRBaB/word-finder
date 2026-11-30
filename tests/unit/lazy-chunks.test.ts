import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { lazyChunks } from '../../tools/vite/lazy-chunks.ts';

test('the dev server lists a module added to a lazy folder while it runs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wf-lazy-'));
  mkdirSync(join(root, 'mods'));
  writeFileSync(join(root, 'mods', 'one.ts'), 'export const A = 1;\n');
  const server = await createServer({ root, configFile: false, logLevel: 'silent', server: { port: 0 }, plugins: [lazyChunks({ mods: { dir: 'mods' } })] });
  const map = async () => (await server.transformRequest('virtual:lazy-chunks'))?.code ?? '';
  try {
    assert.match(await map(), /"one"/);
    writeFileSync(join(root, 'mods', 'two.ts'), 'export const B = 2;\n');
    await vi.waitFor(async () => assert.match(await map(), /"two"/), { timeout: 5000, interval: 100 });
    rmSync(join(root, 'mods', 'one.ts'));
    await vi.waitFor(async () => assert.doesNotMatch(await map(), /"one"/), { timeout: 5000, interval: 100 });
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000); // a server start and two file-watch waits outlast Vitest's 5s default on a busy machine
