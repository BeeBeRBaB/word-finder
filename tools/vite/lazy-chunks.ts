// Turns each module in a folder into its own chunk and exports a map from the module's name to
// its built URL, as `virtual:lazy-chunks`. The app imports a chunk by URL so a failed load can be
// tried again under a new query (src/importer.ts): a browser keeps a failed import() for the
// page's life, so `import.meta.glob`'s fixed specifiers could never be retried.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const ID = 'virtual:lazy-chunks';
const RESOLVED = `\0${ID}`;

type Group = { dir: string; only?: RegExp };

/** @param groups a name for each group, the folder whose modules it loads (from the root), and
 *   optionally a pattern a module's source must match, so shared helpers stay ordinary modules. */
export function lazyChunks(groups: Record<string, Group>): Plugin {
  let root = process.cwd();
  let serve = false;
  const files = ({ dir, only }: Group) => readdirSync(resolve(root, dir))
    .filter((f) => /\.[jt]s$/.test(f) && !f.endsWith('.d.ts'))
    .filter((f) => !only || only.test(readFileSync(resolve(root, dir, f), 'utf8')))
    .sort();
  return {
    name: 'lazy-chunks',
    configResolved(config) { root = config.root; serve = config.command === 'serve'; },
    resolveId(id) { return id === ID ? RESOLVED : undefined; },
    // The dev server builds the map once: a module added or removed meanwhile rebuilds it.
    configureServer(server) {
      const dirs = Object.values(groups).map((g) => resolve(root, g.dir));
      const changed = (file: string) => {
        if (!dirs.includes(dirname(file))) return;
        const graph = server.environments.client.moduleGraph;
        const mod = graph.getModuleById(RESOLVED);
        if (mod) graph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', changed).on('unlink', changed);
    },
    load(id) {
      if (id !== RESOLVED) return undefined;
      const out: string[] = [];
      for (const [group, spec] of Object.entries(groups)) {
        const { dir } = spec;
        const entries = files(spec).map((f) => {
          const name = f.replace(/\.[jt]s$/, '');
          if (serve) return `${JSON.stringify(name)}: ${JSON.stringify(`/${dir}/${f}`)}`;
          const ref = this.emitFile({ type: 'chunk', id: resolve(root, join(dir, f)), name: `lazy/${group}/${name}`, preserveSignature: 'strict' });
          return `${JSON.stringify(name)}: import.meta.ROLLUP_FILE_URL_${ref}`;
        });
        out.push(`${JSON.stringify(group)}: {${entries.join(',\n')}}`);
      }
      return `export default {${out.join(',\n')}};\n`;
    },
  };
}
