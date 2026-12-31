// Copies the third-party files the browser needs into public/vendor, so the
// site has no build step. Re-run after upgrading three or the fonts.
import { cpSync, mkdirSync } from 'node:fs';
import { buildSync } from 'esbuild';

const out = 'public/vendor';
mkdirSync(out, { recursive: true });
const files = {
  'three/LICENSE': 'three.LICENSE',
  '@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2': 'dm-serif-display.woff2',
  '@fontsource/dm-serif-display/LICENSE': 'dm-serif-display.LICENSE',
  '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2': 'figtree.woff2',
  '@fontsource-variable/figtree/LICENSE': 'figtree.LICENSE',
};
for (const [from, to] of Object.entries(files)) cpSync(`node_modules/${from}`, `${out}/${to}`);
buildSync({
  stdin: {
    contents: `
      export * from 'three';
      export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
      export { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
      export { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
      export { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
      export { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
      export { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
      export { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
    `,
    resolveDir: process.cwd(),
  },
  outfile: `${out}/three.js`,
  bundle: true,
  minify: true,
  format: 'esm',
  legalComments: 'inline',
});
console.log(`Vendored files written to ${out}`);
