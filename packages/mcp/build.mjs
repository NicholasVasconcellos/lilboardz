// Bundles src into dist/. @open-board/* workspace packages ship TypeScript source, so they are bundled in; other deps stay external.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
const external = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.optionalDependencies ?? {})].filter((d) => !d.startsWith('@open-board/'));
await build({
  entryPoints: { cli: 'src/cli.ts', index: 'src/index.ts', worker: 'src/codemode/worker.ts' },
  outdir: 'dist', bundle: true, platform: 'node', format: 'esm', target: 'node22',
  external, sourcemap: true, logLevel: 'warning',
});
