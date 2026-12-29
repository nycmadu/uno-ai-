// Copies the few third-party files the browser needs into public/vendor, so
// the site has no build step. Re-run after upgrading three or the fonts.
import { cpSync, mkdirSync } from 'node:fs';
import { buildSync } from 'esbuild';

const out = 'public/vendor';
mkdirSync(out, { recursive: true });
const files = {
  'three/LICENSE': 'three.LICENSE',
  'three/examples/jsm/environments/RoomEnvironment.js': 'RoomEnvironment.js',
  '@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2': 'dm-serif-display.woff2',
  '@fontsource/dm-serif-display/LICENSE': 'dm-serif-display.LICENSE',
  '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2': 'figtree.woff2',
  '@fontsource-variable/figtree/LICENSE': 'figtree.LICENSE',
};
for (const [from, to] of Object.entries(files)) cpSync(`node_modules/${from}`, `${out}/${to}`);
buildSync({
  entryPoints: ['node_modules/three/build/three.module.js'],
  outfile: `${out}/three.module.min.js`,
  bundle: true,
  minify: true,
  format: 'esm',
  legalComments: 'inline',
});
console.log(`Vendored files written to ${out}`);
