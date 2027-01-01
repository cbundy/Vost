// A build check: a package that only some pages use must not be downloaded with every page.
import type { Plugin, Rollup } from 'vite';

/** Fails the build when a module of `pkg` is in an entry chunk, or in a chunk the entry imports statically. */
export function keepOutOfEntry(pkg: string): Plugin {
  const folder = `/node_modules/${pkg}/`;
  return {
    name: `keep-out-of-entry:${pkg}`,
    generateBundle(_options, bundle) {
      const chunks = new Map(
        Object.values(bundle).flatMap((file) => (file.type === 'chunk' ? [[file.fileName, file] as const] : [])),
      );
      // Grows as it is walked: everything here is downloaded with the page.
      const loaded = new Set<Rollup.OutputChunk>([...chunks.values()].filter((chunk) => chunk.isEntry));
      for (const chunk of loaded) {
        const found = chunk.moduleIds.find((id) => id.replaceAll('\\', '/').includes(folder));
        if (found) this.error(`${pkg} is in ${chunk.fileName}, which every page downloads (${found}). Import it only with a dynamic import().`);
        for (const name of chunk.imports) {
          const imported = chunks.get(name);
          if (imported) loaded.add(imported);
        }
      }
    },
  };
}
